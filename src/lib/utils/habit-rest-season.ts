import { addDays, eachDayOfInterval, format, parseISO } from "date-fns";

export const REST_SEASON_PRESETS = [
  "Recovery",
  "Travel",
  "Exam week",
  "Family",
] as const;

export type RestSeasonPreset = (typeof REST_SEASON_PRESETS)[number];

export const MAX_REST_SEASON_DAYS = 90;

/**
 * Expands inclusive date range [startDate, endDate] as YYYY-MM-DD strings.
 * Safely capped at MAX_REST_SEASON_DAYS (90 days max).
 */
export function expandRestSeasonDates(
  startDate: string,
  endDate: string,
): string[] {
  if (!startDate || !endDate) return [];
  const start = parseISO(startDate);
  const end = parseISO(endDate);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];
  if (start > end) return [];

  const maxEnd = addDays(start, MAX_REST_SEASON_DAYS - 1);
  const effectiveEnd = end > maxEnd ? maxEnd : end;

  const days = eachDayOfInterval({ start, end: effectiveEnd });
  return days.map((d) => format(d, "yyyy-MM-dd"));
}
