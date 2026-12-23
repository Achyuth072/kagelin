import { encryptSecret, decryptSecret } from "@/lib/crypto/server-secret";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  resolveSafeTarget,
  SsrfBlockedError,
  ssrfSafeFetch,
} from "@/lib/webdav/ssrf-guard";
import {
  buildPropfindCalendarHomeXml,
  buildPropfindCollectionsXml,
  buildPropfindPrincipalXml,
  normalizeDavHref,
  parseMultiStatus,
  type CalDavComponentType,
} from "@/lib/caldav/xml";

export type CalDavProvider = "caldav" | "icloud" | "fastmail" | "nextcloud";

const VALID_PROVIDERS = new Set<CalDavProvider>([
  "caldav",
  "icloud",
  "fastmail",
  "nextcloud",
]);

const ALLOWED_PROXY_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const TUNNELED_METHODS = new Set(["PROPFIND", "REPORT"]);

const FORWARDED_REQUEST_HEADERS = [
  "content-type",
  "depth",
  "if-match",
  "if-none-match",
  "prefer",
] as const;

const FORWARDED_RESPONSE_HEADERS = [
  "content-type",
  "etag",
  "dav",
  "allow",
  "last-modified",
  "retry-after",
] as const;

export const MAX_CALDAV_REQUEST_BYTES = 256 * 1024; // 256 KB
export const MAX_CALDAV_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB
export const CALDAV_TIMEOUT_MS = 15_000;
const MAX_REDIRECT_HOPS = 3;

export interface CalDavCredentialRecord {
  id: string;
  user_id: string;
  provider: CalDavProvider;
  canonical_origin: string;
  principal_url: string | null;
  calendar_home_url: string;
  username_ciphertext: string;
  username_iv: string;
  password_ciphertext: string;
  password_iv: string;
}

export interface CalDavCredentialStore {
  insertCredential(
    input: Omit<CalDavCredentialRecord, "id">,
  ): Promise<{ id: string }>;
  getCredential(
    connectionId: string,
    userId: string,
  ): Promise<CalDavCredentialRecord | null>;
  updateCredentialSecrets(
    connectionId: string,
    userId: string,
    patch: {
      username_ciphertext?: string;
      username_iv?: string;
      password_ciphertext: string;
      password_iv: string;
    },
  ): Promise<boolean>;
  deleteCredential(connectionId: string, userId: string): Promise<boolean>;
}

export type CalDavUpstreamResponse =
  Awaited<ReturnType<typeof ssrfSafeFetch>> | Response;

export type CalDavFetchFn = (
  rawUrl: string,
  init: {
    method: string;
    headers: Headers;
    body?: ArrayBuffer;
    signal?: AbortSignal;
  },
  options?: { allowPrivateIps?: boolean },
) => Promise<CalDavUpstreamResponse>;

export interface CalDavHandlerDeps {
  userId: string;
  store: CalDavCredentialStore;
  encKeyHex: string;
  allowPrivateIps: boolean;
  fetchFn?: CalDavFetchFn;
  resolveTargetFn?: typeof resolveSafeTarget;
}

export interface DiscoveredCalDavCollection {
  url: string;
  displayName: string;
  description?: string;
  color?: string;
  ctag?: string;
  syncToken?: string;
  componentTypes: CalDavComponentType[];
}

function jsonError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

function basicAuthHeader(username: string, password: string): string {
  const token = Buffer.from(`${username}:${password}`, "utf-8").toString(
    "base64",
  );
  return `Basic ${token}`;
}

function isSameApexIcloudHandoff(fromUrl: URL, toUrl: URL): boolean {
  return (
    fromUrl.protocol === "https:" &&
    toUrl.protocol === "https:" &&
    (fromUrl.hostname === "icloud.com" ||
      fromUrl.hostname.endsWith(".icloud.com")) &&
    (toUrl.hostname === "icloud.com" || toUrl.hostname.endsWith(".icloud.com"))
  );
}

function validateTargetScheme(rawUrl: string, allowPrivateIps: boolean): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("Invalid CalDAV server URL");
  }

  if (url.username || url.password) {
    throw new SsrfBlockedError("Credentials must not be embedded in serverUrl");
  }

  if (allowPrivateIps) {
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new SsrfBlockedError(`Scheme not allowed: ${url.protocol}`);
    }
  } else if (url.protocol !== "https:") {
    throw new SsrfBlockedError("Cloud CalDAV requires HTTPS");
  }

  return url;
}

