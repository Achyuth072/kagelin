import dns from "node:dns/promises";
import { Agent, fetch as undiciFetch } from "undici";
import ipaddr from "ipaddr.js";

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

const PRIVATE_OPT_IN_RANGES = new Set([
  "unicast",
  "private",
  "loopback",
  "uniqueLocal",
  "carrierGradeNat",
]);

function isAllowedIp(ip: string, allowPrivateIps: boolean): boolean {
  let addr = ipaddr.parse(ip);

  if (addr.kind() === "ipv6") {
    const v6 = addr as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) {
      addr = v6.toIPv4Address();
    } else if (
      v6.parts[0] === 0 &&
      v6.parts[1] === 0 &&
      v6.parts[2] === 0 &&
      v6.parts[3] === 0 &&
      v6.parts[4] === 0 &&
      v6.parts[5] === 0 &&
      (v6.parts[6] !== 0 || v6.parts[7] > 1)
    ) {
      // Deprecated IPv4-compatible IPv6 (::/96) — unwrap and validate as IPv4.
      const ipv4 = `${v6.parts[6] >> 8}.${v6.parts[6] & 0xff}.${v6.parts[7] >> 8}.${v6.parts[7] & 0xff}`;
      addr = ipaddr.parse(ipv4);
    }
  }

  const range = addr.range();
  return allowPrivateIps
    ? PRIVATE_OPT_IN_RANGES.has(range)
    : range === "unicast";
}

export function assertSafePushEndpoint(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("Invalid push subscription endpoint");
  }
  if (url.protocol !== "https:") {
    throw new SsrfBlockedError("Push subscription endpoint must use HTTPS");
  }
  if (url.username || url.password) {
    throw new SsrfBlockedError(
      "Push subscription endpoint must not include credentials",
    );
  }
  const hostname = url.hostname
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.+$/, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new SsrfBlockedError(
      "Push subscription endpoint host is not allowed",
    );
  }
  if (ipaddr.isValid(hostname) && !isAllowedIp(hostname, false)) {
    throw new SsrfBlockedError(
      "Push subscription endpoint resolves to a disallowed IP",
    );
  }
  return url;
}

export async function assertSafePushEndpointResolved(
  rawUrl: string,
): Promise<SafeTarget> {
  assertSafePushEndpoint(rawUrl);
  return resolveSafeTarget(rawUrl, { allowPrivateIps: false });
}

export interface SafeTarget {
  url: URL;
  pinnedIp: string;
  family: 4 | 6;
}

export async function resolveSafeTarget(
  rawUrl: string,
  options?: { allowPrivateIps?: boolean },
): Promise<SafeTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("Invalid WebDAV server URL");
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new SsrfBlockedError(`Scheme not allowed: ${url.protocol}`);
  }

  // Strip IPv6 literal brackets and trailing FQDN dots so dns.lookup and ipaddr agree.
  const hostname = url.hostname.replace(/^\[(.*)\]$/, "$1").replace(/\.+$/, "");
  if (!hostname) {
    throw new SsrfBlockedError("Invalid WebDAV server URL");
  }

  let resolvedList: Array<{ address: string; family: number }>;
  try {
    const raw = (await dns.lookup(hostname, { all: true })) as
      | Array<{ address: string; family: number }>
      | { address: string; family: number };
    resolvedList = Array.isArray(raw) ? raw : [raw];
  } catch {
    throw new SsrfBlockedError("Could not resolve WebDAV server host");
  }

  if (resolvedList.length === 0) {
    throw new SsrfBlockedError("Could not resolve WebDAV server host");
  }

  const allowPrivateIps = options?.allowPrivateIps ?? false;
  for (const entry of resolvedList) {
    if (!isAllowedIp(entry.address, allowPrivateIps)) {
      throw new SsrfBlockedError(
        "WebDAV server resolves to a private, link-local, or otherwise disallowed address",
      );
    }
  }

  const primary = resolvedList[0];
  return {
    url,
    pinnedIp: primary.address,
    family: primary.family === 6 ? 6 : 4,
  };
}

// Custom lookup that returns the pinned IP to prevent DNS rebinding.
// Supports options.all array callback required by Node's autoSelectFamily.
export function pinnedLookup(pinnedIp: string, family: 4 | 6) {
  return (
    _hostname: string,
    options: { all?: boolean } | undefined,
    callback: (
      err: Error | null,
      address: string | { address: string; family: number }[],
      family?: number,
    ) => void,
  ): void => {
    if (options?.all) {
      callback(null, [{ address: pinnedIp, family }]);
    } else {
      callback(null, pinnedIp, family);
    }
  };
}

// Pool agents by hostname + pinned IP to reuse TCP/TLS connections without pinning stale IPs.
const MAX_POOLED_AGENTS = 8;
const agentPool = new Map<string, Agent>();

function getPinnedAgent(target: SafeTarget): Agent {
  const key = `${target.url.hostname}|${target.pinnedIp}`;
  const pooled = agentPool.get(key);
  if (pooled) return pooled;

  if (agentPool.size >= MAX_POOLED_AGENTS) {
    const oldest = agentPool.entries().next().value;
    if (oldest) {
      agentPool.delete(oldest[0]);
      oldest[1].close().catch(() => {});
    }
  }

  const agent = new Agent({
    connect: { lookup: pinnedLookup(target.pinnedIp, target.family) },
  });
  agentPool.set(key, agent);
  return agent;
}

export async function ssrfSafeFetch(
  rawUrl: string,
  init: {
    method: string;
    headers: Headers;
    body?: ArrayBuffer;
    signal?: AbortSignal;
  },
  options?: { allowPrivateIps?: boolean },
) {
  const target = await resolveSafeTarget(rawUrl, options);
  return undiciFetch(target.url, {
    method: init.method,
    headers: init.headers,
    body: init.body ?? null,
    signal: init.signal,
    dispatcher: getPinnedAgent(target),
    // Redirects are manual so following a 3xx cannot bypass the pinned IP.
    redirect: "manual",
    duplex: "half",
  });
}
