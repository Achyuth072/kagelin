import {
  resolveSafeTarget,
  SsrfBlockedError,
  ssrfSafeFetch,
} from "@/lib/webdav/ssrf-guard";
import type { PushTargetKind } from "@/server/db/repositories/pushTargets";
import { DEFAULT_PUSH_TIMEOUT_MS } from "./dispatch";

const MAX_ERROR_LENGTH = 200;

const NTFY_EVENT_TAGS: Record<string, string> = {
  due_date: "bell",
  do_date: "bell",
  event_reminder: "calendar",
  habit_reminder: "repeat",
  timer_end: "alarm_clock",
  morning_briefing: "sunrise",
  briefing: "sunrise",
  evening_plan: "moon",
  evening: "moon",
};

export type ExternalPushFetch = (
  rawUrl: string,
  init: {
    method: string;
    headers: Headers;
    body?: ArrayBuffer;
    signal?: AbortSignal;
  },
  options?: { allowPrivateIps?: boolean },
) => Promise<{ ok: boolean; status: number; statusText?: string }>;

export interface ExternalPushTargetConfig {
  kind: PushTargetKind;
  url: string;
  auth_token: string | null;
}

export interface ExternalPushPayload {
  event: string;
  title: string;
  body: string;
  url?: string;
  data?: Record<string, unknown>;
  timestamp?: string;
}

export interface ExternalPushDispatchResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export function isPrivatePushIpAllowed(): boolean {
  return process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS === "true";
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function sanitizeError(message: string): string {
  const clean = sanitizeSingleLine(message);
  return clean.slice(0, MAX_ERROR_LENGTH) || "Push target delivery failed";
}

function formatSsrfError(
  err: SsrfBlockedError,
  allowPrivateIps: boolean,
): string {
  if (
    !allowPrivateIps &&
    err.message.toLowerCase().includes("private, link-local")
  ) {
    return "Target URL resolves to a private or loopback IP address. Set KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true to allow local network targets.";
  }
  return sanitizeError(err.message.replace(/WebDAV server/gi, "Push target"));
}

export async function validatePushTargetUrl(
  rawUrl: string,
  options?: { allowPrivateIps?: boolean },
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "Push target URL is required" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid push target URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: `Scheme not allowed: ${parsed.protocol} (use http: or https:)`,
    };
  }

  const allowPrivateIps = options?.allowPrivateIps ?? isPrivatePushIpAllowed();
  try {
    await resolveSafeTarget(trimmed, { allowPrivateIps });
    return { ok: true, url: trimmed };
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return { ok: false, error: formatSsrfError(err, allowPrivateIps) };
    }
    return {
      ok: false,
      error: sanitizeError(
        err instanceof Error ? err.message : "Invalid push target URL",
      ),
    };
  }
}

export function formatAuthorizationHeader(rawToken: string): string | null {
  const cleaned = rawToken.replace(/[\r\n]+/g, "").trim();
  if (!cleaned) return null;
  if (/^(Bearer|Basic)\s+/i.test(cleaned)) {
    return cleaned;
  }
  return `Bearer ${cleaned}`;
}

function toArrayBuffer(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  return encoded.buffer.slice(
    encoded.byteOffset,
    encoded.byteOffset + encoded.byteLength,
  );
}

function defaultExternalPushFetch(
  rawUrl: string,
  init: {
    method: string;
    headers: Headers;
    body?: ArrayBuffer;
    signal?: AbortSignal;
  },
  options?: { allowPrivateIps?: boolean },
) {
  return ssrfSafeFetch(
    rawUrl,
    {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal: init.signal,
    },
    options,
  );
}

export async function dispatchToExternalTarget(
  target: ExternalPushTargetConfig,
  payload: ExternalPushPayload,
  options?: {
    fetchFn?: ExternalPushFetch;
    timeoutMs?: number;
    allowPrivateIps?: boolean;
  },
): Promise<ExternalPushDispatchResult> {
  const fetchFn = options?.fetchFn ?? defaultExternalPushFetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;
  const allowPrivateIps = options?.allowPrivateIps ?? isPrivatePushIpAllowed();

  const headers = new Headers();
  if (target.auth_token) {
    const authHeader = formatAuthorizationHeader(target.auth_token);
    if (authHeader) {
      headers.set("Authorization", authHeader);
    }
  }

  let bodyBuffer: ArrayBuffer;
  if (target.kind === "ntfy") {
    const title = sanitizeSingleLine(payload.title) || "Kagelin";
    const eventTag = NTFY_EVENT_TAGS[payload.event];
    headers.set("Content-Type", "text/plain; charset=utf-8");
    headers.set("Title", title);
    headers.set("Tags", eventTag ? `kagelin,${eventTag}` : "kagelin");
    bodyBuffer = toArrayBuffer(payload.body.trim() || title);
  } else {
    headers.set("Content-Type", "application/json; charset=utf-8");
    bodyBuffer = toArrayBuffer(
      JSON.stringify({
        event: payload.event,
        title: payload.title,
        body: payload.body,
        url: payload.url ?? "/",
        timestamp: payload.timestamp ?? new Date().toISOString(),
        data: payload.data ?? {},
      }),
    );
  }

  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const abortPromise = new Promise<never>((_, reject) => {
      if (controller.signal.aborted) {
        reject(new Error("Push target request timed out"));
        return;
      }
      controller.signal.addEventListener(
        "abort",
        () => reject(new Error("Push target request timed out")),
        { once: true },
      );
    });

    const fetchPromise = fetchFn(
      target.url,
      {
        method: "POST",
        headers,
        body: bodyBuffer,
        signal: controller.signal,
      },
      { allowPrivateIps },
    );
    fetchPromise.catch(() => {});

    const response = await Promise.race([fetchPromise, abortPromise]);

    if (response.ok) {
      return { ok: true, statusCode: response.status };
    }

    const detail = response.statusText
      ? `HTTP ${response.status} ${response.statusText}`
      : `HTTP ${response.status}`;
    return {
      ok: false,
      statusCode: response.status,
      error: sanitizeError(detail),
    };
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return { ok: false, error: formatSsrfError(err, allowPrivateIps) };
    }
    return {
      ok: false,
      error: sanitizeError(
        err instanceof Error ? err.message : "Push target delivery failed",
      ),
    };
  } finally {
    clearTimeout(timerId);
  }
}
