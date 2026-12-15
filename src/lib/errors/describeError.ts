const SAFE_CODE = /^[A-Za-z0-9_-]{1,32}$/;
const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/;

// Omits message to prevent leaking user payloads echoed in db/provider errors.
export function describeError(error: unknown): string {
  if (typeof error !== "object" || error === null) return "UnknownError";

  const {
    name,
    code,
    status,
    statusCode,
    httpStatus: rawHttpStatus,
    davErrorTag,
    method,
    phase,
    fallbackUsed,
    retryAfterMs,
    correlationId,
  } = error as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    httpStatus?: unknown;
    davErrorTag?: unknown;
    method?: unknown;
    phase?: unknown;
    fallbackUsed?: unknown;
    retryAfterMs?: unknown;
    correlationId?: unknown;
  };

  const parts = [typeof name === "string" && name ? name : "Error"];
  if (typeof code === "string" && SAFE_CODE.test(code))
    parts.push(`code=${code}`);
  const httpStatus =
    typeof status === "number"
      ? status
      : typeof statusCode === "number"
        ? statusCode
        : rawHttpStatus;
  if (typeof httpStatus === "number") parts.push(`status=${httpStatus}`);
  if (typeof davErrorTag === "string" && SAFE_TOKEN.test(davErrorTag))
    parts.push(`dav=${davErrorTag}`);
  if (typeof method === "string" && SAFE_CODE.test(method))
    parts.push(`method=${method}`);
  if (typeof phase === "string" && SAFE_CODE.test(phase))
    parts.push(`phase=${phase}`);
  if (typeof fallbackUsed === "boolean") parts.push(`fallback=${fallbackUsed}`);
  if (typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs))
    parts.push(`retryAfterMs=${retryAfterMs}`);
  if (typeof correlationId === "string" && SAFE_TOKEN.test(correlationId))
    parts.push(`corr=${correlationId}`);
  return parts.join(" ");
}
