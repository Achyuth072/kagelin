import { describe, expect, it } from "vitest";
import {
  monthlyPeriodicNote,
  parsePeriodicNote,
  weeklyPeriodicNote,
} from "@/lib/vault/periodic";

describe("periodic note helpers", () => {
  it("anchors weekly notes to Sunday–Saturday week boundaries", () => {
    // 2026-12-30 is a Wednesday; its Sunday–Saturday week is 2026-12-27..2027-01-02
    const wednesday = new Date(2026, 11, 30);
    const info = weeklyPeriodicNote(wednesday);

    expect(info).toEqual({
      kind: "weekly",
      path: "Journal/Weekly/2026-12-27.md",
      anchor: "2026-12-27",
      badge: "WEEK-2026-12-27",
      title: "Dec 27 – Jan 2, 2027",
      startDate: "2026-12-27",
      endDate: "2027-01-02",
    });

    // Passing Sunday itself stays on the same week
    expect(weeklyPeriodicNote("2026-12-27").path).toBe(
      "Journal/Weekly/2026-12-27.md",
    );
    // Passing Saturday stays on the same week
    expect(weeklyPeriodicNote("2027-01-02").path).toBe(
      "Journal/Weekly/2026-12-27.md",
    );
  });

  it("computes monthly note path, badge, and exact month span including leap years", () => {
    const dec = monthlyPeriodicNote(new Date(2026, 11, 15));
    expect(dec).toEqual({
      kind: "monthly",
      path: "Journal/Monthly/2026-12.md",
      anchor: "2026-12",
      badge: "MONTH-2026-12",
      title: "December 2026",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });

    const febLeap = monthlyPeriodicNote("2028-02-10");
    expect(febLeap.startDate).toBe("2028-02-01");
    expect(febLeap.endDate).toBe("2028-02-29");
    expect(febLeap.badge).toBe("MONTH-2028-02");
  });

  it("parses valid weekly and monthly paths and rejects non-periodic paths", () => {
    expect(parsePeriodicNote("Journal/Weekly/2026-12-27.md")).toEqual({
      kind: "weekly",
      path: "Journal/Weekly/2026-12-27.md",
      anchor: "2026-12-27",
      badge: "WEEK-2026-12-27",
      title: "Dec 27 – Jan 2, 2027",
      startDate: "2026-12-27",
      endDate: "2027-01-02",
    });

    expect(parsePeriodicNote("Journal/Monthly/2026-12.md")).toEqual({
      kind: "monthly",
      path: "Journal/Monthly/2026-12.md",
      anchor: "2026-12",
      badge: "MONTH-2026-12",
      title: "December 2026",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });

    expect(parsePeriodicNote("Journal/2026/2026-12-27.md")).toBeNull();
    expect(parsePeriodicNote("Notes/weekly.md")).toBeNull();
    expect(parsePeriodicNote("Journal/Monthly/2026-13.md")).toBeNull();
    expect(parsePeriodicNote("Journal/Weekly/2026-02-31.md")).toBeNull();
  });
});
