import { format } from "date-fns";
import { getDataAdapter } from "@/lib/data";
import { mockStore } from "@/lib/mock/mock-store";
import {
  REMINDER_EVERY_DAY,
  ENTRY_VALUE_REST,
  type Habit,
  type HabitEntry,
  type HabitType,
} from "@/lib/types/habit";
import { expandRestSeasonDates } from "@/lib/utils/habit-rest-season";
import {
  frequencyWindowDays,
  periodForFrequencyDays,
} from "@/lib/utils/habit-frequency";

export interface CreateHabitInput {
  name: string;
  description?: string;
  color?: string;
  icon?: string;
  start_date?: string;
  archived_at?: string | null;
  habit_type?: HabitType;
  frequency_count?: number;
  frequency_days?: number;
  frequency_period?: "day" | "week" | "month";
  target_type?: "at_least" | "at_most";
  target_value?: number;
  unit?: string;
  question?: string | null;
  reminder_time?: string | null;
  reminder_days?: number;
  show_on_calendar?: boolean;
  allow_focus_timer?: boolean;
  default_duration_minutes?: number | null;
  source_uuid?: string;
  sort_order?: number;
}

export interface UpdateHabitInput {
  id: string;
  name?: string;
  description?: string;
  color?: string;
  icon?: string;
  habit_type?: HabitType;
  frequency_count?: number;
  frequency_days?: number;
  frequency_period?: "day" | "week" | "month";
  target_type?: "at_least" | "at_most";
  target_value?: number | null;
  unit?: string;
  question?: string | null;
  reminder_time?: string | null;
  reminder_days?: number;
  show_on_calendar?: boolean;
  allow_focus_timer?: boolean;
  default_duration_minutes?: number | null;
  archived_at?: string | null;
  expectedVersion?: number;
}

export interface MarkHabitCompleteInput {
  habitId: string;
  date: string;
  value?: number | null;
  notes?: string | null;
}

export interface ApplyRestSeasonInput {
  habitIds: string[];
  startDate: string;
  endDate: string;
  reason?: string;
  mode: "apply" | "clear";
}

// Writers keep both columns in step during the transition window (ADR 0019).
function frequencyColumns(
  input: Pick<CreateHabitInput, "frequency_days" | "frequency_period">,
): Pick<Habit, "frequency_days" | "frequency_period"> {
  const frequency_days = frequencyWindowDays(input);
  return {
    frequency_days,
    frequency_period: periodForFrequencyDays(frequency_days),
  };
}