async function validateAndResolveUrl(
  rawUrl: string,
  deps: CalDavHandlerDeps,
): Promise<URL> {
  const url = validateTargetScheme(rawUrl, deps.allowPrivateIps);
  if (deps.resolveTargetFn) {
    await deps.resolveTargetFn(url.toString(), {
      allowPrivateIps: deps.allowPrivateIps,
    });
  } else if (!deps.fetchFn) {
    await resolveSafeTarget(url.toString(), {
      allowPrivateIps: deps.allowPrivateIps,
    });
  }
  return url;
}

async function fetchDiscoveryWithRedirects(
  initialUrl: string,
  method: string,
  bodyText: string,
  depth: string,
  authHeader: string,
  deps: CalDavHandlerDeps,
): Promise<{ response: CalDavUpstreamResponse; finalUrl: URL }> {
  const fetchImpl = deps.fetchFn ?? ssrfSafeFetch;
  let currentUrl = await validateAndResolveUrl(initialUrl, deps);
  let sendAuth = true;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const headers = new Headers({
      "Content-Type": "application/xml; charset=utf-8",
      Depth: depth,
    });
    if (sendAuth) {
      headers.set("Authorization", authHeader);
    }

    const bodyBuffer = new TextEncoder().encode(bodyText).buffer;
    const response = await fetchImpl(
      currentUrl.toString(),
      {
        method,
        headers,
        body: bodyBuffer,
        signal: AbortSignal.timeout(CALDAV_TIMEOUT_MS),
      },
      { allowPrivateIps: deps.allowPrivateIps },
    );

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get("location")
    ) {
      if (hop === MAX_REDIRECT_HOPS) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Too many CalDAV discovery redirects");
      }
      const location = response.headers.get("location")!;
      await response.body?.cancel().catch(() => {});
      const nextRaw = new URL(location, currentUrl).toString();
      const nextUrl = await validateAndResolveUrl(nextRaw, deps);
      const sameOrigin = nextUrl.origin === currentUrl.origin;
      if (!sameOrigin && !isSameApexIcloudHandoff(currentUrl, nextUrl)) {
        sendAuth = false;
      }
      currentUrl = nextUrl;
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error("CalDAV discovery redirect loop");
}

function assertTrustedDiscoveryTarget(from: URL, to: URL): void {
  if (to.origin !== from.origin && !isSameApexIcloudHandoff(from, to)) {
    throw new SsrfBlockedError(
      "CalDAV discovery referenced a cross-origin URL",
    );
  }
}

async function readDiscoveryText(
  response: CalDavUpstreamResponse,
): Promise<string> {
  if (response.body) {
    const bytes = await readResponseWithCap(
      response,
      MAX_CALDAV_RESPONSE_BYTES,
    );
    return bytes ? new TextDecoder().decode(bytes) : "";
  }
  const text = await response.text();
  if (text.length > MAX_CALDAV_RESPONSE_BYTES) {
    throw new ResponseTooLargeError();
  }
  return text;
}

