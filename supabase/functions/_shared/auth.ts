export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export function parseSecretKeys(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return [];
    }
    return Object.values(parsed as Record<string, unknown>).filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
  } catch {
    return [];
  }
}

export function isServiceRoleAuthorized(
  authHeader: string | null,
  serviceRoleKey: string,
  extraSecretKeys: readonly string[] = [],
  apiKeyHeader: string | null = null,
): boolean {
  const allowedKeys = [serviceRoleKey, ...extraSecretKeys].filter(
    (key) => key.length > 0,
  );
  if (allowedKeys.length === 0) return false;

  const candidates: string[] = [];
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    if (token.length > 0) candidates.push(token);
  }
  if (apiKeyHeader && apiKeyHeader.length > 0) {
    candidates.push(apiKeyHeader);
  }
  if (candidates.length === 0) return false;

  let matched = false;
  for (const candidate of candidates) {
    for (const allowedKey of allowedKeys) {
      if (timingSafeEqual(candidate, allowedKey)) {
        matched = true;
      }
    }
  }
  return matched;
}

export function requireServiceRole(
  req: Request,
  serviceRoleKey: string,
  secretKeysJson?: string,
): Response | null {
  if (
    !isServiceRoleAuthorized(
      req.headers.get("Authorization"),
      serviceRoleKey,
      parseSecretKeys(secretKeysJson),
      req.headers.get("apikey"),
    )
  ) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      headers: { "Content-Type": "application/json" },
      status: 401,
    });
  }
  return null;
}

function parseIPv6Groups(host: string): number[] | null {
  if (host.includes("%")) return null;
  const halves = host.split("::");
  if (halves.length > 2) return null;

  const parseHalf = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(token);
        if (!v4) return null;
        const octets = [
          Number(v4[1]),
          Number(v4[2]),
          Number(v4[3]),
          Number(v4[4]),
        ];
        if (octets.some((n) => n > 255)) return null;
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        groups.push(parseInt(token, 16));
      }
    }
    return groups;
  };

  const left = parseHalf(halves[0]);
  if (!left) return null;
  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseHalf(halves[1]);
  if (!right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isDisallowedIPv6(host: string): boolean {
  const g = parseIPv6Groups(host);
  if (!g) return true;
  const [g0, g1, g2, g3, g4, g5] = g;
  return (
    // Unspecified (::), loopback (::1), and deprecated IPv4-compatible (::/96)
    (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) ||
    // IPv4-mapped (::ffff:0:0/96)
    (g0 === 0 &&
      g1 === 0 &&
      g2 === 0 &&
      g3 === 0 &&
      g4 === 0 &&
      g5 === 0xffff) ||
    // RFC 2765 SIIT IPv4-translated (::ffff:0:0:0/96)
    (g0 === 0 &&
      g1 === 0 &&
      g2 === 0 &&
      g3 === 0 &&
      g4 === 0xffff &&
      g5 === 0) ||
    // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
    (g0 === 0x0064 && g1 === 0xff9b) ||
    // Teredo (2001:0000::/32)
    (g0 === 0x2001 && g1 === 0x0000) ||
    // Documentation (2001:db8::/32)
    (g0 === 0x2001 && g1 === 0x0db8) ||
    // 6to4 (2002::/16)
    g0 === 0x2002 ||
    // Discard-only (100::/64)
    (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) ||
    // Unique local (fc00::/7)
    (g0 & 0xfe00) === 0xfc00 ||
    // Link-local (fe80::/10)
    (g0 & 0xffc0) === 0xfe80 ||
    // Deprecated site-local (fec0::/10)
    (g0 & 0xffc0) === 0xfec0 ||
    // Multicast (ff00::/8)
    (g0 & 0xff00) === 0xff00
  );
}

export function isAllowedPushEndpoint(subscription: unknown): boolean {
  if (typeof subscription !== "object" || subscription === null) return false;
  const endpoint = (subscription as { endpoint?: unknown }).endpoint;
  if (typeof endpoint !== "string") return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }

  if (host.includes(":")) {
    return !isDisallowedIPv6(host);
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    ) {
      return false;
    }
  }
  return true;
}
