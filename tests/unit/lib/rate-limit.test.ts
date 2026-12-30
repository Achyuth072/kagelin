import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  checkRateLimit,
  enforceRateLimit,
  getClientIp,
  getStoredKeyCountForTesting,
  MAX_STORED_KEYS,
  normalizeIpForRateLimit,
  parseTrustProxyHops,
  resetRateLimitsForTesting,
} from "@/lib/rate-limit";

describe("rate-limit (in-memory sliding window)", () => {
  beforeEach(() => {
    resetRateLimitsForTesting();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows requests up to maxRequests within the window", async () => {
    for (let i = 0; i < 10; i++) {
      const result = await checkRateLimit("push-send", "user-1");
      expect(result.allowed).toBe(true);
    }

    const blocked = await checkRateLimit("push-send", "user-1");
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.limit).toBe(10);
      expect(blocked.remaining).toBe(0);
      expect(blocked.reset).toBeGreaterThan(Date.now());
    }
  });

  it("recovers capacity as the sliding window advances", async () => {
    const startTime = 100_000;
    vi.setSystemTime(startTime);

    for (let i = 0; i < 10; i++) {
      await checkRateLimit("push-send", "user-1");
    }

    const blocked = await checkRateLimit("push-send", "user-1");
    expect(blocked.allowed).toBe(false);

    // Still inside the 60s window
    vi.advanceTimersByTime(30_000);
    const stillBlocked = await checkRateLimit("push-send", "user-1");
    expect(stillBlocked.allowed).toBe(false);

    // Past the first request's window
    vi.advanceTimersByTime(31_000);
    const nowAllowed = await checkRateLimit("push-send", "user-1");
    expect(nowAllowed.allowed).toBe(true);
  });

  it("isolates rate limits by identifier and route name", async () => {
    for (let i = 0; i < 10; i++) {
      await checkRateLimit("push-send", "user-1");
    }

    expect((await checkRateLimit("push-send", "user-1")).allowed).toBe(false);
    expect((await checkRateLimit("push-send", "user-2")).allowed).toBe(true);
    expect((await checkRateLimit("telemetry", "user-1")).allowed).toBe(true);
  });

  it("getClientIp reads rightmost x-forwarded-for hop, falling back to x-real-ip then unknown", () => {
    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
        }),
      ),
    ).toBe("5.6.7.8");

    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: { "x-forwarded-for": "9.9.9.9, 1.2.3.4, 5.6.7.8" },
        }),
        { trustProxy: 2 },
      ),
    ).toBe("1.2.3.4");

    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: { "x-real-ip": "9.9.9.9" },
        }),
      ),
    ).toBe("9.9.9.9");

    // Explicit Self-Hosted proxy mode ignores spoofable x-real-ip when XFF is absent
    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: { "x-real-ip": "9.9.9.9" },
        }),
        { trustProxy: true, fallbackIp: "10.0.0.2" },
      ),
    ).toBe("10.0.0.2");

    // x-vercel-forwarded-for is ignored unless preferVercelHeader / VERCEL=1
    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: {
            "x-vercel-forwarded-for": "8.8.8.8",
            "x-forwarded-for": "1.2.3.4",
          },
        }),
        { trustProxy: true },
      ),
    ).toBe("1.2.3.4");

    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: {
            "x-vercel-forwarded-for": "8.8.8.8",
            "x-forwarded-for": "1.2.3.4",
          },
        }),
        { trustProxy: true, preferVercelHeader: true },
      ),
    ).toBe("8.8.8.8");

    expect(
      getClientIp(
        new Request("http://localhost", {
          headers: { "x-forwarded-for": "   " },
        }),
      ),
    ).toBe("unknown");

    expect(getClientIp(new Request("http://localhost"))).toBe("unknown");
  });

  it("parseTrustProxyHops parses booleans, integers, and clamps to 0..5", () => {
    expect(parseTrustProxyHops(undefined)).toBe(0);
    expect(parseTrustProxyHops(false)).toBe(0);
    expect(parseTrustProxyHops("false")).toBe(0);
    expect(parseTrustProxyHops("invalid")).toBe(0);
    expect(parseTrustProxyHops(true)).toBe(1);
    expect(parseTrustProxyHops("true")).toBe(1);
    expect(parseTrustProxyHops("2")).toBe(2);
    expect(parseTrustProxyHops("99")).toBe(5);
  });

  it("normalizeIpForRateLimit canonicalizes IPv6 to /64 and unwraps IPv4-mapped addresses", () => {
    expect(normalizeIpForRateLimit("192.0.2.1:54321")).toBe("192.0.2.1");
    expect(normalizeIpForRateLimit("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(normalizeIpForRateLimit("::ffff:c000:0201")).toBe("192.0.2.1");
    expect(normalizeIpForRateLimit("[2001:db8:abcd:0012::1]:443")).toBe(
      "2001:db8:abcd:12::/64",
    );
    expect(normalizeIpForRateLimit("2001:db8:abcd:12:ffff::99%eth0")).toBe(
      "2001:db8:abcd:12::/64",
    );
  });

  it("bounds memory by pruning expired entries when capacity is exceeded", async () => {
    const startTime = 100_000;
    vi.setSystemTime(startTime);

    for (let i = 0; i < 5001; i++) {
      await checkRateLimit("push-send", `bulk-${i}`);
    }

    // Advance beyond active window to expire bulk entries
    vi.advanceTimersByTime(70_000);

    const res = await checkRateLimit("push-send", "trigger-prune");
    expect(res.allowed).toBe(true);
    expect(getStoredKeyCountForTesting()).toBe(1);
  });

  it("evicts oldest buckets once active keys exceed MAX_STORED_KEYS", async () => {
    vi.setSystemTime(100_000);

    for (let i = 0; i < MAX_STORED_KEYS + 1; i++) {
      const result = await checkRateLimit("push-send", `bulk-${i}`);
      expect(result.allowed).toBe(true);
    }

    expect(getStoredKeyCountForTesting()).toBe(MAX_STORED_KEYS);
  });

  it("enforceRateLimit returns null when request is allowed", async () => {
    const response = await enforceRateLimit("webdav", "client-1");
    expect(response).toBeNull();
  });

  it("enforceRateLimit returns a 429 response with headers when limit is exceeded", async () => {
    const now = 200_000;
    vi.setSystemTime(now);

    for (let i = 0; i < 60; i++) {
      await enforceRateLimit("webdav", "client-1");
    }

    const response = await enforceRateLimit("webdav", "client-1");
    expect(response?.status).toBe(429);
    expect(response?.headers.get("X-RateLimit-Limit")).toBe("60");
    expect(response?.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(response?.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});