function ensureTrailingSlash(pathname: string): string {
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

/**
 * POST /api/caldav/connect — validates, discovers collections, and stores encrypted credentials.
 */
export async function handleCalDavConnect(
  request: Request,
  deps: CalDavHandlerDeps,
): Promise<Response> {
  const rateLimited = await enforceRateLimit("caldav-connect", deps.userId);
  if (rateLimited) return rateLimited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Malformed JSON body");
  }

  if (!body || typeof body !== "object") {
    return jsonError(400, "INVALID_BODY", "Expected JSON object");
  }

  const { provider, serverUrl, username, password } = body as Record<
    string,
    unknown
  >;

  if (
    typeof provider !== "string" ||
    !VALID_PROVIDERS.has(provider as CalDavProvider)
  ) {
    return jsonError(400, "INVALID_PROVIDER", "Unsupported CalDAV provider");
  }
  if (typeof serverUrl !== "string" || !serverUrl.trim()) {
    return jsonError(400, "INVALID_URL", "serverUrl is required");
  }
  if (typeof username !== "string" || !username.trim()) {
    return jsonError(400, "INVALID_USERNAME", "username is required");
  }
  if (typeof password !== "string" || !password) {
    return jsonError(400, "INVALID_PASSWORD", "password is required");
  }

  const authHeader = basicAuthHeader(username.trim(), password);

  try {
    let entryUrl = await validateAndResolveUrl(serverUrl.trim(), deps);

    // 1. Discover current-user-principal (falling back to /.well-known/caldav).
    let principalStep = await fetchDiscoveryWithRedirects(
      entryUrl.toString(),
      "PROPFIND",
      buildPropfindPrincipalXml(),
      "0",
      authHeader,
      deps,
    );

    if (
      principalStep.response.status === 401 ||
      principalStep.response.status === 403
    ) {
      return jsonError(401, "AUTH_FAILED", "CalDAV authentication failed");
    }

    if (
      principalStep.response.status === 404 ||
      principalStep.response.status === 405
    ) {
      const wellKnownUrl = new URL("/.well-known/caldav", entryUrl.origin);
      principalStep = await fetchDiscoveryWithRedirects(
        wellKnownUrl.toString(),
        "PROPFIND",
        buildPropfindPrincipalXml(),
        "0",
        authHeader,
        deps,
      );
      if (
        principalStep.response.status === 401 ||
        principalStep.response.status === 403
      ) {
        return jsonError(401, "AUTH_FAILED", "CalDAV authentication failed");
      }
    }

    if (!principalStep.response.ok) {
      return jsonError(
        502,
        "UPSTREAM_ERROR",
        `CalDAV discovery failed with status ${principalStep.response.status}`,
      );
    }

    assertTrustedDiscoveryTarget(entryUrl, principalStep.finalUrl);
    entryUrl = principalStep.finalUrl;
    const principalXml = await readDiscoveryText(principalStep.response);
    const principalResponses = parseMultiStatus(principalXml);
    const principalHref = principalResponses.find(
      (r) => r.currentUserPrincipal,
    )?.currentUserPrincipal;

    let principalUrl: URL | null = null;
    let homeUrl: URL = entryUrl;

    if (principalHref) {
      principalUrl = await validateAndResolveUrl(
        new URL(principalHref, entryUrl).toString(),
        deps,
      );
      assertTrustedDiscoveryTarget(entryUrl, principalUrl);

      // 2. Discover calendar-home-set.
      const homeStep = await fetchDiscoveryWithRedirects(
        principalUrl.toString(),
        "PROPFIND",
        buildPropfindCalendarHomeXml(),
        "0",
        authHeader,
        deps,
      );

      if (
        homeStep.response.status === 401 ||
        homeStep.response.status === 403
      ) {
        return jsonError(401, "AUTH_FAILED", "CalDAV authentication failed");
      }
      if (!homeStep.response.ok) {
        return jsonError(
          502,
          "UPSTREAM_ERROR",
          `CalDAV calendar-home-set failed with status ${homeStep.response.status}`,
        );
      }

      assertTrustedDiscoveryTarget(principalUrl, homeStep.finalUrl);
      const homeXml = await readDiscoveryText(homeStep.response);
      const homeResponses = parseMultiStatus(homeXml);
      const homeHref = homeResponses.find(
        (r) => r.calendarHomeSet,
      )?.calendarHomeSet;

      if (homeHref) {
        homeUrl = await validateAndResolveUrl(
          new URL(homeHref, homeStep.finalUrl).toString(),
          deps,
        );
        assertTrustedDiscoveryTarget(homeStep.finalUrl, homeUrl);
      } else {
        homeUrl = homeStep.finalUrl;
      }
    }

    // 3. List collections under calendar-home-set (Depth: 1).
    const collectionsStep = await fetchDiscoveryWithRedirects(
      homeUrl.toString(),
      "PROPFIND",
      buildPropfindCollectionsXml(),
      "1",
      authHeader,
      deps,
    );

    if (
      collectionsStep.response.status === 401 ||
      collectionsStep.response.status === 403
    ) {
      return jsonError(401, "AUTH_FAILED", "CalDAV authentication failed");
    }
    if (!collectionsStep.response.ok) {
      return jsonError(
        502,
        "UPSTREAM_ERROR",
        `CalDAV collection listing failed with status ${collectionsStep.response.status}`,
      );
    }

    assertTrustedDiscoveryTarget(homeUrl, collectionsStep.finalUrl);
    const canonicalOrigin = collectionsStep.finalUrl.origin;
    const calendarHomePath = ensureTrailingSlash(
      normalizeDavHref(collectionsStep.finalUrl.pathname, canonicalOrigin),
    );
    const principalPath = principalUrl
      ? normalizeDavHref(principalUrl.pathname, canonicalOrigin)
      : null;

    const collectionsXml = await readDiscoveryText(collectionsStep.response);
    const parsedCollections = parseMultiStatus(collectionsXml);

    const collections: DiscoveredCalDavCollection[] = parsedCollections
      .filter(
        (item) => item.isCalendar && item.status >= 200 && item.status < 300,
      )
      .map((item) => ({
        url: ensureTrailingSlash(
          normalizeDavHref(item.href, collectionsStep.finalUrl.toString()),
        ),
        displayName: item.displayName || "Unnamed Calendar",
        ...(item.description ? { description: item.description } : {}),
        ...(item.color ? { color: item.color } : {}),
        ...(item.ctag ? { ctag: item.ctag } : {}),
        ...(item.syncToken ? { syncToken: item.syncToken } : {}),
        componentTypes:
          item.componentTypes.length > 0 ? item.componentTypes : ["vevent"],
      }));

    const encryptedUsername = await encryptSecret(
      username.trim(),
      deps.encKeyHex,
    );
    const encryptedPassword = await encryptSecret(password, deps.encKeyHex);

    const { id: connectionId } = await deps.store.insertCredential({
      user_id: deps.userId,
      provider: provider as CalDavProvider,
      canonical_origin: canonicalOrigin,
      principal_url: principalPath,
      calendar_home_url: calendarHomePath,
      username_ciphertext: encryptedUsername.ciphertext,
      username_iv: encryptedUsername.iv,
      password_ciphertext: encryptedPassword.ciphertext,
      password_iv: encryptedPassword.iv,
    });

    return Response.json({ connectionId, collections });
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return jsonError(400, "SSRF_BLOCKED", err.message);
    }
    return jsonError(
      502,
      "UPSTREAM_ERROR",
      "Failed to connect to CalDAV server",
    );
  }
}

