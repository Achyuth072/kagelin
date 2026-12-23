import { describe, it, expect } from "vitest";
import { format, subDays } from "date-fns";
import { selectHabitsToday } from "@/lib/utils/habits-today";
import {
  ENTRY_VALUE_DONE,
  ENTRY_VALUE_SKIPPED,
  type HabitWithEntries,
} from "@/lib/types/habit";

function makeHabit(
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  return {
    id: "h-1",
    user_id: "u-1",
    name: "Meditate",
    description: null,
    color: "#4B6CB7",
    icon: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived_at: null,
    start_date: "2026-01-01",
    sort_order: 0,
    habit_type: "boolean",
    frequency_count: 1,
    frequency_days: 1,
    frequency_period: "day",
    target_type: null,
    target_value: null,
    unit: null,
    question: null,
    reminder_time: null,
    reminder_days: 127,
    entries: [],
    ...overrides,
  };
}

describe("selectHabitsToday", () => {
  const refDate = new Date(2026, 11, 17, 10, 0, 0); // 2026-12-17
  const todayKey = format(refDate, "yyyy-MM-dd");
  const yesterdayKey = format(subDays(refDate, 1), "yyyy-MM-dd");

  it("excludes archived habits", () => {
    const archived = makeHabit({
      id: "h-arch",
      name: "Archived",
      archived_at: "2026-12-01T00:00:00Z",
    });
    const active = makeHabit({ id: "h-act", name: "Active" });

    const result = selectHabitsToday([archived, active], refDate);

    expect(result.items.map((i) => i.habit.id)).toEqual(["h-act"]);
    expect(result.doneCount).toBe(0);
    expect(result.totalCount).toBe(1);
  });

  it("includes daily boolean habits whether pending or completed today", () => {
    const pending = makeHabit({ id: "h-pending", name: "Read" });
    const doneToday = makeHabit({
      id: "h-done",
      name: "Walk",
      entries: [
        {
          id: "e-1",
          habit_id: "h-done",
          date: todayKey,
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-17T08:00:00Z",
        },
      ],
    });

    const result = selectHabitsToday([pending, doneToday], refDate);

    expect(result.items).toHaveLength(2);
    expect(result.items[0].completedToday).toBe(false);
    expect(result.items[1].completedToday).toBe(true);
    expect(result.doneCount).toBe(1);
    expect(result.totalCount).toBe(2);
  });

  it("excludes multi-day habits already satisfied earlier in their frequency window (e.g. 1-in-50 done yesterday)", () => {
    const oneInFiftyDoneYesterday = makeHabit({
      id: "h-50-yesterday",
      name: "Descale coffee machine",
      frequency_count: 1,
      frequency_days: 50,
      frequency_period: null,
      entries: [
        {
          id: "e-yest",
          habit_id: "h-50-yesterday",
          date: yesterdayKey,
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-16T08:00:00Z",
        },
      ],
    });

    const oneInFiftyDue = makeHabit({
      id: "h-50-due",
      name: "Replace air filter",
      frequency_count: 1,
      frequency_days: 50,
      frequency_period: null,
      entries: [
        {
          id: "e-old",
          habit_id: "h-50-due",
          date: format(subDays(refDate, 50), "yyyy-MM-dd"),
          value: ENTRY_VALUE_DONE,
          created_at: "2026-10-28T08:00:00Z",
        },
      ],
    });

    const result = selectHabitsToday(
      [oneInFiftyDoneYesterday, oneInFiftyDue],
      refDate,
    );

    expect(result.items.map((i) => i.habit.id)).toEqual(["h-50-due"]);
    expect(result.doneCount).toBe(0);
    expect(result.totalCount).toBe(1);
  });

  it("keeps multi-day habits visible when completed today until midnight", () => {
    const oneInFiftyDoneToday = makeHabit({
      id: "h-50-today",
      name: "Descale coffee machine",
      frequency_count: 1,
      frequency_days: 50,
      frequency_period: null,
      entries: [
        {
          id: "e-today",
          habit_id: "h-50-today",
          date: todayKey,
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-17T08:00:00Z",
        },
      ],
    });

    const result = selectHabitsToday([oneInFiftyDoneToday], refDate);

    expect(result.items).toHaveLength(1);
    expect(result.items[0].completedToday).toBe(true);
    expect(result.items[0].windowSatisfied).toBe(true);
    expect(result.doneCount).toBe(1);
    expect(result.totalCount).toBe(1);
  });

  it("handles 3-in-7d habits: includes if < 3, excludes if 3 earlier, includes if 3rd was today", () => {
    const twoOfThree = makeHabit({
      id: "h-3-7-pending",
      frequency_count: 3,
      frequency_days: 7,
      frequency_period: "week",
      entries: [
        {
          id: "e-1",
          habit_id: "h-3-7-pending",
          date: format(subDays(refDate, 1), "yyyy-MM-dd"),
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-16T08:00:00Z",
        },
        {
          id: "e-2",
          habit_id: "h-3-7-pending",
          date: format(subDays(refDate, 3), "yyyy-MM-dd"),
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-14T08:00:00Z",
        },
      ],
    });

    const threeEarlier = makeHabit({
      id: "h-3-7-satisfied",
      frequency_count: 3,
      frequency_days: 7,
      frequency_period: "week",
      entries: [
        {
          id: "e-a",
          habit_id: "h-3-7-satisfied",
          date: format(subDays(refDate, 1), "yyyy-MM-dd"),
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-16T08:00:00Z",
        },
        {
          id: "e-b",
          habit_id: "h-3-7-satisfied",
          date: format(subDays(refDate, 2), "yyyy-MM-dd"),
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-15T08:00:00Z",
        },
        {
          id: "e-c",
          habit_id: "h-3-7-satisfied",
          date: format(subDays(refDate, 4), "yyyy-MM-dd"),
          value: ENTRY_VALUE_DONE,
          created_at: "2026-12-13T08:00:00Z",
        },
      ],
    });

    const result = selectHabitsToday([twoOfThree, threeEarlier], refDate);
    expect(result.items.map((i) => i.habit.id)).toEqual(["h-3-7-pending"]);
  });

  it("handles measurable habits: partial progress is pending, meeting target is done", () => {
    const partial = makeHabit({
      id: "h-water",
      name: "Water",
      habit_type: "measurable",
      target_type: "at_least",
      target_value: 8,
      unit: "glasses",
      entries: [
        {
          id: "e-w",
          habit_id: "h-water",
          date: todayKey,
          value: 3,
          created_at: "2026-12-17T08:00:00Z",
        },
      ],
    });

    const met = makeHabit({
      id: "h-steps",
      name: "Steps",
      habit_type: "measurable",
      target_type: "at_least",
      target_value: 10000,
      unit: "steps",
      entries: [
        {
          id: "e-s",
          habit_id: "h-steps",
          date: todayKey,
          value: 10500,
          created_at: "2026-12-17T08:00:00Z",
        },
      ],
    });

    const result = selectHabitsToday([partial, met], refDate);
    expect(result.items[0].completedToday).toBe(false);
    expect(result.items[1].completedToday).toBe(true);
    expect(result.doneCount).toBe(1);
    expect(result.totalCount).toBe(2);
  });

  it("does not count skipped entries as completed today", () => {
    const skipped = makeHabit({
      id: "h-skip",
      entries: [
        {
          id: "e-sk",
          habit_id: "h-skip",
          date: todayKey,
          value: ENTRY_VALUE_SKIPPED,
          created_at: "2026-12-17T08:00:00Z",
        },
      ],
    });

    const result = selectHabitsToday([skipped], refDate);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].completedToday).toBe(false);
    expect(result.doneCount).toBe(0);
  });
});
