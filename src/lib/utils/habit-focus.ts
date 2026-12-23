import type { Habit } from "@/lib/types/habit";

const MINUTE_UNITS = new Set(["min", "mins", "minute", "minutes"]);
const HOUR_UNITS = new Set(["hr", "hrs", "hour", "hours"]);

export type TimeUnitKind = "minute" | "hour";

export function getTimeUnitKind(unit?: string | null): TimeUnitKind | null {
  if (!unit) return null;
  const normalized = unit.trim().toLowerCase();
  if (MINUTE_UNITS.has(normalized)) return "minute";
  if (HOUR_UNITS.has(normalized)) return "hour";
  return null;
}

export function isTimeUnit(unit?: string | null): boolean {
  return getTimeUnitKind(unit) !== null;
}

/**
 * Converts elapsed focus minutes into a Measurable Habit's time unit so
 * SessionClosureCard never adds raw minutes onto "hours" (or non-time units).
 */
export function convertMinutesToHabitUnit(
  durationMinutes: number,
  unit?: string | null,
): { amount: number; label: string } | null {
  const kind = getTimeUnitKind(unit);
  if (!kind) return null;
  if (kind === "minute") {
    return { amount: durationMinutes, label: `+${durationMinutes} min` };
  }
  const hours = Math.round((durationMinutes / 60) * 100) / 100;
  return { amount: hours, label: `+${hours} hr` };
}

/**
 * Default focus-timer opt-in heuristic for backfills, uhabits imports, and
 * legacy backups lacking `allow_focus_timer`.
 */
export function shouldDefaultAllowFocusTimer(
  habit: Pick<
    Habit,
    "habit_type" | "target_type" | "unit" | "show_on_calendar"
  >,
): boolean {
  if (habit.show_on_calendar) return true;
  return (
    habit.habit_type === "measurable" &&
    habit.target_type !== "at_most" &&
    isTimeUnit(habit.unit)
  );
}

/**
 * Normalizes `allow_focus_timer` for legacy backups and local guest storage
 * where the field may be undefined.
 */
export function resolveAllowFocusTimer(
  habit: Pick<
    Habit,
    | "allow_focus_timer"
    | "habit_type"
    | "target_type"
    | "unit"
    | "show_on_calendar"
  >,
): boolean {
  return habit.allow_focus_timer !== undefined
    ? Boolean(habit.allow_focus_timer)
    : shouldDefaultAllowFocusTimer(habit);
}
