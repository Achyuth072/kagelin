import { format } from "date-fns";
import type { HabitEntry, HabitWithEntries } from "@/lib/types/habit";
import { dayValue } from "@/lib/utils/habit-score";
import {
  getFrequencyProgress,
  type FrequencyProgress,
} from "@/lib/utils/habit-frequency-progress";

export interface HabitsTodayItem {
  habit: HabitWithEntries;
  completedToday: boolean;
  todayEntry: HabitEntry | null;
  progress: FrequencyProgress;
  windowSatisfied: boolean;
}

export interface HabitsTodaySummary {
  items: HabitsTodayItem[];
  doneCount: number;
  totalCount: number;
}

/**
 * Selects non-archived Habits whose Frequency window is not yet satisfied,
 * plus any Habit completed today (kept visible in place until midnight).
 */
export function selectHabitsToday(
  habits: HabitWithEntries[],
  referenceDate: Date = new Date(),
): HabitsTodaySummary {
  const todayKey = format(referenceDate, "yyyy-MM-dd");
  const items: HabitsTodayItem[] = [];
  let doneCount = 0;

  for (const habit of habits) {
    if (habit.archived_at) continue;

    const todayEntry =
      habit.entries.find((entry) => entry.date === todayKey) ?? null;
    const completedToday =
      todayEntry !== null && dayValue(todayEntry.value, habit) >= 1;
    const progress = getFrequencyProgress(habit, habit.entries, referenceDate);
    const windowSatisfied = progress.completed >= progress.target;

    if (!completedToday && windowSatisfied) continue;

    if (completedToday) doneCount += 1;

    items.push({
      habit,
      completedToday,
      todayEntry,
      progress,
      windowSatisfied,
    });
  }

  return {
    items,
    doneCount,
    totalCount: items.length,
  };
}
