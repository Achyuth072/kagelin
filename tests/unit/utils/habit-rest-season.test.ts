import { describe, it, expect, beforeEach } from "vitest";
import {
  expandRestSeasonDates,
  REST_SEASON_PRESETS,
  MAX_REST_SEASON_DAYS,
} from "@/lib/utils/habit-rest-season";
import {
  getCurrentStreak,
  getBestStreaks,
  getTotalCompletions,
} from "@/lib/utils/habit-streak";
import { computeScores, isLoggedEntry } from "@/lib/utils/habit-score";
import { getFrequencyProgress } from "@/lib/utils/habit-frequency-progress";
import { nextEntryValue, entryStateName } from "@/lib/utils/habit-entry-cycle";
import {
  ENTRY_VALUE_DONE,
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type Habit,
  type HabitEntry,
} from "@/lib/types/habit";
import { mockStore } from "@/lib/mock/mock-store";
import { habitMutations } from "@/lib/mutations/habit";

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: "habit-1",
    user_id: "user-1",
    name: "Meditation",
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
    ...overrides,
  };
}

function makeEntry(
  date: string,
  value: number = ENTRY_VALUE_DONE,
  notes?: string,
): HabitEntry {
  return {
    id: `entry-${date}`,
    habit_id: "habit-1",
    date,
    value,
    notes: notes ?? null,
    created_at: `${date}T10:00:00Z`,
  };
}

