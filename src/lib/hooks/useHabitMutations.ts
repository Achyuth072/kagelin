"use client";

import { format } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { handleMutationError } from "@/lib/utils/mutation-error";
import { findCachedEntityVersion } from "@/lib/query-mutation-cache";
import { applyReadableUpdate } from "@/lib/crypto/unreadable";
import {
  capturePreviousFields,
  type RollbackDescriptor,
} from "@/lib/sync/mutation-rollback";
import type { HabitEntry, HabitWithEntries } from "@/lib/types/habit";
import { REMINDER_EVERY_DAY, ENTRY_VALUE_REST } from "@/lib/types/habit";
import { getCurrentStreak } from "@/lib/utils/habit-streak";
import { expandRestSeasonDates } from "@/lib/utils/habit-rest-season";
import { trackTelemetry } from "@/lib/telemetry/client";
import { markFirstAction } from "@/lib/telemetry/store";
import { mockStore } from "@/lib/mock/mock-store";

import { habitMutations } from "@/lib/mutations/habit";
import type {
  CreateHabitInput,
  UpdateHabitInput,
  ApplyRestSeasonInput,
} from "@/lib/mutations/habit";
import { randomUuid } from "@/lib/utils/uuid";
export type { ApplyRestSeasonInput };

export function useCreateHabit() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["createHabit"],
    scope: { id: "habits" },
    mutationFn: habitMutations.create,
    onMutate: async (input: CreateHabitInput & { _clientId?: string }) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });

      const snapshot = queryClient.getQueriesData<HabitWithEntries[]>({
        queryKey: ["habits"],
      });

      const allHabits = snapshot.flatMap(([, data]) => data ?? []);
      const maxOrder = allHabits.reduce(
        (max, h) => Math.max(max, h.sort_order ?? 0),
        -1,
      );

      const tempId = input._clientId || randomUuid();
      input._clientId = tempId;
      const today = format(new Date(), "yyyy-MM-dd");
      input.start_date = input.start_date ?? today;
      const now = new Date().toISOString();

      const optimisticHabit: HabitWithEntries = {
        id: tempId,
        user_id: isGuestMode ? "guest" : "",
        name: input.name,
        description: input.description ?? null,
        color: input.color ?? "#4B6CB7",
        icon: input.icon ?? null,
        start_date: input.start_date ?? today,
        archived_at: input.archived_at ?? null,
        sort_order: maxOrder + 1,
        habit_type: input.habit_type ?? "boolean",
        frequency_count: input.frequency_count ?? null,
        frequency_days: input.frequency_days ?? null,
        frequency_period: input.frequency_period ?? null,
        target_type: input.target_type ?? null,
        target_value: input.target_value ?? null,
        unit: input.unit ?? null,
        question: input.question ?? null,
        reminder_time: input.reminder_time ?? null,
        reminder_days: input.reminder_days ?? REMINDER_EVERY_DAY,
        show_on_calendar: input.show_on_calendar ?? false,
        allow_focus_timer: input.allow_focus_timer ?? false,
        default_duration_minutes: input.default_duration_minutes ?? null,
        source_uuid: input.source_uuid ?? null,
        version: 1,
        created_at: now,
        updated_at: now,
        entries: [],
      };

      snapshot.forEach(([key, data]) => {
        const params = key[1] as { includeArchived: boolean } | undefined;
        const includeArchived = params?.includeArchived ?? true;
        if (!includeArchived && optimisticHabit.archived_at) return;
        queryClient.setQueryData<HabitWithEntries[]>(key, [
          ...(data ?? []),
          optimisticHabit,
        ]);
      });

      return {
        rollback: {
          kind: "createHabit",
          clientId: tempId,
        } satisfies RollbackDescriptor,
        tempId,
      };
    },
    onSuccess: (createdHabit, _input, context) => {
      markFirstAction();
      if (createdHabit) {
        queryClient.setQueriesData<HabitWithEntries[]>(
          { queryKey: ["habits"] },
          (old) =>
            old?.map((h) =>
              h.id === (context?.tempId ?? createdHabit.id)
                ? { ...createdHabit, entries: h.entries }
                : h,
            ),
        );
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
    },
  });
}