export const habitMutations = {
  create: async (
    input: CreateHabitInput & { _clientId?: string },
  ): Promise<Habit> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    const habit_type = input.habit_type || "boolean";
    const isMeasurable = habit_type === "measurable";

    const habitData = {
      name: input.name,
      description: input.description || null,
      color: input.color || "#4B6CB7",
      icon: input.icon || null,
      archived_at: input.archived_at ?? null,
      start_date: input.start_date || format(new Date(), "yyyy-MM-dd"),
      habit_type,
      frequency_count: input.frequency_count ?? null,
      ...frequencyColumns(input),
      target_type: isMeasurable ? input.target_type || "at_least" : null,
      target_value: isMeasurable ? (input.target_value ?? null) : null,
      unit: isMeasurable ? input.unit || null : null,
      question: input.question || null,
      reminder_time: input.reminder_time ?? null,
      reminder_days: input.reminder_days ?? REMINDER_EVERY_DAY,
      show_on_calendar: input.show_on_calendar ?? false,
      allow_focus_timer: input.allow_focus_timer ?? false,
      default_duration_minutes: input.default_duration_minutes ?? null,
      source_uuid: input.source_uuid ?? null,
    };

    if (isGuest) {
      return mockStore.addHabit(habitData);
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    // Bulk callers (e.g. import) pass sort_order to skip this lookup.
    let nextSortOrder = input.sort_order;
    if (nextSortOrder === undefined) {
      nextSortOrder = (await adapter.habits.getMaxSortOrder(userId)) + 1;
    }

    return adapter.habits.createHabit({
      id: input._clientId || crypto.randomUUID(),
      user_id: userId,
      ...habitData,
      sort_order: nextSortOrder,
    });
  },

  update: async (input: UpdateHabitInput): Promise<Habit> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const {
      id,
      expectedVersion,
      name,
      description,
      color,
      icon,
      habit_type,
      frequency_count,
      frequency_days,
      frequency_period,
      target_type,
      target_value,
      unit,
      question,
      reminder_time,
      reminder_days,
      show_on_calendar,
      allow_focus_timer,
      default_duration_minutes,
      archived_at,
    } = input;

    const updates: Partial<Habit> = {};
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (color !== undefined) updates.color = color;
    if (icon !== undefined) updates.icon = icon;
    if (habit_type !== undefined) updates.habit_type = habit_type;
    if (frequency_count !== undefined)
      updates.frequency_count = frequency_count;
    if (frequency_days !== undefined || frequency_period !== undefined)
      Object.assign(updates, frequencyColumns(input));
    if (target_type !== undefined) updates.target_type = target_type;
    if (target_value !== undefined) updates.target_value = target_value;
    if (unit !== undefined) updates.unit = unit;
    if (question !== undefined) updates.question = question;
    if (reminder_time !== undefined) updates.reminder_time = reminder_time;
    if (reminder_days !== undefined) updates.reminder_days = reminder_days;
    if (show_on_calendar !== undefined)
      updates.show_on_calendar = show_on_calendar;
    if (allow_focus_timer !== undefined)
      updates.allow_focus_timer = allow_focus_timer;
    if (default_duration_minutes !== undefined)
      updates.default_duration_minutes = default_duration_minutes;
    if (archived_at !== undefined) updates.archived_at = archived_at;
    if (habit_type === "boolean") {
      updates.target_type = null;
      updates.target_value = null;
      updates.unit = null;
    }

    if (isGuest) {
      const result = mockStore.updateHabit(id, updates);
      if (!result) throw new Error("Habit not found");
      return result;
    }

    return expectedVersion !== undefined
      ? getDataAdapter().habits.updateHabit(id, updates, { expectedVersion })
      : getDataAdapter().habits.updateHabit(id, updates);
  },

  delete: async (habitId: string): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      const success = mockStore.deleteHabit(habitId);
      if (!success) throw new Error("Habit not found");
      return;
    }

    await getDataAdapter().habits.deleteHabit(habitId);
  },

  // Accepts pre-computed {id, sort_order} pairs from computeReorderPairs in
  // useReorderHabits.onMutate. Each habit receives the sort_order of the slot it
  // is moving into, so the flat list stays stable after the DB-sorted refetch.
  reorder: async (
    pairs: { id: string; sort_order: number }[],
  ): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      pairs.forEach(({ id, sort_order }) => {
        mockStore.updateHabit(id, { sort_order });
      });
      return;
    }

    // Single transactional RPC so the multi-row update commits atomically — a
    // partial failure can't leave the DB in a half-reordered state.
    await getDataAdapter().habits.reorderHabits(pairs);
  },

  markComplete: async (
    input: MarkHabitCompleteInput,
  ): Promise<HabitEntry | null> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    const { habitId, date, value = 1, notes } = input;

    if (isGuest) {
      if (value === null) {
        mockStore.clearHabitEntry(habitId, date);
        return null;
      }
      return mockStore.setHabitEntry(habitId, date, value, notes);
    }

    const adapter = getDataAdapter();
    if (value === null) {
      await adapter.habits.deleteHabitEntry(habitId, date);
      return null;
    }

    // Notes are sealed for the row id; the server rejects moving it on conflict.
    for (let attempt = 0; ; attempt++) {
      const existingId = await adapter.habits.findHabitEntryId(habitId, date);

      const payload: {
        id: string;
        habit_id: string;
        date: string;
        value: number;
        notes?: string | null;
      } = {
        id: existingId ?? crypto.randomUUID(),
        habit_id: habitId,
        date,
        value,
      };
      if (notes !== undefined) {
        payload.notes = notes;
      }

      try {
        return await adapter.habits.upsertHabitEntry(payload);
      } catch (err) {
        const hint =
          typeof err === "object" && err !== null
            ? (err as { hint?: string }).hint
            : undefined;
        if (hint === "habit_entry_id_changed" && attempt === 0) continue;
        throw err;
      }
    }
  },

  applyRestSeason: async (input: ApplyRestSeasonInput): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    const { habitIds, startDate, endDate, reason, mode } = input;
    const dates = expandRestSeasonDates(startDate, endDate);
    if (habitIds.length === 0 || dates.length === 0) return;

    if (isGuest) {
      if (mode === "clear") {
        for (const habitId of habitIds) {
          for (const date of dates) {
            const existing = mockStore
              .getHabitEntries(habitId)
              .find((e) => e.date === date);
            if (existing && existing.value === ENTRY_VALUE_REST) {
              mockStore.clearHabitEntry(habitId, date);
            }
          }
        }
      } else {
        const notes = reason || "Rest season";
        for (const habitId of habitIds) {
          for (const date of dates) {
            mockStore.setHabitEntry(habitId, date, ENTRY_VALUE_REST, notes);
          }
        }
      }
      return;
    }

    const adapter = getDataAdapter();

    if (mode === "clear") {
      await adapter.habits.deleteRestHabitEntries(
        habitIds,
        dates,
        ENTRY_VALUE_REST,
      );
      return;
    }

    // mode === "apply"
    // Fetch existing entries to reuse row IDs so the row-preserving trigger doesn't reject updates
    const existingEntries = await adapter.habits.findHabitEntryIds(
      habitIds,
      dates,
    );

    const existingMap = new Map<string, string>();
    for (const entry of existingEntries) {
      existingMap.set(`${entry.habit_id}:${entry.date}`, entry.id);
    }

    const notes = reason || "Rest season";
    const payloads = [];
    for (const habitId of habitIds) {
      for (const date of dates) {
        const existingId = existingMap.get(`${habitId}:${date}`);
        payloads.push({
          id: existingId ?? crypto.randomUUID(),
          habit_id: habitId,
          date,
          value: ENTRY_VALUE_REST,
          notes,
        });
      }
    }

    if (payloads.length > 0) {
      await adapter.habits.upsertHabitEntries(payloads);
    }
  },
};