/**
 * PATCH /api/caldav/connections/:id/credentials — verifies and updates stored credentials.
 */
export async function handleCalDavUpdateCredentials(
  request: Request,
  connectionId: string,
  deps: CalDavHandlerDeps,
): Promise<Response> {
  const rateLimited = await enforceRateLimit("caldav-connect", deps.userId);
  if (rateLimited) return rateLimited;

  const existing = await deps.store.getCredential(connectionId, deps.userId);
  if (!existing) {
    return jsonError(404, "NOT_FOUND", "CalDAV connection not found");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Malformed JSON body");
  }

  if (!body || typeof body !== "object") {
    return jsonError(400, "INVALID_BODY", "Expected JSON object");
  }

  const { username, password } = body as Record<string, unknown>;
  if (typeof password !== "string" || !password) {
    return jsonError(400, "INVALID_PASSWORD", "password is required");
  }

  let effectiveUsername: string;
  if (typeof username === "string" && username.trim()) {
    effectiveUsername = username.trim();
  } else {
    try {
      effectiveUsername = await decryptSecret(
        existing.username_ciphertext,
        existing.username_iv,
        deps.encKeyHex,
      );
    } catch {
      return jsonError(
        400,
        "USERNAME_REQUIRED",
        "username is required because stored credentials could not be decrypted",
      );
    }
  }

  try {
    const verifyUrl = new URL(
      existing.calendar_home_url,
      existing.canonical_origin,
    ).toString();
    await validateAndResolveUrl(verifyUrl, deps);

    const fetchImpl = deps.fetchFn ?? ssrfSafeFetch;
    const verifyRes = await fetchImpl(
      verifyUrl,
      {
        method: "PROPFIND",
        headers: new Headers({
          Authorization: basicAuthHeader(effectiveUsername, password),
          "Content-Type": "application/xml; charset=utf-8",
          Depth: "0",
        }),
        body: new TextEncoder().encode(buildPropfindPrincipalXml()).buffer,
        signal: AbortSignal.timeout(CALDAV_TIMEOUT_MS),
      },
      { allowPrivateIps: deps.allowPrivateIps },
    );

    await verifyRes.body?.cancel().catch(() => {});
    if (verifyRes.status === 401 || verifyRes.status === 403) {
      return jsonError(401, "AUTH_FAILED", "CalDAV authentication failed");
    }
    if (!verifyRes.ok) {
      return jsonError(
        502,
        "UPSTREAM_ERROR",
        `CalDAV verification failed with status ${verifyRes.status}`,
      );
    }

    const encryptedPassword = await encryptSecret(password, deps.encKeyHex);
    const patch: {
      username_ciphertext?: string;
      username_iv?: string;
      password_ciphertext: string;
      password_iv: string;
    } = {
      password_ciphertext: encryptedPassword.ciphertext,
      password_iv: encryptedPassword.iv,
    };

    if (typeof username === "string" && username.trim()) {
      const encryptedUsername = await encryptSecret(
        effectiveUsername,
        deps.encKeyHex,
      );
      patch.username_ciphertext = encryptedUsername.ciphertext;
      patch.username_iv = encryptedUsername.iv;
    }

    const updated = await deps.store.updateCredentialSecrets(
      connectionId,
      deps.userId,
      patch,
    );
    if (!updated) {
      return jsonError(404, "NOT_FOUND", "CalDAV connection not found");
    }

    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return jsonError(400, "SSRF_BLOCKED", err.message);
    }
    return jsonError(
      502,
      "UPSTREAM_ERROR",
      "Failed to verify CalDAV credentials",
    );
  }
}

