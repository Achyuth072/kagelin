import {
  addDays,
  endOfMonth,
  format,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { monthlyNotePath, weeklyNotePath } from "./paths";

export type PeriodicNoteKind = "weekly" | "monthly";

export interface PeriodicNoteInfo {
  kind: PeriodicNoteKind;
  path: string;
  anchor: string;
  badge: string;
  title: string;
  startDate: string;
  endDate: string;
}

const WEEKLY_NOTE_RE = /^Journal\/Weekly\/(\d{4}-\d{2}-\d{2})\.md$/;
const MONTHLY_NOTE_RE = /^Journal\/Monthly\/(\d{4}-\d{2})\.md$/;

function toDate(value: Date | string): Date {
  return typeof value === "string" ? parseISO(value) : value;
}

function buildWeeklyInfo(start: Date): PeriodicNoteInfo {
  const end = addDays(start, 6);
  const startDate = format(start, "yyyy-MM-dd");
  const endDate = format(end, "yyyy-MM-dd");
  return {
    kind: "weekly",
    path: weeklyNotePath(startDate),
    anchor: startDate,
    badge: `WEEK-${startDate}`,
    title: `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`,
    startDate,
    endDate,
  };
}

function buildMonthlyInfo(start: Date): PeriodicNoteInfo {
  const anchor = format(start, "yyyy-MM");
  const startDate = format(start, "yyyy-MM-dd");
  const endDate = format(endOfMonth(start), "yyyy-MM-dd");
  return {
    kind: "monthly",
    path: monthlyNotePath(anchor),
    anchor,
    badge: `MONTH-${anchor}`,
    title: format(start, "MMMM yyyy"),
    startDate,
    endDate,
  };
}

export function weeklyPeriodicNote(
  date: Date | string = new Date(),
): PeriodicNoteInfo {
  const start = startOfWeek(toDate(date), { weekStartsOn: 0 });
  return buildWeeklyInfo(start);
}

export function monthlyPeriodicNote(
  date: Date | string = new Date(),
): PeriodicNoteInfo {
  const start = startOfMonth(toDate(date));
  return buildMonthlyInfo(start);
}

export function parsePeriodicNote(path: string): PeriodicNoteInfo | null {
  const weekMatch = WEEKLY_NOTE_RE.exec(path);
  if (weekMatch) {
    const start = parseISO(weekMatch[1]);
    if (!isValid(start) || format(start, "yyyy-MM-dd") !== weekMatch[1]) {
      return null;
    }
    return buildWeeklyInfo(start);
  }

  const monthMatch = MONTHLY_NOTE_RE.exec(path);
  if (monthMatch) {
    const start = parseISO(`${monthMatch[1]}-01`);
    if (!isValid(start) || format(start, "yyyy-MM") !== monthMatch[1]) {
      return null;
    }
    return buildMonthlyInfo(start);
  }

  return null;
}
