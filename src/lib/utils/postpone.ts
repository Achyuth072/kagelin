import { format, parseISO } from "date-fns";
import type { Task } from "@/lib/types/task";

export interface PostponementPatch {
  postpone_count: number;
  original_do_date: string;
}

/**
 * Normalizes a date-only string ("yyyy-MM-dd"), ISO timestamp, or Date to a
 * local "yyyy-MM-dd" calendar-day key. Using date-fns parseISO keeps date-only
 * strings at local midnight so negative-UTC timezones never shift a day back.
 */
export function toLocalCalendarDayKey(
  value: string | Date | null | undefined,
): string | null {
  if (value === null || value === undefined || value === "") return null;

  const parsed = value instanceof Date ? value : parseISO(value);
  if (Number.isNaN(parsed.getTime())) return null;

  return format(parsed, "yyyy-MM-dd");
}

/**
 * Returns updated postponement metadata when an existing `do_date` moves
 * forward to a strictly later local calendar day, or `null` otherwise.
 */
export function computePostponementUpdate(
  current: Pick<Task, "do_date" | "postpone_count" | "original_do_date">,
  nextDoDate: string | Date | null | undefined,
): PostponementPatch | null {
  const priorDay = toLocalCalendarDayKey(current.do_date);
  const nextDay = toLocalCalendarDayKey(nextDoDate);

  if (!priorDay || !nextDay || nextDay <= priorDay) {
    return null;
  }

  return {
    postpone_count: (current.postpone_count ?? 0) + 1,
    original_do_date: current.original_do_date ?? priorDay,
  };
}

/**
 * Resolves postponement metadata for a task update patch when `do_date` is
 * modified without explicit `postpone_count` / `original_do_date` overrides
 * (so undo restores pass through untouched).
 */
export function resolvePostponementPatch(
  existing:
    Pick<Task, "do_date" | "postpone_count" | "original_do_date"> | undefined,
  patch: {
    do_date?: string | null;
    postpone_count?: number;
    original_do_date?: string | null;
  },
): PostponementPatch | null {
  if (
    !existing ||
    !("do_date" in patch) ||
    patch.postpone_count !== undefined ||
    patch.original_do_date !== undefined
  ) {
    return null;
  }
  return computePostponementUpdate(existing, patch.do_date);
}

/**
 * Returns true when a postponement count lands on a 3-Strike cadence (3, 6, 9, ...).
 */
export function shouldTriggerThreeStrike(
  postponeCount: number | null | undefined,
): boolean {
  return (
    typeof postponeCount === "number" &&
    postponeCount >= 3 &&
    postponeCount % 3 === 0
  );
}