/**
 * DELETE /api/caldav/connections/:id — deletes stored credentials without removing local data.
 */
export async function handleCalDavDisconnect(
  connectionId: string,
  deps: CalDavHandlerDeps,
): Promise<Response> {
  const deleted = await deps.store.deleteCredential(connectionId, deps.userId);
  if (!deleted) {
    return jsonError(404, "NOT_FOUND", "CalDAV connection not found");
  }
  return new Response(null, { status: 204 });
}

function hasPathSmuggling(rawPath: string, segments: string[]): boolean {
  if (rawPath.includes("?") || rawPath.includes("#")) return true;
  if (rawPath.includes("\\")) return true;
  if (/%2e/i.test(rawPath) || /%2f/i.test(rawPath) || /%5c/i.test(rawPath)) {
    return true;
  }
  for (const seg of segments) {
    if (
      seg === ".." ||
      seg === "." ||
      seg === "" ||
      seg.includes("..") ||
      seg.includes("?") ||
      seg.includes("#") ||
      seg.includes("\\") ||
      /%2e/i.test(seg)
    ) {
      return true;
    }
  }
  return false;
}

async function readStreamWithCap(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  onLimitExceeded: () => Error,
): Promise<Uint8Array> {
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
      throw onLimitExceeded();
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function readBodyWithCap(
  request: Request,
  maxBytes: number,
): Promise<ArrayBuffer | undefined> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError();
    }
  }

  if (!request.body) return undefined;
  const combined = await readStreamWithCap(
    request.body,
    maxBytes,
    () => new PayloadTooLargeError(),
  );
  if (combined.byteLength === 0) return undefined;
  return combined.buffer as ArrayBuffer;
}

async function readResponseWithCap(
  response: CalDavUpstreamResponse,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (!response.body) return null;
  return readStreamWithCap(
    response.body,
    maxBytes,
    () => new ResponseTooLargeError(),
  );
}

class PayloadTooLargeError extends Error {}
class ResponseTooLargeError extends Error {}

/**
 * Proxies authenticated CalDAV requests to the stored calendar_home_url prefix.
 */