export function useUpdateHabit() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["updateHabit"],
    scope: { id: "habits" },
    mutationFn: habitMutations.update,
    onMutate: async (input: UpdateHabitInput) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });

      const snapshot = queryClient.getQueriesData<HabitWithEntries[]>({
        queryKey: ["habits"],
      });

      if (input.expectedVersion === undefined) {
        const cachedVersion = findCachedEntityVersion(snapshot, input.id);
        if (cachedVersion !== undefined) {
          input.expectedVersion = cachedVersion;
        }
      }

      const { id, expectedVersion: _expectedVersion, ...updates } = input;
      const existing = snapshot
        .flatMap(([, data]) => data ?? [])
        .find((h) => h.id === id);
      const previousFields = capturePreviousFields(existing, updates);

      snapshot.forEach(([key]) => {
        queryClient.setQueryData<HabitWithEntries[]>(key, (old) =>
          old?.map((h) => (h.id === id ? applyReadableUpdate(h, updates) : h)),
        );
      });

      return {
        rollback: {
          kind: "patchHabit",
          id,
          previousFields,
        } satisfies RollbackDescriptor,
      };
    },
    onSuccess: (updatedHabit) => {
      if (!updatedHabit) return;
      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"] },
        (old) =>
          old?.map((h) =>
            h.id === updatedHabit.id
              ? { ...updatedHabit, entries: h.entries }
              : h,
          ),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
    },
  });
}

type HabitsSnapshot = [readonly unknown[], HabitWithEntries[] | undefined][];

// Habits are cached per {includeArchived, isGuestMode}; prefix-matching keeps
// every variant in step and rolls all of them back from one snapshot.
function rollBack(
  queryClient: ReturnType<typeof useQueryClient>,
  snapshot?: HabitsSnapshot,
) {
  snapshot?.forEach(([key, data]) => queryClient.setQueryData(key, data));
}

function useSetHabitArchived(archive: boolean) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: [archive ? "archiveHabit" : "unarchiveHabit"],
    scope: { id: "habits" },
    mutationFn: (habitId: string) =>
      habitMutations.update({
        id: habitId,
        archived_at: archive ? new Date().toISOString() : null,
      }),
    onMutate: async (habitId) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });
      const snapshot = queryClient.getQueriesData<HabitWithEntries[]>({
        queryKey: ["habits"],
      });
      const target = snapshot
        .flatMap(([, data]) => data ?? [])
        .find((h) => h.id === habitId);
      const archivedAt = archive ? new Date().toISOString() : null;
      const isAllSlice = (key: readonly unknown[]) =>
        (key[1] as { includeArchived: boolean }).includeArchived;

      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"], predicate: (q) => isAllSlice(q.queryKey) },
        (old) =>
          old?.map((h) =>
            h.id === habitId ? { ...h, archived_at: archivedAt } : h,
          ),
      );
      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"], predicate: (q) => !isAllSlice(q.queryKey) },
        (old) => {
          if (!old) return old;
          if (archive) return old.filter((h) => h.id !== habitId);
          if (!target || old.some((h) => h.id === habitId)) return old;
          return [...old, { ...target, archived_at: null }].sort(
            (a, b) => a.sort_order - b.sort_order,
          );
        },
      );
      return { snapshot };
    },
    onError: (err, _vars, context) => {
      rollBack(queryClient, context?.snapshot);
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
    },
  });
}

export function useArchiveHabit() {
  return useSetHabitArchived(true);
}

export function useUnarchiveHabit() {
  return useSetHabitArchived(false);
}

export function useDeleteHabit() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["deleteHabit"],
    scope: { id: "habits" },
    mutationFn: habitMutations.delete,
    onMutate: async (habitId) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });
      const snapshot = queryClient.getQueriesData<HabitWithEntries[]>({
        queryKey: ["habits"],
      });
      const existing = snapshot
        .flatMap(([, data]) => data ?? [])
        .find((habit) => habit.id === habitId);
      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"] },
        (old) => old?.filter((habit) => habit.id !== habitId),
      );
      return existing
        ? {
            rollback: {
              kind: "deleteHabit",
              habit: existing,
            } satisfies RollbackDescriptor,
          }
        : {};
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
    },
  });
}

export function useReorderHabits() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["reorderHabits"],
    scope: { id: "habits" },
    mutationFn: habitMutations.reorder,
    onMutate: async (pairs: { id: string; sort_order: number }[]) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });

      const queryKey = ["habits", { includeArchived: false, isGuestMode }];
      const previousHabits =
        queryClient.getQueryData<HabitWithEntries[]>(queryKey);

      queryClient.setQueryData<HabitWithEntries[]>(queryKey, (old) => {
        if (!old) return old;
        const sortOrderById = new Map(pairs.map((p) => [p.id, p.sort_order]));
        return old
          .map((habit) =>
            sortOrderById.has(habit.id)
              ? { ...habit, sort_order: sortOrderById.get(habit.id)! }
              : habit,
          )
          .sort((a, b) => a.sort_order - b.sort_order);
      });

      return { previousHabits, queryKey };
    },
    onError: (err, _vars, context) => {
      if (context?.previousHabits) {
        queryClient.setQueryData(context.queryKey, context.previousHabits);
      }
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
    },
  });
}

