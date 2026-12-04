import { format } from "date-fns";
import { ENTRY_VALUE_REST, type HabitWithEntries } from "@/lib/types/habit";
import { currentScore, dayValue } from "@/lib/utils/habit-score";
import { getCurrentStreak } from "@/lib/utils/habit-streak";
import { getFrequencyProgress } from "@/lib/utils/habit-frequency-progress";

export interface HabitStreakSummary {
  habit: HabitWithEntries;
  streak: number;
}

export interface ActiveRestSeasonSummary {
  isActive: boolean;
  count: number;
  note: string | null;
}

export interface HabitsContextSummary {
  pendingHabits: HabitWithEntries[];
  doneTodayCount: number;
  averageScore: number;
  topStreaks: HabitStreakSummary[];
  activeRestSeason: ActiveRestSeasonSummary;
}

export function deriveHabitsContextSummary(
  habits: HabitWithEntries[],
  now: Date = new Date(),
): HabitsContextSummary {
  const activeHabits = habits.filter((h) => !h.archived_at);
  const todayKey = format(now, "yyyy-MM-dd");

  const pendingHabits: HabitWithEntries[] = [];
  let doneTodayCount = 0;
  let scoreSum = 0;
  const topStreaks: HabitStreakSummary[] = [];
  let restCount = 0;
  let restNote: string | null = null;

  for (const habit of activeHabits) {
    const todayEntry = habit.entries.find((e) => e.date === todayKey);

    if (todayEntry) {
      if (dayValue(todayEntry.value, habit) >= 1) {
        doneTodayCount++;
      }
      if (todayEntry.value === ENTRY_VALUE_REST) {
        restCount++;
        const trimmedNote = todayEntry.notes?.trim();
        if (!restNote && trimmedNote) {
          restNote = trimmedNote;
        }
      }
    } else {
      const progress = getFrequencyProgress(habit, habit.entries, now);
      if (progress.completed < progress.target) {
        pendingHabits.push(habit);
      }
    }

    scoreSum += currentScore(habit, habit.entries, { to: now });

    if (habit.habit_type !== "measurable") {
      const streak = getCurrentStreak(habit, habit.entries, now);
      if (streak > 0) {
        topStreaks.push({ habit, streak });
      }
    }
  }

  topStreaks.sort(
    (a, b) => b.streak - a.streak || a.habit.sort_order - b.habit.sort_order,
  );

  const averageScore =
    activeHabits.length > 0
      ? Math.round((scoreSum / activeHabits.length) * 100)
      : 0;

  return {
    pendingHabits,
    doneTodayCount,
    averageScore,
    topStreaks,
    activeRestSeason: {
      isActive: restCount > 0,
      count: restCount,
      note: restNote,
    },
  };
}
