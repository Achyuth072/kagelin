import { describe, it, expect } from "vitest";
import { CalDavSyncError, normalizeRetryAfterMs } from "@/lib/caldav/errors";
import { describeError } from "@/lib/errors/describeError";

describe("CalDavSyncError & describeError", () => {
  it("exposes only E2EE-safe metadata and omits raw XML/ICS from message and diagnostics", () => {
    const sensitiveXml =
      "<D:error><D:valid-sync-token/></D:error><C:calendar-data>SUMMARY:Secret Oncology Visit</C:calendar-data>";
    const err = new CalDavSyncError({
      code: "SYNC_TOKEN_EXPIRED",
      httpStatus: 403,
      davErrorTag: "valid-sync-token",
      method: "REPORT",
      phase: "sync-collection",
      fallbackUsed: true,
      retryAfterMs: 30_000,
      correlationId: "corr-123",
      message: `Upstream failed with ${sensitiveXml}`,
    });

    expect(err.name).toBe("CalDavSyncError");
    expect(err.code).toBe("SYNC_TOKEN_EXPIRED");
    expect(err.httpStatus).toBe(403);
    expect(err.davErrorTag).toBe("valid-sync-token");
    expect(err.method).toBe("REPORT");
    expect(err.phase).toBe("sync-collection");
    expect(err.fallbackUsed).toBe(true);
    expect(err.retryAfterMs).toBe(30_000);
    expect(err.correlationId).toBe("corr-123");

    const described = describeError(err);
    expect(described).toContain("CalDavSyncError");
    expect(described).toContain("code=SYNC_TOKEN_EXPIRED");
    expect(described).toContain("status=403");
    expect(described).toContain("dav=valid-sync-token");
    expect(described).toContain("method=REPORT");
    expect(described).toContain("phase=sync-collection");
    expect(described).toContain("fallback=true");
    expect(described).toContain("retryAfterMs=30000");
    expect(described).toContain("corr=corr-123");
    expect(described).not.toContain("Secret");
    expect(described).not.toContain("Oncology");
    expect(described).not.toContain("<D:error>");
  });

  it("drops unsafe davErrorTag or correlationId values that do not match opaque token format", () => {
    const err = new CalDavSyncError({
      code: "HTTP_ERROR",
      httpStatus: 500,
      davErrorTag: "Secret Meeting <xml>",
      correlationId: "user=alice@example.com",
    });

    const described = describeError(err);
    expect(described).toBe("CalDavSyncError code=HTTP_ERROR status=500");
    expect(described).not.toContain("Secret");
    expect(described).not.toContain("alice");
  });

  it("normalizes Retry-After header values in seconds and HTTP-date", () => {
    expect(normalizeRetryAfterMs("45")).toBe(45_000);
    expect(normalizeRetryAfterMs("0")).toBe(0);
    expect(normalizeRetryAfterMs("-5")).toBeUndefined();
    expect(normalizeRetryAfterMs(null)).toBeUndefined();

    const future = new Date(Date.now() + 10_000).toUTCString();
    const parsed = normalizeRetryAfterMs(future);
    expect(parsed).toBeDefined();
    expect(parsed!).toBeGreaterThan(5_000);
    expect(parsed!).toBeLessThanOrEqual(11_000);
  });
});
