import { describe, it, expect, vi, beforeEach } from "vitest";

const store = new Map<string, unknown>();

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => store.get(key)),
  set: vi.fn(async (key: string, val: unknown) => {
    store.set(key, val);
  }),
  del: vi.fn(async (key: string) => {
    store.delete(key);
  }),
}));

import {
  buildRawIcsCacheKey,
  createRawIcsCache,
  normalizeEtag,
} from "@/lib/caldav/raw-ics-cache";

describe("raw-ics-cache", () => {
  beforeEach(() => {
    store.clear();
  });

  it("normalizes quoted and weak ETags in cache keys", () => {
    expect(normalizeEtag('W/"abc-123"')).toBe("abc-123");
    expect(normalizeEtag('"abc-123"')).toBe("abc-123");
    expect(normalizeEtag("abc-123")).toBe("abc-123");
    expect(buildRawIcsCacheKey("uid-1", 'W/"etag-9"')).toBe(
      "caldav-ics:uid-1:etag-9",
    );
  });

  it("stores and retrieves raw ICS by uid and normalized ETag", async () => {
    const cache = createRawIcsCache();
    const ics =
      "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u1\r\nEND:VEVENT\r\nEND:VCALENDAR";

    const stored = await cache.set("u1", '"e1"', ics);
    expect(stored).toBe(true);
    expect(await cache.get("u1", 'W/"e1"')).toBe(ics);
    expect(await cache.get("u1", "e2")).toBeNull();
  });

  it("skips caching items containing ATTACH", async () => {
    const cache = createRawIcsCache();
    const icsWithAttach = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:u-attach",
      "ATTACH;FMTTYPE=application/pdf:https://example.com/doc.pdf",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    expect(await cache.set("u-attach", '"e1"', icsWithAttach)).toBe(false);
    expect(await cache.get("u-attach", '"e1"')).toBeNull();
  });

  it("skips caching items exceeding 64 KB", async () => {
    const cache = createRawIcsCache();
    const oversized = `BEGIN:VCALENDAR\r\nDESCRIPTION:${"x".repeat(65 * 1024)}\r\nEND:VCALENDAR`;

    expect(await cache.set("u-big", '"e1"', oversized)).toBe(false);
    expect(await cache.get("u-big", '"e1"')).toBeNull();
  });

  it("enforces the LRU cap by evicting least-recently-used entries", async () => {
    const cache = createRawIcsCache({ maxEntries: 3 });

    await cache.set("u1", "e1", "ICS-1");
    await cache.set("u2", "e2", "ICS-2");
    await cache.set("u3", "e3", "ICS-3");

    // Touch u1 so u2 becomes the least recently used.
    expect(await cache.get("u1", "e1")).toBe("ICS-1");

    await cache.set("u4", "e4", "ICS-4");

    expect(await cache.get("u2", "e2")).toBeNull();
    expect(await cache.get("u1", "e1")).toBe("ICS-1");
    expect(await cache.get("u3", "e3")).toBe("ICS-3");
    expect(await cache.get("u4", "e4")).toBe("ICS-4");
  });
});