describe("Habit Rest Seasons", () => {
  describe("expandRestSeasonDates", () => {
    it("expands a short range into inclusive YYYY-MM-DD date strings", () => {
      const dates = expandRestSeasonDates("2026-06-01", "2026-06-04");
      expect(dates).toEqual([
        "2026-06-01",
        "2026-06-02",
        "2026-06-03",
        "2026-06-04",
      ]);
    });

    it("returns a single date when startDate equals endDate", () => {
      const dates = expandRestSeasonDates("2026-07-10", "2026-07-10");
      expect(dates).toEqual(["2026-07-10"]);
    });

    it("returns empty array when startDate is after endDate", () => {
      expect(expandRestSeasonDates("2026-06-10", "2026-06-01")).toEqual([]);
    });

    it("returns empty array for invalid date inputs", () => {
      expect(expandRestSeasonDates("", "2026-06-01")).toEqual([]);
      expect(expandRestSeasonDates("invalid", "2026-06-01")).toEqual([]);
    });

    it("caps date expansion at MAX_REST_SEASON_DAYS (90 days max)", () => {
      const dates = expandRestSeasonDates("2026-01-01", "2026-06-01");
      expect(dates.length).toBe(MAX_REST_SEASON_DAYS);
      expect(dates[0]).toBe("2026-01-01");
      expect(dates[dates.length - 1]).toBe("2026-03-31");
    });

    it("provides the standard anti-guilt rest season presets", () => {
      expect(REST_SEASON_PRESETS).toEqual([
        "Recovery",
        "Travel",
        "Exam week",
        "Family",
      ]);
    });
  });

  describe("Streak Bridging with ENTRY_VALUE_REST", () => {
    it("bridges streaks cleanly across rest days without breaking the run", () => {
      const habit = makeHabit();
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", ENTRY_VALUE_DONE),
        makeEntry("2026-06-02", ENTRY_VALUE_REST),
        makeEntry("2026-06-03", ENTRY_VALUE_REST),
        makeEntry("2026-06-04", ENTRY_VALUE_DONE),
      ];

      const streak = getCurrentStreak(habit, entries, new Date("2026-06-04"));
      expect(streak).toBe(4);
    });

    it("keeps current streak active through today when today is a rest day", () => {
      const habit = makeHabit();
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", ENTRY_VALUE_DONE),
        makeEntry("2026-06-02", ENTRY_VALUE_DONE),
        makeEntry("2026-06-03", ENTRY_VALUE_REST),
      ];

      const streak = getCurrentStreak(habit, entries, new Date("2026-06-03"));
      expect(streak).toBe(3);
    });

    it("includes bridged runs in best streaks calculation", () => {
      const habit = makeHabit();
      const entries: HabitEntry[] = [
        makeEntry("2026-05-01", ENTRY_VALUE_DONE),
        makeEntry("2026-05-02", ENTRY_VALUE_REST),
        makeEntry("2026-05-03", ENTRY_VALUE_DONE),
        makeEntry("2026-05-04", ENTRY_VALUE_DONE),
      ];

      const best = getBestStreaks(habit, entries, 1, new Date("2026-05-04"));
      expect(best).toEqual([4]);
    });

    it("bridges streaks for measurable habits when days meet target", () => {
      const habit = makeHabit({
        habit_type: "measurable",
        target_type: "at_least",
        target_value: 5,
        unit: "pages",
      });
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", 5),
        makeEntry("2026-06-02", ENTRY_VALUE_REST),
        makeEntry("2026-06-03", 6),
      ];

      const streak = getCurrentStreak(habit, entries, new Date("2026-06-03"));
      expect(streak).toBe(3);
    });
  });

  describe("Non-Inflation of Completion Counts & Anti-Guilt Math", () => {
    it("does not inflate getTotalCompletions with rest days", () => {
      const habit = makeHabit();
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", ENTRY_VALUE_DONE),
        makeEntry("2026-06-02", ENTRY_VALUE_REST),
        makeEntry("2026-06-03", ENTRY_VALUE_REST),
        makeEntry("2026-06-04", ENTRY_VALUE_DONE),
      ];

      expect(getTotalCompletions(habit, entries)).toBe(2);
    });

    it("does not count rest entries as completions for measurable habits", () => {
      const habit = makeHabit({
        habit_type: "measurable",
        target_type: "at_least",
        target_value: 10,
      });
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", 10),
        makeEntry("2026-06-02", ENTRY_VALUE_REST),
      ];

      expect(getTotalCompletions(habit, entries)).toBe(1);
    });

    it("does not count rest entries towards frequency progress", () => {
      const habit = makeHabit({
        frequency_count: 3,
        frequency_days: 7,
      });
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", ENTRY_VALUE_DONE),
        makeEntry("2026-06-02", ENTRY_VALUE_REST),
        makeEntry("2026-06-03", ENTRY_VALUE_REST),
      ];

      const progress = getFrequencyProgress(
        habit,
        entries,
        new Date("2026-06-03"),
      );
      expect(progress.completed).toBe(1);
      expect(progress.target).toBe(3);
    });

    it("preserves score without decay and without gaining fake progress during rest days", () => {
      const habit = makeHabit();
      const entries: HabitEntry[] = [
        makeEntry("2026-06-01", ENTRY_VALUE_DONE),
        makeEntry("2026-06-02", ENTRY_VALUE_REST),
        makeEntry("2026-06-03", ENTRY_VALUE_REST),
      ];

      const scores = computeScores(habit, entries, {
        from: new Date("2026-06-01"),
        to: new Date("2026-06-03"),
      });

      expect(scores.length).toBe(3);
      const scoreDay1 = scores[0].value;
      const scoreDay2 = scores[1].value;
      const scoreDay3 = scores[2].value;

      expect(scoreDay1).toBeGreaterThan(0);
      expect(scoreDay2).toBe(scoreDay1);
      expect(scoreDay3).toBe(scoreDay1);
    });

    it("identifies ENTRY_VALUE_REST as non-logged in isLoggedEntry", () => {
      expect(isLoggedEntry(ENTRY_VALUE_DONE)).toBe(true);
      expect(isLoggedEntry(ENTRY_VALUE_SKIPPED)).toBe(false);
      expect(isLoggedEntry(ENTRY_VALUE_REST)).toBe(false);
    });
  });

  describe("Click-Cycle Exit From Rest", () => {
    it("cycles cleanly to ENTRY_VALUE_DONE in 1 tap from ENTRY_VALUE_REST", () => {
      const next = nextEntryValue(ENTRY_VALUE_REST, ENTRY_VALUE_REST);
      expect(next).toBe(ENTRY_VALUE_DONE);
    });

    it("reports state name as 'rest' for ENTRY_VALUE_REST", () => {
      expect(entryStateName(ENTRY_VALUE_REST)).toBe("rest");
    });
  });

  describe("Batch Rest Season Mutation (Guest Mode)", () => {
    let habitId: string;

    beforeEach(() => {
      localStorage.setItem("kanso_guest_mode", "true");
      mockStore.clearData();
      const habit = mockStore.addHabit({
        name: "Morning Run",
        description: null,
        color: "#4B6CB7",
        icon: null,
        archived_at: null,
        start_date: "2026-01-01",
      });
      habitId = habit.id;
    });

    it("applies rest season across date range and clears only rest entries on clear", async () => {
      await habitMutations.applyRestSeason({
        habitIds: [habitId],
        startDate: "2026-07-01",
        endDate: "2026-07-03",
        reason: "Travel",
        mode: "apply",
      });

      let entries = mockStore.getHabitEntries(habitId);
      expect(entries.length).toBe(3);
      expect(entries.every((e) => e.value === ENTRY_VALUE_REST)).toBe(true);
      expect(entries.every((e) => e.notes === "Travel")).toBe(true);

      // User returns early on 2026-07-03 and logs done
      mockStore.setHabitEntry(habitId, "2026-07-03", ENTRY_VALUE_DONE);

      // Clear rest season
      await habitMutations.applyRestSeason({
        habitIds: [habitId],
        startDate: "2026-07-01",
        endDate: "2026-07-03",
        mode: "clear",
      });

      entries = mockStore.getHabitEntries(habitId);
      expect(entries.length).toBe(1);
      expect(entries[0].date).toBe("2026-07-03");
      expect(entries[0].value).toBe(ENTRY_VALUE_DONE);
    });
  });
});
