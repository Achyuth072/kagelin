import { describe, expect, it } from "vitest";
import {
  computePostponementUpdate,
  shouldTriggerThreeStrike,
  toLocalCalendarDayKey,
} from "@/lib/utils/postpone";

describe("toLocalCalendarDayKey", () => {
  it("preserves yyyy-MM-dd date-only strings without UTC-midnight shift", () => {
    expect(toLocalCalendarDayKey("2026-12-17")).toBe("2026-12-17");
    expect(toLocalCalendarDayKey("2026-01-01")).toBe("2026-01-01");
  });

  it("normalizes Date instances and ISO timestamps to local yyyy-MM-dd", () => {
    const localNoon = new Date(2026, 11, 17, 12, 0, 0);
    expect(toLocalCalendarDayKey(localNoon)).toBe("2026-12-17");
    expect(toLocalCalendarDayKey(localNoon.toISOString())).toBe("2026-12-17");
  });

  it("returns null for null, undefined, empty, or invalid values", () => {
    expect(toLocalCalendarDayKey(null)).toBeNull();
    expect(toLocalCalendarDayKey(undefined)).toBeNull();
    expect(toLocalCalendarDayKey("")).toBeNull();
    expect(toLocalCalendarDayKey("not-a-date")).toBeNull();
  });
});

describe("computePostponementUpdate", () => {
  it("returns null on first-time scheduling (null -> date)", () => {
    expect(
      computePostponementUpdate(
        { do_date: null, postpone_count: 0, original_do_date: null },
        "2026-12-18",
      ),
    ).toBeNull();
  });

  it("returns null when clearing do_date (date -> null)", () => {
    expect(
      computePostponementUpdate(
        {
          do_date: "2026-12-17",
          postpone_count: 1,
          original_do_date: "2026-12-16",
        },
        null,
      ),
    ).toBeNull();
  });

  it("returns null when moving earlier", () => {
    expect(
      computePostponementUpdate(
        {
          do_date: "2026-12-20",
          postpone_count: 1,
          original_do_date: "2026-12-18",
        },
        "2026-12-18",
      ),
    ).toBeNull();
  });

  it("returns null on same-day time or Day-Part changes", () => {
    const morning = new Date(2026, 11, 17, 9, 0, 0).toISOString();
    const evening = new Date(2026, 11, 17, 18, 0, 0).toISOString();

    expect(
      computePostponementUpdate(
        { do_date: morning, postpone_count: 0, original_do_date: null },
        evening,
      ),
    ).toBeNull();

    expect(
      computePostponementUpdate(
        { do_date: "2026-12-17", postpone_count: 0, original_do_date: null },
        evening,
      ),
    ).toBeNull();
  });

  it("increments postpone_count and stamps original_do_date on first forward move", () => {
    expect(
      computePostponementUpdate(
        { do_date: "2026-12-17", postpone_count: 0, original_do_date: null },
        "2026-12-18",
      ),
    ).toEqual({
      postpone_count: 1,
      original_do_date: "2026-12-17",
    });
  });

  it("preserves existing original_do_date on subsequent forward moves", () => {
    const prevEvening = new Date(2026, 11, 18, 18, 0, 0).toISOString();
    expect(
      computePostponementUpdate(
        {
          do_date: prevEvening,
          postpone_count: 2,
          original_do_date: "2026-12-15",
        },
        "2026-12-21",
      ),
    ).toEqual({
      postpone_count: 3,
      original_do_date: "2026-12-15",
    });
  });

  it("handles undefined postpone_count and original_do_date on legacy task objects", () => {
    expect(
      computePostponementUpdate({ do_date: "2026-12-17" }, "2026-12-19"),
    ).toEqual({
      postpone_count: 1,
      original_do_date: "2026-12-17",
    });
  });

  it("triggers 3-Strike only on positive multiples of 3 (3, 6, 9, ...)", () => {
    expect(shouldTriggerThreeStrike(undefined)).toBe(false);
    expect(shouldTriggerThreeStrike(null)).toBe(false);
    expect(shouldTriggerThreeStrike(0)).toBe(false);
    expect(shouldTriggerThreeStrike(1)).toBe(false);
    expect(shouldTriggerThreeStrike(2)).toBe(false);
    expect(shouldTriggerThreeStrike(3)).toBe(true);
    expect(shouldTriggerThreeStrike(4)).toBe(false);
    expect(shouldTriggerThreeStrike(5)).toBe(false);
    expect(shouldTriggerThreeStrike(6)).toBe(true);
    expect(shouldTriggerThreeStrike(9)).toBe(true);
  });
});
