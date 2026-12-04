import { describe, expect, it } from "vitest";
import {
  ENTRY_VALUE_DONE,
  ENTRY_VALUE_NOT_DONE,
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type HabitWithEntries,
} from "@/lib/types/habit";
import { deriveHabitsContextSummary } from "@/lib/utils/habitContext";
import { entry, makeHabit } from "../support/habitFixtures";

const NOW = new Date(2026, 3, 15, 10, 0, 0); // 2026-04-15

function makeHabitWithEntries(
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  const { entries = [], ...rest } = overrides;
  return {
    ...makeHabit(rest),
    entries,
  };
}

describe("deriveHabitsContextSummary", () => {
  it("returns zeroes and empty lists when there are no habits", () => {
    const summary = deriveHabitsContextSummary([], NOW);
    expect(summary).toEqual({
      pendingHabits: [],
      doneTodayCount: 0,
      averageScore: 0,
      topStreaks: [],
      activeRestSeason: { isActive: false, count: 0, note: null },
    });
  });

  it("excludes archived habits from all metrics", () => {
    const archived = makeHabitWithEntries({
      id: "h-archived",
      name: "Old Habit",
      archived_at: "2026-04-01T00:00:00.000Z",
      entries: [entry("2026-04-15", ENTRY_VALUE_DONE)],
    });

    const summary = deriveHabitsContextSummary([archived], NOW);
    expect(summary.pendingHabits).toHaveLength(0);
    expect(summary.doneTodayCount).toBe(0);
    expect(summary.averageScore).toBe(0);
    expect(summary.topStreaks).toHaveLength(0);
    expect(summary.activeRestSeason.isActive).toBe(false);
  });

  it("treats habits with any entry state today (Done, Not done, Skipped, Rest) as not pending", () => {
    const pending = makeHabitWithEntries({
      id: "h-pending",
      name: "Read",
      entries: [],
    });
    const done = makeHabitWithEntries({
      id: "h-done",
      name: "Run",
      entries: [entry("2026-04-15", ENTRY_VALUE_DONE)],
    });
    const notDone = makeHabitWithEntries({
      id: "h-not-done",
      name: "Meditate",
      entries: [entry("2026-04-15", ENTRY_VALUE_NOT_DONE)],
    });
    const skipped = makeHabitWithEntries({
      id: "h-skipped",
      name: "Stretch",
      entries: [entry("2026-04-15", ENTRY_VALUE_SKIPPED)],
    });
    const rest = makeHabitWithEntries({
      id: "h-rest",
      name: "Lift",
      entries: [
        {
          ...entry("2026-04-15", ENTRY_VALUE_REST),
          notes: "Recovery",
        },
      ],
    });

    const summary = deriveHabitsContextSummary(
      [pending, done, notDone, skipped, rest],
      NOW,
    );

    expect(summary.pendingHabits.map((h) => h.id)).toEqual(["h-pending"]);
    expect(summary.doneTodayCount).toBe(1);
    expect(summary.activeRestSeason).toEqual({
      isActive: true,
      count: 1,
      note: "Recovery",
    });
  });

  it("excludes habits whose frequency window is already satisfied from pendingHabits", () => {
    const satisfiedWeekly = makeHabitWithEntries({
      id: "h-weekly-done",
      name: "Gym 3x/week",
      frequency_count: 3,
      frequency_period: "week",
      entries: [
        entry("2026-04-10", ENTRY_VALUE_DONE),
        entry("2026-04-12", ENTRY_VALUE_DONE),
        entry("2026-04-14", ENTRY_VALUE_DONE),
      ],
    });
    const unsatisfiedWeekly = makeHabitWithEntries({
      id: "h-weekly-open",
      name: "Swim 3x/week",
      frequency_count: 3,
      frequency_period: "week",
      entries: [
        entry("2026-04-12", ENTRY_VALUE_DONE),
        entry("2026-04-14", ENTRY_VALUE_DONE),
      ],
    });

    const summary = deriveHabitsContextSummary(
      [satisfiedWeekly, unsatisfiedWeekly],
      NOW,
    );

    expect(summary.pendingHabits.map((h) => h.id)).toEqual(["h-weekly-open"]);
  });

  it("computes averageScore across both Boolean and Measurable habits, and restricts topStreaks to Boolean habits > 0 descending", () => {
    const boolLong = makeHabitWithEntries({
      id: "h-bool-long",
      name: "Journal",
      habit_type: "boolean",
      sort_order: 1,
      entries: [
        entry("2026-04-13", ENTRY_VALUE_DONE),
        entry("2026-04-14", ENTRY_VALUE_DONE),
        entry("2026-04-15", ENTRY_VALUE_DONE),
      ],
    });
    const boolShort = makeHabitWithEntries({
      id: "h-bool-short",
      name: "Floss",
      habit_type: "boolean",
      sort_order: 0,
      entries: [entry("2026-04-15", ENTRY_VALUE_DONE)],
    });
    const boolZero = makeHabitWithEntries({
      id: "h-bool-zero",
      name: "Walk",
      habit_type: "boolean",
      sort_order: 2,
      entries: [],
    });
    const measurable = makeHabitWithEntries({
      id: "h-measurable",
      name: "Water",
      habit_type: "measurable",
      target_type: "at_least",
      target_value: 8,
      unit: "cups",
      sort_order: 3,
      entries: [
        entry("2026-04-13", 8),
        entry("2026-04-14", 8),
        entry("2026-04-15", 8),
      ],
    });

    const summary = deriveHabitsContextSummary(
      [boolShort, boolLong, boolZero, measurable],
      NOW,
    );

    expect(summary.doneTodayCount).toBe(3);
    expect(summary.averageScore).toBeGreaterThan(0);
    expect(summary.topStreaks.map((s) => [s.habit.id, s.streak])).toEqual([
      ["h-bool-long", 3],
      ["h-bool-short", 1],
    ]);
  });
});
