import { addDays, addWeeks, addMonths, addYears } from "date-fns";

export type RecurrenceFrequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  interval: number;
  days?: number[]; // For WEEKLY: 0=Sun, 1=Mon, etc.
  mode?: "strict" | "flexible";
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function normalizeDays(days?: number[]): number[] {
  if (!days || days.length === 0) return [];
  return Array.from(new Set(days.filter((d) => d >= 0 && d <= 6))).sort(
    (a, b) => a - b,
  );
}

export function calculateNextDueDate(
  completedDate: Date,
  rule: RecurrenceRule,
  originalDueDate?: Date | string | null,
): Date {
  const { freq, interval, days, mode = "flexible" } = rule;

  let baseDate = completedDate;
  if (mode === "strict" && originalDueDate) {
    baseDate =
      typeof originalDueDate === "string"
        ? new Date(originalDueDate)
        : originalDueDate;
  }

  switch (freq) {
    case "DAILY":
      return addDays(baseDate, interval);

    case "WEEKLY": {
      const sortedDays = normalizeDays(days);
      if (sortedDays.length > 0) {
        const currentDay = baseDate.getDay();
        const nextInWeek = sortedDays.find((d) => d > currentDay);
        if (nextInWeek !== undefined) {
          return addDays(baseDate, nextInWeek - currentDay);
        }
        return addDays(baseDate, interval * 7 - currentDay + sortedDays[0]);
      }
      return addWeeks(baseDate, interval);
    }

    case "MONTHLY":
      return addMonths(baseDate, interval);

    case "YEARLY":
      return addYears(baseDate, interval);

    default:
      throw new Error(`Unsupported recurrence frequency: ${freq}`);
  }
}

export function formatRecurrenceRule(rule: RecurrenceRule | null): string {
  if (!rule) return "Does not repeat";

  const { freq, interval, days } = rule;

  if (freq === "WEEKLY") {
    const sortedDays = normalizeDays(days);
    if (sortedDays.length > 0) {
      const isWeekdays =
        sortedDays.length === 5 && sortedDays.every((d, i) => d === i + 1);
      const dayList = sortedDays.map((d) => DAY_NAMES[d]).join(", ");
      if (interval === 1) {
        return isWeekdays ? "Weekdays" : `Every ${dayList}`;
      }
      return `Every ${interval} weeks on ${dayList}`;
    }
  }

  if (interval === 1) {
    switch (freq) {
      case "DAILY":
        return "Daily";
      case "WEEKLY":
        return "Weekly";
      case "MONTHLY":
        return "Monthly";
      case "YEARLY":
        return "Yearly";
    }
  }

  const unit = freq.toLowerCase().replace("ly", "");
  return `Every ${interval} ${unit}s`;
}
