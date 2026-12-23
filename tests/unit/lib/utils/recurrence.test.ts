import { describe, expect, it } from "vitest";
import {
  calculateNextDueDate,
  formatRecurrenceRule,
} from "@/lib/utils/recurrence";

describe("calculateNextDueDate", () => {
  it("advances standard DAILY, WEEKLY, MONTHLY, YEARLY rules", () => {
    const base = new Date(2026, 0, 5, 9, 0, 0); // Mon Jan 5, 2026

    expect(
      calculateNextDueDate(base, { freq: "DAILY", interval: 2 }).getDate(),
    ).toBe(7);
    expect(
      calculateNextDueDate(base, { freq: "WEEKLY", interval: 1 }).getDate(),
    ).toBe(12);
    expect(
      calculateNextDueDate(base, { freq: "MONTHLY", interval: 1 }).getMonth(),
    ).toBe(1);
    expect(
      calculateNextDueDate(base, { freq: "YEARLY", interval: 1 }).getFullYear(),
    ).toBe(2027);
  });

  it("advances WEEKLY with rule.days to the next matching weekday in the same week", () => {
    const mon = new Date(2026, 0, 5, 9, 0, 0); // Mon (1)
    const next = calculateNextDueDate(
      mon,
      { freq: "WEEKLY", interval: 1, days: [1, 3, 5], mode: "strict" },
      mon,
    );
    // Should advance to Wed Jan 7, 2026
    expect(next.getFullYear()).toBe(2026);
    expect(next.getMonth()).toBe(0);
    expect(next.getDate()).toBe(7);
    expect(next.getDay()).toBe(3);
  });

  it("wraps to the first matching weekday in the next interval week after the last day", () => {
    const fri = new Date(2026, 0, 9, 9, 0, 0); // Fri (5)
    const nextWeekly = calculateNextDueDate(
      fri,
      { freq: "WEEKLY", interval: 1, days: [1, 3, 5], mode: "strict" },
      fri,
    );
    // Next Mon is Jan 12
    expect(nextWeekly.getDate()).toBe(12);
    expect(nextWeekly.getDay()).toBe(1);

    const nextBiweekly = calculateNextDueDate(
      fri,
      { freq: "WEEKLY", interval: 2, days: [1, 3, 5], mode: "strict" },
      fri,
    );
    // Week of Jan 4 + 2 weeks = week of Jan 18 -> Mon Jan 19
    expect(nextBiweekly.getDate()).toBe(19);
    expect(nextBiweekly.getDay()).toBe(1);
  });

  it("handles weekdays [1,2,3,4,5] wrapping from Friday to Monday", () => {
    const fri = new Date(2026, 0, 9, 9, 0, 0); // Fri
    const next = calculateNextDueDate(
      fri,
      { freq: "WEEKLY", interval: 1, days: [1, 2, 3, 4, 5], mode: "strict" },
      fri,
    );
    expect(next.getDate()).toBe(12);
    expect(next.getDay()).toBe(1);
  });
});

describe("formatRecurrenceRule", () => {
  it("formats basic and interval rules", () => {
    expect(formatRecurrenceRule(null)).toBe("Does not repeat");
    expect(formatRecurrenceRule({ freq: "DAILY", interval: 1 })).toBe("Daily");
    expect(formatRecurrenceRule({ freq: "WEEKLY", interval: 1 })).toBe(
      "Weekly",
    );
    expect(formatRecurrenceRule({ freq: "WEEKLY", interval: 2 })).toBe(
      "Every 2 weeks",
    );
    expect(formatRecurrenceRule({ freq: "MONTHLY", interval: 1 })).toBe(
      "Monthly",
    );
    expect(formatRecurrenceRule({ freq: "YEARLY", interval: 1 })).toBe(
      "Yearly",
    );
  });

  it("formats WEEKLY rules with days", () => {
    expect(
      formatRecurrenceRule({
        freq: "WEEKLY",
        interval: 1,
        days: [1, 2, 3, 4, 5],
        mode: "strict",
      }),
    ).toBe("Weekdays");

    expect(
      formatRecurrenceRule({
        freq: "WEEKLY",
        interval: 1,
        days: [3, 1],
        mode: "strict",
      }),
    ).toBe("Every Mon, Wed");

    expect(
      formatRecurrenceRule({
        freq: "WEEKLY",
        interval: 2,
        days: [1, 5],
        mode: "strict",
      }),
    ).toBe("Every 2 weeks on Mon, Fri");
  });
});
