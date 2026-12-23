"use client";

import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import type { Habit, HabitEntry, HabitWithEntries } from "@/lib/types/habit";

export type { HabitEntry, HabitWithEntries };

function groupEntriesByHabit(entries: HabitEntry[]): Map<string, HabitEntry[]> {
  const map = new Map<string, HabitEntry[]>();
  for (const entry of entries) {
    const list = map.get(entry.habit_id);
    if (list) list.push(entry);
    else map.set(entry.habit_id, [entry]);
  }
  return map;
}

interface UseHabitsOptions {
  includeArchived?: boolean;
}

export function useHabits(options: UseHabitsOptions = {}) {
  const { includeArchived = false } = options;
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["habits", { includeArchived, isGuestMode }],
    staleTime: 60000,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    queryFn: async (): Promise<HabitWithEntries[]> => {
      if (isGuestMode) {
        const habits = [...mockStore.getHabits()].sort(
          (a, b) => a.sort_order - b.sort_order,
        );
        const entries = mockStore.getHabitEntries();
        const filteredHabits = includeArchived
          ? habits
          : habits.filter((h) => !h.archived_at);
        const entriesByHabit = groupEntriesByHabit(entries);

        return filteredHabits.map((habit) => ({
          ...habit,
          entries: entriesByHabit.get(habit.id) || [],
        }));
      }

      const adapter = getDataAdapter();
      const habits = await adapter.habits.listHabits({ includeArchived });
      if (habits.length === 0) return [];

      const habitIds = habits.map((h) => h.id);
      const entries = await adapter.habits.listHabitEntries(habitIds);
      const entriesByHabit = groupEntriesByHabit(entries);

      return habits.map((habit) => ({
        ...(habit as Habit),
        entries: entriesByHabit.get(habit.id) || [],
      }));
    },
    placeholderData: (previousData) => previousData,
  });
}

// Uses list query so optimistic entry updates reflect without cache divergence.
export function useHabit(habitId: string | null) {
  const { data, isLoading } = useHabits();
  return {
    data: data?.find((h) => h.id === habitId) ?? null,
    isLoading,
  };
}

export function useArchivedHabits() {
  const query = useHabits({ includeArchived: true });
  return {
    ...query,
    data: query.data?.filter((h) => h.archived_at),
  };
}
