"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import type { Habit } from "@/lib/types/habit";
import { HABITS_PATH, HABIT_URL_PARAM } from "@/lib/habit-links";
import { useHabitActions } from "@/components/habits/HabitActionsProvider";

export function HabitDeepLink({
  habits,
  onOpenHabit,
  preserveUrl = false,
}: {
  habits: Habit[];
  onOpenHabit?: (habit: Habit) => void;
  preserveUrl?: boolean;
}) {
  const searchParams = useSearchParams();
  const { openHabitInsights } = useHabitActions();
  const habitId = searchParams.get(HABIT_URL_PARAM);

  useEffect(() => {
    if (!habitId) return;
    const habit = habits.find((h) => h.id === habitId);
    if (habit) {
      if (onOpenHabit) {
        onOpenHabit(habit);
      } else {
        openHabitInsights(habit);
      }
      if (!preserveUrl) {
        // replaceState avoids superseding useBackAnchor on cold loads.
        window.history.replaceState(window.history.state, "", HABITS_PATH);
      }
      return;
    }
    // Clear unknown habit param without opening anything.
    window.history.replaceState(window.history.state, "", HABITS_PATH);
  }, [habitId, habits, openHabitInsights, onOpenHabit, preserveUrl]);

  return null;
}
