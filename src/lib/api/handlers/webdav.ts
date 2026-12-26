import { SsrfBlockedError, ssrfSafeFetch } from "@/lib/webdav/ssrf-guard";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";

const ALLOWED_METHODS = [
  "GET",
  "PUT",
  "DELETE",
  "PROPFIND",
  "PROPPATCH",
  "MKCOL",
  "COPY",
  "MOVE",
  "OPTIONS",
  "REPORT",
  "HEAD",
];

// Prevent leaking session cookies to third-party WebDAV hosts or accepting set-cookie.
const FORWARDED_REQUEST_HEADERS = new Set([
  "authorization",
  "content-type",
  "depth",
  "destination",
  "overwrite",
  "if",
  "if-match",
  "if-none-match",
  "lock-token",
  "timeout",
  "range",
]);

// Omit content-length and content-encoding; the response body is decompressed by undici.
const RETURNED_RESPONSE_HEADERS = new Set([
  "content-type",
  "etag",
  "last-modified",
  "dav",
  "allow",
  "accept-ranges",
  "content-range",
  "lock-token",
]);

export interface WebDavProxyOptions {
  trustProxy?: boolean;
  clientIp?: string;
}

function resolveExpectedOrigin(request: Request, trustProxy: boolean): string {
  const reqUrl = new URL(request.url);
  if (!trustProxy) {
    return reqUrl.origin;
  }
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const scheme =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : reqUrl.protocol.replace(/:$/, "");
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host") || reqUrl.host;
  return `${scheme}://${host}`;
}

const MAX_WEBDAV_BYTES = 50 * 1024 * 1024;
const WEBDAV_TIMEOUT_MS = 30_000;

class BodyLimitExceededError extends Error {}

async function readStreamWithCap(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<ArrayBuffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyLimitExceededError();
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined.buffer as ArrayBuffer;
}

export async function handleWebDavProxy(
  request: Request,
  pathSegments: string[],
  options?: WebDavProxyOptions,
): Promise<Response> {
  const method = request.method;
  if (!ALLOWED_METHODS.includes(method)) {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  // Require a verified same-origin browser header so non-browser callers cannot use this as an open proxy.
  const trustProxy = options?.trustProxy ?? false;
  const requestOrigin = resolveExpectedOrigin(request, trustProxy);
  const origin = request.headers.get("origin");
  if (origin && origin !== requestOrigin) {
    return Response.json(
      { error: "Cross-origin requests are not allowed" },
      { status: 403 },
    );
  }
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin") {
    return Response.json(
      { error: "Cross-site requests are not allowed" },
      { status: 403 },
    );
  }
  if (!origin && secFetchSite !== "same-origin") {
    return Response.json(
      { error: "Same-origin browser headers are required" },
      { status: 403 },
    );
  }

  const clientIp = getClientIp(request, {
    trustProxy: options?.trustProxy,
    fallbackIp: options?.clientIp,
  });
  const limited = await enforceRateLimit("webdav", clientIp);
  if (limited) return limited;

  const webdavBaseUrl = request.headers.get("X-WebDAV-URL");
  if (!webdavBaseUrl) {
    return Response.json(
      { error: "Missing X-WebDAV-URL header" },
      { status: 400 },
    );
  }

  const path = pathSegments.join("/");
  const targetUrl = `${webdavBaseUrl.replace(/\/$/, "")}/${path}`;

  const forwardHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    if (!FORWARDED_REQUEST_HEADERS.has(key.toLowerCase())) continue;
    forwardHeaders.set(key, value);
  }

  const reqLen = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(reqLen) && reqLen > MAX_WEBDAV_BYTES) {
    return Response.json(
      { error: "Request body exceeds size limit" },
      { status: 413 },
    );
  }

  let body: ArrayBuffer | undefined;
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    try {
      if (request.body) {
        const buf = await readStreamWithCap(request.body, MAX_WEBDAV_BYTES);
        body = buf.byteLength > 0 ? buf : undefined;
      } else {
        const buf = await request.arrayBuffer();
        if (buf.byteLength > MAX_WEBDAV_BYTES) {
          throw new BodyLimitExceededError();
        }
        body = buf.byteLength > 0 ? buf : undefined;
      }
    } catch (err) {
      if (err instanceof BodyLimitExceededError) {
        return Response.json(
          { error: "Request body exceeds size limit" },
          { status: 413 },
        );
      }
      throw err;
    }
  }

  const allowPrivateIps =
    process.env.KAGELIN_WEBDAV_ALLOW_PRIVATE_IPS === "true";

  try {
    const fetchInit = {
      method,
      headers: forwardHeaders,
      body,
      signal: AbortSignal.timeout(WEBDAV_TIMEOUT_MS),
    };
    const response = allowPrivateIps
      ? await ssrfSafeFetch(targetUrl, fetchInit, { allowPrivateIps: true })
      : await ssrfSafeFetch(targetUrl, fetchInit);

    const resLen = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(resLen) && resLen > MAX_WEBDAV_BYTES) {
      await response.body?.cancel().catch(() => {});
      return Response.json(
        { error: "Upstream response exceeds size limit" },
        { status: 502 },
      );
    }

    let responseBody: ArrayBuffer;
    try {
      if (response.body) {
        responseBody = await readStreamWithCap(response.body, MAX_WEBDAV_BYTES);
      } else {
        responseBody = await response.arrayBuffer();
        if (responseBody.byteLength > MAX_WEBDAV_BYTES) {
          throw new BodyLimitExceededError();
        }
      }
    } catch (err) {
      if (err instanceof BodyLimitExceededError) {
        return Response.json(
          { error: "Upstream response exceeds size limit" },
          { status: 502 },
        );
      }
      throw err;
    }
    const responseHeaders = new Headers();

    for (const [key, value] of response.headers.entries()) {
      if (!RETURNED_RESPONSE_HEADERS.has(key.toLowerCase())) continue;
      responseHeaders.set(key, value);
    }

    // Response constructor throws if 204/205/304 receive a non-null body.
    const isNullBodyStatus = [204, 205, 304].includes(response.status);

    return new Response(isNullBodyStatus ? null : responseBody, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof Error && err.name === "TimeoutError") {
      return Response.json(
        { error: "Upstream request timed out" },
        { status: 504 },
      );
    }
    return Response.json({ error: "Upstream request failed" }, { status: 502 });
  }
}