export function useMarkHabitComplete() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["markHabitComplete"],
    scope: { id: "habits" },
    mutationFn: habitMutations.markComplete,
    onMutate: async ({ habitId, date, value = 1 }) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });

      const previousHabits = queryClient.getQueryData<HabitWithEntries[]>([
        "habits",
        { includeArchived: false, isGuestMode },
      ]);
      const existingHabit = previousHabits?.find((h) => h.id === habitId);
      const previousEntry =
        existingHabit?.entries.find((e) => e.date === date) ?? null;

      queryClient.setQueryData<HabitWithEntries[]>(
        ["habits", { includeArchived: false, isGuestMode }],
        (old) =>
          old?.map((habit) => {
            if (habit.id !== habitId) return habit;

            if (value === null) {
              return {
                ...habit,
                entries: habit.entries.filter((e) => e.date !== date),
              };
            }

            const existingEntryIndex = habit.entries.findIndex(
              (e) => e.date === date,
            );

            if (existingEntryIndex >= 0) {
              const updatedEntries = [...habit.entries];
              updatedEntries[existingEntryIndex] = {
                ...updatedEntries[existingEntryIndex],
                value,
              };
              return { ...habit, entries: updatedEntries };
            } else {
              const newEntry: HabitEntry = {
                id: randomUuid(),
                habit_id: habitId,
                date,
                value,
                created_at: new Date().toISOString(),
              };
              return {
                ...habit,
                entries: [...habit.entries, newEntry],
              };
            }
          }),
      );

      return {
        rollback: {
          kind: "markHabitComplete",
          habitId,
          date,
          previousEntry,
        } satisfies RollbackDescriptor,
      };
    },
    onSuccess: (_data, variables) => {
      markFirstAction();

      // Guests get a year of pre-seeded demo habits; interacting with them
      // shouldn't inflate the "Habit Consistency" telemetry KPI.
      if (isGuestMode && mockStore.isSeedId(variables.habitId)) return;

      if (variables.value !== null && (variables.value ?? 1) >= 1) {
        const habits = queryClient.getQueryData<HabitWithEntries[]>([
          "habits",
          { includeArchived: false, isGuestMode },
        ]);
        const habit = habits?.find((h) => h.id === variables.habitId);
        let streakMilestone: "7" | "30" | "100" | undefined;
        if (habit) {
          const streak = getCurrentStreak(habit, habit.entries);
          if (streak === 7) streakMilestone = "7";
          else if (streak === 30) streakMilestone = "30";
          else if (streak === 100) streakMilestone = "100";
        }
        trackTelemetry(
          "habit_logged",
          streakMilestone ? { streak_milestone: streakMilestone } : {},
        );
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
      queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
    },
  });
}

export function useApplyRestSeason() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["applyRestSeason"],
    scope: { id: "habits" },
    mutationFn: habitMutations.applyRestSeason,
    onMutate: async ({ habitIds, startDate, endDate, reason, mode }) => {
      await queryClient.cancelQueries({ queryKey: ["habits"] });

      const dates = expandRestSeasonDates(startDate, endDate);
      const habitIdSet = new Set(habitIds);
      const dateSet = new Set(dates);

      const snapshot = queryClient.getQueriesData<HabitWithEntries[]>({
        queryKey: ["habits"],
      });

      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"] },
        (old) => {
          if (!old) return old;
          return old.map((habit) => {
            if (!habitIdSet.has(habit.id)) return habit;

            if (mode === "clear") {
              return {
                ...habit,
                entries: habit.entries.filter(
                  (e) => !(dateSet.has(e.date) && e.value === ENTRY_VALUE_REST),
                ),
              };
            }

            const updatedEntries = [...habit.entries];
            const notes = reason || "Rest season";
            for (const date of dates) {
              const existingIdx = updatedEntries.findIndex(
                (e) => e.date === date,
              );
              if (existingIdx >= 0) {
                updatedEntries[existingIdx] = {
                  ...updatedEntries[existingIdx],
                  value: ENTRY_VALUE_REST,
                  notes,
                };
              } else {
                updatedEntries.push({
                  id: randomUuid(),
                  habit_id: habit.id,
                  date,
                  value: ENTRY_VALUE_REST,
                  notes,
                  created_at: new Date().toISOString(),
                });
              }
            }
            return { ...habit, entries: updatedEntries };
          });
        },
      );

      return { snapshot };
    },
    onError: (err, _vars, context) => {
      if (context?.snapshot) {
        context.snapshot.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data);
        });
      }
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["habits"] });
      queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
    },
  });
}
