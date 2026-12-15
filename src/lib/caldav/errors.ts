export type CalDavErrorCode =
  | "AUTH_FAILED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "PRECONDITION_FAILED"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "SHARD_RELOCATED"
  | "SYNC_TOKEN_EXPIRED"
  | "METHOD_NOT_SUPPORTED"
  | "PAYLOAD_TOO_LARGE"
  | "RESPONSE_TOO_LARGE"
  | "INVALID_XML"
  | "NETWORK_ERROR"
  | "HTTP_ERROR";

export type CalDavMethod =
  "PROPFIND" | "REPORT" | "GET" | "HEAD" | "PUT" | "DELETE";

export type CalDavPhase =
  | "meta"
  | "sync-collection"
  | "propfind-etag"
  | "multiget"
  | "query"
  | "get"
  | "put"
  | "delete";

export interface CalDavSyncErrorInit {
  code: CalDavErrorCode;
  httpStatus?: number;
  davErrorTag?: string;
  method?: CalDavMethod;
  phase?: CalDavPhase;
  fallbackUsed?: boolean;
  retryAfterMs?: number;
  correlationId?: string;
  /** Accepted for Error ergonomics, but never stored to avoid leaking XML/ICS. */
  message?: string;
}

/**
 * E2EE-safe error type for CalDAV transport operations.
 * Stores only structured, non-sensitive diagnostic metadata — never XML, ICS, or credentials.
 */
export class CalDavSyncError extends Error {
  readonly code: CalDavErrorCode;
  readonly httpStatus?: number;
  readonly davErrorTag?: string;
  readonly method?: CalDavMethod;
  readonly phase?: CalDavPhase;
  readonly fallbackUsed?: boolean;
  readonly retryAfterMs?: number;
  readonly correlationId?: string;

  constructor(init: CalDavSyncErrorInit) {
    super(`CalDAV ${init.code}`);
    this.name = "CalDavSyncError";
    this.code = init.code;
    this.httpStatus = init.httpStatus;
    this.davErrorTag = init.davErrorTag;
    this.method = init.method;
    this.phase = init.phase;
    this.fallbackUsed = init.fallbackUsed;
    this.retryAfterMs = init.retryAfterMs;
    this.correlationId = init.correlationId;
  }
}

/**
 * Parses an HTTP Retry-After header (delay-seconds or HTTP-date) into milliseconds.
 */
export function normalizeRetryAfterMs(
  headerValue: string | null | undefined,
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  if (/^-?\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds >= 0 ? seconds * 1000 : undefined;
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) return undefined;
  const delta = parsedMs - Date.now();
  return delta > 0 ? delta : 0;
}
