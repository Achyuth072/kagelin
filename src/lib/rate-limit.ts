// In-memory sliding window, scoped to this server instance.

const LIMITS = {
  // Unauthenticated proxy — limited per IP.
  webdav: { maxRequests: 60, windowMs: 60_000 },
  // Authenticated push sends — limited per user.
  "push-send": { maxRequests: 10, windowMs: 60_000 },
  // Authenticated CalDAV BFF endpoints — limited per user.
  "caldav-connect": { maxRequests: 10, windowMs: 60_000 },
  "caldav-proxy": { maxRequests: 120, windowMs: 60_000 },
  // Telemetry ingestion — limited per IP.
  telemetry: { maxRequests: 60, windowMs: 60_000 },
} as const satisfies Record<string, { maxRequests: number; windowMs: number }>;

export type RateLimitName = keyof typeof LIMITS;

export type RateLimitResult =
  | { allowed: true }
  | {
      allowed: false;
      limit: number;
      remaining: number;
      // Unix ms timestamp when the window resets.
      reset: number;
    };

export const MAX_STORED_KEYS = 5000;
const MAX_WINDOW_MS = Math.max(
  ...Object.values(LIMITS).map((item) => item.windowMs),
);
const requestBuckets = new Map<string, number[]>();

// Drops idle buckets, then the oldest ones if still over capacity.
function pruneBuckets(now: number): void {
  for (const [key, timestamps] of requestBuckets.entries()) {
    const latest = timestamps[timestamps.length - 1];
    if (!latest || now - latest > MAX_WINDOW_MS) {
      requestBuckets.delete(key);
    }
  }

  if (requestBuckets.size > MAX_STORED_KEYS) {
    const overflow = requestBuckets.size - MAX_STORED_KEYS;
    let evicted = 0;
    for (const key of requestBuckets.keys()) {
      requestBuckets.delete(key);
      evicted++;
      if (evicted >= overflow) break;
    }
  }
}

// Consumes one request against the named limit.
export async function checkRateLimit(
  name: RateLimitName,
  identifier: string,
): Promise<RateLimitResult> {
  const config = LIMITS[name];
  const key = `${name}:${identifier}`;
  const now = Date.now();
  const windowStart = now - config.windowMs;

  const existing = requestBuckets.get(key) ?? [];
  const validTimestamps = existing.filter((t) => t > windowStart);

  if (validTimestamps.length >= config.maxRequests) {
    // A slot opens when the oldest of the max requests expires.
    const earliest = validTimestamps[0] ?? now;
    const reset = earliest + config.windowMs;

    requestBuckets.set(key, validTimestamps);
    return {
      allowed: false,
      limit: config.maxRequests,
      remaining: 0,
      reset,
    };
  }

  validTimestamps.push(now);
  requestBuckets.set(key, validTimestamps);

  if (requestBuckets.size > MAX_STORED_KEYS) {
    pruneBuckets(now);
  }

  return { allowed: true };
}

// Returns a 429 response when rate limited, or null when allowed.
export async function enforceRateLimit(
  name: RateLimitName,
  identifier: string,
): Promise<Response | null> {
  const result = await checkRateLimit(name, identifier);
  if (result.allowed) return null;

  return Response.json(
    { error: "Too many requests" },
    {
      status: 429,
      headers: {
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "Retry-After": String(
          Math.max(0, Math.ceil((result.reset - Date.now()) / 1000)),
        ),
      },
    },
  );
}

export const MAX_TRUST_PROXY_HOPS = 5;

export function parseTrustProxyHops(
  raw: string | boolean | number | undefined,
): number {
  if (typeof raw === "boolean") return raw ? 1 : 0;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0
      ? Math.min(raw, MAX_TRUST_PROXY_HOPS)
      : 0;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === "true") return 1;
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return parsed > 0 ? Math.min(parsed, MAX_TRUST_PROXY_HOPS) : 0;
    }
  }
  return 0;
}

function parseIpv4Octets(input: string): number[] | null {
  const parts = input.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function parseIpv6Groups(input: string): number[] | null {
  const parts = input.split("::");
  if (parts.length > 2) return null;

  const expandSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const octets = parseIpv4Octets(tok);
        if (!octets) return null;
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(tok)) return null;
        groups.push(parseInt(tok, 16));
      }
    }
    return groups;
  };

  const left = expandSide(parts[0]);
  if (!left) return null;
  if (parts.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = expandSide(parts[1]);
  if (!right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

// Normalizes IPv4, unwraps IPv4-mapped IPv6 (dotted or hex), and buckets
// IPv6 clients by /64 prefix to prevent SLAAC address rotation bypasses.
export function normalizeIpForRateLimit(rawIp: string): string {
  let ip = rawIp.trim();
  if (!ip) return "";

  if (ip.startsWith("[")) {
    const closeBracket = ip.indexOf("]");
    if (closeBracket > 1) {
      ip = ip.slice(1, closeBracket);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(":"));
  }

  const zoneIdx = ip.indexOf("%");
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }

  if (parseIpv4Octets(ip)) {
    return ip;
  }

  if (ip.includes(":")) {
    const groups = parseIpv6Groups(ip);
    if (groups) {
      const isIpv4Mapped =
        groups[0] === 0 &&
        groups[1] === 0 &&
        groups[2] === 0 &&
        groups[3] === 0 &&
        groups[4] === 0 &&
        groups[5] === 0xffff;
      if (isIpv4Mapped) {
        return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
      }
      return `${groups
        .slice(0, 4)
        .map((g) => g.toString(16))
        .join(":")}::/64`;
    }
  }

  return ip.toLowerCase();
}

// Best-effort client IP extraction behind Vercel or reverse proxies.
// When trustProxy is explicitly false or 0 (self-hosted without reverse proxy),
// ignore forwarded headers so clients cannot spoof rate-limit buckets.
export function getClientIp(
  request: Request,
  options?: {
    trustProxy?: boolean | number;
    fallbackIp?: string;
    preferVercelHeader?: boolean;
  },
): string {
  const explicitProxyMode = options?.trustProxy !== undefined;
  const hops = explicitProxyMode ? parseTrustProxyHops(options.trustProxy) : 1;

  if (hops === 0) {
    return normalizeIpForRateLimit(options?.fallbackIp ?? "") || "direct";
  }

  const useVercelHeader =
    options?.preferVercelHeader ?? process.env.VERCEL === "1";
  if (useVercelHeader) {
    const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
    if (vercelForwarded) {
      const ips = vercelForwarded
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const selected = ips[ips.length - 1];
      if (selected) return normalizeIpForRateLimit(selected);
    }
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const ips = forwardedFor
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (ips.length > 0) {
      const selected = ips[Math.max(0, ips.length - hops)];
      if (selected) return normalizeIpForRateLimit(selected);
    }
  }

  if (explicitProxyMode) {
    return normalizeIpForRateLimit(options?.fallbackIp ?? "") || "unknown";
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return normalizeIpForRateLimit(realIp);

  return normalizeIpForRateLimit(options?.fallbackIp ?? "") || "unknown";
}

// Clears stored history; used by unit tests.
export function resetRateLimitsForTesting(): void {
  requestBuckets.clear();
}

// Current bucket count; used by unit tests.
export function getStoredKeyCountForTesting(): number {
  return requestBuckets.size;
}