export async function handleCalDavProxy(
  request: Request,
  connectionId: string,
  pathSegments: string[],
  deps: CalDavHandlerDeps,
): Promise<Response> {
  const rateLimited = await enforceRateLimit("caldav-proxy", deps.userId);
  if (rateLimited) return rateLimited;

  const incomingMethod = request.method.toUpperCase();
  if (!ALLOWED_PROXY_METHODS.has(incomingMethod)) {
    return jsonError(405, "METHOD_NOT_ALLOWED", "HTTP method not allowed");
  }

  let upstreamMethod = incomingMethod;
  if (incomingMethod === "POST") {
    const tunneled = request.headers.get("x-caldav-method")?.toUpperCase();
    if (!tunneled || !TUNNELED_METHODS.has(tunneled)) {
      return jsonError(
        405,
        "INVALID_CALDAV_METHOD",
        "POST requires X-CalDAV-Method: PROPFIND | REPORT",
      );
    }
    upstreamMethod = tunneled;
  }

  const reqUrl = new URL(request.url);
  if (reqUrl.search || hasPathSmuggling(reqUrl.pathname, pathSegments)) {
    return jsonError(400, "INVALID_PATH", "Invalid CalDAV target path");
  }
  if (reqUrl.pathname.includes("//")) {
    return jsonError(400, "INVALID_PATH", "Invalid CalDAV target path");
  }

  const cred = await deps.store.getCredential(connectionId, deps.userId);
  if (!cred) {
    return jsonError(404, "NOT_FOUND", "CalDAV connection not found");
  }

  let username: string;
  let password: string;
  try {
    username = await decryptSecret(
      cred.username_ciphertext,
      cred.username_iv,
      deps.encKeyHex,
    );
    password = await decryptSecret(
      cred.password_ciphertext,
      cred.password_iv,
      deps.encKeyHex,
    );
  } catch {
    return jsonError(
      401,
      "AUTH_FAILED",
      "Stored CalDAV credentials could not be decrypted; reconnect required",
    );
  }

  const trailingSlash =
    reqUrl.pathname.endsWith("/") && pathSegments.length > 0;
  const reconstructedPath =
    "/" + pathSegments.join("/") + (trailingSlash ? "/" : "");
  const targetUrl = new URL(reconstructedPath, cred.canonical_origin);

  if (
    targetUrl.origin !== cred.canonical_origin ||
    !targetUrl.pathname.startsWith(cred.calendar_home_url)
  ) {
    return jsonError(
      403,
      "PATH_OUT_OF_SCOPE",
      "Target path is outside calendar_home_url",
    );
  }

  let bodyBuffer: ArrayBuffer | undefined;
  try {
    bodyBuffer = await readBodyWithCap(request, MAX_CALDAV_REQUEST_BYTES);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return jsonError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 256 KB");
    }
    throw err;
  }

  const upstreamHeaders = new Headers();
  upstreamHeaders.set("Authorization", basicAuthHeader(username, password));
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const val = request.headers.get(headerName);
    if (val) {
      upstreamHeaders.set(headerName, val);
    }
  }

  try {
    await validateAndResolveUrl(targetUrl.toString(), deps);
    const fetchImpl = deps.fetchFn ?? ssrfSafeFetch;
    const upstreamRes = await fetchImpl(
      targetUrl.toString(),
      {
        method: upstreamMethod,
        headers: upstreamHeaders,
        body: bodyBuffer,
        signal: AbortSignal.timeout(CALDAV_TIMEOUT_MS),
      },
      { allowPrivateIps: deps.allowPrivateIps },
    );

    const responseBytes = await readResponseWithCap(
      upstreamRes,
      MAX_CALDAV_RESPONSE_BYTES,
    );

    const outHeaders = new Headers();
    for (const headerName of FORWARDED_RESPONSE_HEADERS) {
      const val = upstreamRes.headers.get(headerName);
      if (val) {
        outHeaders.set(headerName, val);
      }
    }

    const isNullBodyStatus =
      upstreamRes.status === 204 ||
      upstreamRes.status === 205 ||
      upstreamRes.status === 304;

    return new Response(
      !isNullBodyStatus && responseBytes
        ? new Uint8Array(responseBytes).buffer
        : null,
      {
        status: upstreamRes.status,
        headers: outHeaders,
      },
    );
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return jsonError(400, "SSRF_BLOCKED", err.message);
    }
    if (err instanceof ResponseTooLargeError) {
      return jsonError(
        502,
        "RESPONSE_TOO_LARGE",
        "Upstream response exceeds 5 MB",
      );
    }
    return jsonError(502, "UPSTREAM_ERROR", "CalDAV upstream request failed");
  }
}
