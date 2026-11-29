import { format } from "date-fns";
import { createClient } from "@/lib/supabase/client";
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
  archived_at?: string | null;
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
      source_uuid: input.source_uuid ?? null,
    };

    if (isGuest) {
      return mockStore.addHabit(habitData);
    }

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) throw new Error("Not authenticated");

    // Bulk callers (e.g. import) pass sort_order to skip this lookup.
    let nextSortOrder = input.sort_order;
    if (nextSortOrder === undefined) {
      const { data: lastHabit } = await supabase
        .from("habits")
        .select("sort_order")
        .eq("user_id", user.id)
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      nextSortOrder = (lastHabit?.sort_order ?? -1) + 1;
    }

    const { data, error } = await supabase
      .from("habits")
      .insert({
        id: input._clientId || crypto.randomUUID(),
        user_id: user.id,
        ...habitData,
        sort_order: nextSortOrder,
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return data as Habit;
  },

  update: async (input: UpdateHabitInput): Promise<Habit> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const {
      id,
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

    const supabase = createClient();
    const { data, error } = await supabase
      .from("habits")
      .update(updates)
      .eq("id", id)
      .select()
      .single();

    if (error) throw new Error(error.message);
    return data as Habit;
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

    const supabase = createClient();
    const { error } = await supabase.from("habits").delete().eq("id", habitId);
    if (error) throw new Error(error.message);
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

    const supabase = createClient();

    // Single transactional RPC so the multi-row update commits atomically — a
    // partial failure can't leave the DB in a half-reordered state.
    const { error } = await supabase.rpc("reorder_habits", { updates: pairs });
    if (error) throw new Error(error.message);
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

    const supabase = createClient();
    if (value === null) {
      const { error } = await supabase
        .from("habit_entries")
        .delete()
        .eq("habit_id", habitId)
        .eq("date", date);
      if (error) throw new Error(error.message);
      return null;
    }

    // Notes are sealed for the row id; the server rejects moving it on conflict.
    for (let attempt = 0; ; attempt++) {
      const { data: existing, error: lookupError } = await supabase
        .from("habit_entries")
        .select("id")
        .eq("habit_id", habitId)
        .eq("date", date)
        .maybeSingle();
      if (lookupError) throw new Error(lookupError.message);

      const payload: {
        id: string;
        habit_id: string;
        date: string;
        value: number;
        notes?: string | null;
      } = {
        id: existing?.id ?? crypto.randomUUID(),
        habit_id: habitId,
        date,
        value,
      };
      if (notes !== undefined) {
        payload.notes = notes;
      }

      const { data, error } = await supabase
        .from("habit_entries")
        .upsert(payload, { onConflict: "habit_id,date" })
        .select()
        .single();

      if (error?.hint === "habit_entry_id_changed" && attempt === 0) continue;
      if (error) throw new Error(error.message);
      return data as HabitEntry;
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

    const supabase = createClient();

    if (mode === "clear") {
      const { error } = await supabase
        .from("habit_entries")
        .delete()
        .in("habit_id", habitIds)
        .in("date", dates)
        .eq("value", ENTRY_VALUE_REST);
      if (error) throw new Error(error.message);
      return;
    }

    // mode === "apply"
    // Fetch existing entries to reuse row IDs so the row-preserving trigger doesn't reject updates
    const { data: existingEntries, error: fetchError } = await supabase
      .from("habit_entries")
      .select("id, habit_id, date")
      .in("habit_id", habitIds)
      .in("date", dates)
      .limit(habitIds.length * dates.length);
    if (fetchError) throw new Error(fetchError.message);

    const existingMap = new Map<string, string>();
    for (const entry of existingEntries ?? []) {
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
      const { error: upsertError } = await supabase
        .from("habit_entries")
        .upsert(payloads, { onConflict: "habit_id,date" });
      if (upsertError) throw new Error(upsertError.message);
    }
  },
};
