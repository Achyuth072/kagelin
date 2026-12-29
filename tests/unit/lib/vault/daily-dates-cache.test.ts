import { describe, it, expect, vi, beforeEach } from "vitest";

const idbStore = new Map<string, unknown>();
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => idbStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

import {
  clearDailyDatesCache,
  dailyDatesCacheKey,
  getVaultOwnerScope,
  loadSavedDailyNoteDates,
  saveSavedDailyNoteDates,
  updateSavedDailyNoteDate,
} from "@/lib/vault/daily-dates-cache";

describe("daily-dates-cache", () => {
  beforeEach(() => {
    idbStore.clear();
    vi.clearAllMocks();
  });

  it("scopes cache keys by owner", () => {
    const guestScope = getVaultOwnerScope({ kind: "guest" });
    const accountScope = getVaultOwnerScope({
      kind: "account",
      userId: "user-123",
    });

    expect(dailyDatesCacheKey(guestScope)).toBe("vault:daily-dates:guest");
    expect(dailyDatesCacheKey(accountScope)).toBe(
      "vault:daily-dates:account:user-123",
    );
  });

  it("saves, deduplicates, sorts, and filters invalid dates", async () => {
    const saved = await saveSavedDailyNoteDates("account:user-1", [
      "2026-12-27",
      "not-a-date",
      "2026-12-25",
      "2026-12-27",
    ]);

    expect(saved).toEqual(["2026-12-25", "2026-12-27"]);
    expect(idbStore.get("vault:daily-dates:account:user-1")).toEqual([
      "2026-12-25",
      "2026-12-27",
    ]);
    expect(await loadSavedDailyNoteDates("account:user-1")).toEqual([
      "2026-12-25",
      "2026-12-27",
    ]);
    expect(await loadSavedDailyNoteDates("account:user-2")).toEqual([]);
  });

  it("updates single dates without clobbering other accounts", async () => {
    await updateSavedDailyNoteDate("guest", "2026-12-20", true);
    await updateSavedDailyNoteDate("account:user-1", "2026-12-21", true);
    await updateSavedDailyNoteDate("account:user-1", "2026-12-22", true);
    await updateSavedDailyNoteDate("account:user-1", "2026-12-21", false);

    expect(await loadSavedDailyNoteDates("guest")).toEqual(["2026-12-20"]);
    expect(await loadSavedDailyNoteDates("account:user-1")).toEqual([
      "2026-12-22",
    ]);
  });

  it("ignores invalid date updates", async () => {
    await saveSavedDailyNoteDates("guest", ["2026-12-20"]);
    const result = await updateSavedDailyNoteDate("guest", "2026/12/21", true);
    expect(result).toEqual(["2026-12-20"]);
  });

  it("clears a specific owner scope while leaving others intact", async () => {
    await saveSavedDailyNoteDates("guest", ["2026-12-20"]);
    await saveSavedDailyNoteDates("account:user-1", ["2026-12-21"]);

    await clearDailyDatesCache("account:user-1");

    expect(idbStore.has("vault:daily-dates:account:user-1")).toBe(false);
    expect(await loadSavedDailyNoteDates("guest")).toEqual(["2026-12-20"]);
  });

  it("clears all indexed scopes when called without a scope", async () => {
    await saveSavedDailyNoteDates("guest", ["2026-12-20"]);
    await saveSavedDailyNoteDates("account:user-1", ["2026-12-21"]);
    await saveSavedDailyNoteDates("account:user-2", ["2026-12-22"]);

    await clearDailyDatesCache();

    expect(idbStore.has("vault:daily-dates:guest")).toBe(false);
    expect(idbStore.has("vault:daily-dates:account:user-1")).toBe(false);
    expect(idbStore.has("vault:daily-dates:account:user-2")).toBe(false);
    expect(idbStore.size).toBe(0);
  });
});
