import type { DayPart, Task } from "@/lib/types/task";

export const DAY_PARTS: readonly DayPart[] = [
  "morning",
  "afternoon",
  "evening",
] as const;

export const DAY_PART_LABELS: Record<DayPart, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
};

/**
 * Resolves the effective Day Part for a task, falling back to `"evening"`
 * when a legacy row only has `is_evening: true`.
 */
export function resolveTaskDayPart(
  task: Pick<Task, "day_part" | "is_evening">,
): DayPart | null {
  if (task.day_part) return task.day_part;
  return task.is_evening ? "evening" : null;
}

/**
 * Keeps `day_part` and `is_evening` synchronized on write per ADR 0033.
 * Writing `day_part` always updates `is_evening = day_part === "evening"`.
 * Legacy callers writing only `is_evening` map `true` → `"evening"` and
 * `false` → `null` (unless `existingDayPart` is `"morning"` or `"afternoon"`).
 */
export function syncDayPartWrite<
  T extends { day_part?: DayPart | null; is_evening?: boolean },
>(patch: T, existingDayPart?: DayPart | null): T {
  if ("day_part" in patch && patch.day_part !== undefined) {
    return {
      ...patch,
      day_part: patch.day_part,
      is_evening: patch.day_part === "evening",
    };
  }
  if ("is_evening" in patch && patch.is_evening !== undefined) {
    if (patch.is_evening) {
      return {
        ...patch,
        day_part: "evening",
        is_evening: true,
      };
    }
    const nextDayPart =
      existingDayPart === "morning" || existingDayPart === "afternoon"
        ? existingDayPart
        : null;
    return {
      ...patch,
      day_part: nextDayPart,
      is_evening: false,
    };
  }
  return patch;
}
