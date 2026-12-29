import { describe, it, expect } from "vitest";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { FocusLog } from "@/lib/types/focus";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type HabitEntry,
  type HabitWithEntries,
} from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";
import {
  deriveDayCapacitySummary,
  deriveRangeCapacitySummary,
} from "@/lib/utils/dayContext";
import { selectDayLedger } from "@/lib/vault/day-ledger";

function makeEvent(
  id: string,
  overrides: Partial<CalendarEvent> = {},
): CalendarEvent {
  return {
    id,
    user_id: "user-1",
    title: `Event ${id}`,
    description: null,
    location: null,
    start_time: "2026-12-27T09:00:00",
    end_time: "2026-12-27T10:00:00",
    all_day: false,
    color: "#4B6CB7",
    category: null,
    recurrence_rule: null,
    remote_id: null,
    remote_calendar_id: null,
    etag: null,
    ics_uid: null,
    sync_state: null,
    is_archived: false,
    metadata: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("capacity summary helpers", () => {
  const day = new Date(2026, 11, 27, 12, 0, 0);

  it("defaults includeArchived to false and includes archived timed events when enabled", () => {
    const events: CalendarEvent[] = [
      makeEvent("active", {
        start_time: new Date(2026, 11, 27, 9, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 10, 0).toISOString(),
      }),
      makeEvent("archived", {
        start_time: new Date(2026, 11, 27, 14, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 15, 30).toISOString(),
        is_archived: true,
      }),
      makeEvent("all-day", {
        start_time: "2026-12-27",
        end_time: "2026-12-27",
        all_day: true,
        is_archived: true,
      }),
      makeEvent("habit-block", {
        start_time: new Date(2026, 11, 27, 16, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 17, 0).toISOString(),
        category: "habit",
        metadata: { isVirtualHabitBlock: true },
      }),
    ];

    expect(deriveDayCapacitySummary(events, day, 8)).toEqual({
      meetingMinutes: 60,
      openMinutes: 420,
      capacityMinutes: 480,
    });

    expect(
      deriveDayCapacitySummary(events, day, 8, { includeArchived: true }),
    ).toEqual({
      meetingMinutes: 150,
      openMinutes: 330,
      capacityMinutes: 480,
    });
  });

  it("aggregates multi-day capacity without clipping to a single day", () => {
    const events: CalendarEvent[] = [
      makeEvent("day1", {
        start_time: new Date(2026, 11, 25, 9, 0).toISOString(),
        end_time: new Date(2026, 11, 25, 10, 30).toISOString(),
      }),
      makeEvent("day2-archived", {
        start_time: new Date(2026, 11, 26, 11, 0).toISOString(),
        end_time: new Date(2026, 11, 26, 12, 0).toISOString(),
        is_archived: true,
      }),
      makeEvent("overnight", {
        start_time: new Date(2026, 11, 26, 23, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 1, 0).toISOString(),
      }),
      makeEvent("day3-habit", {
        start_time: new Date(2026, 11, 27, 7, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 8, 0).toISOString(),
        category: "habit",
        metadata: { isVirtualHabitBlock: true },
      }),
      makeEvent("outside", {
        start_time: new Date(2026, 11, 28, 9, 0).toISOString(),
        end_time: new Date(2026, 11, 28, 12, 0).toISOString(),
      }),
    ];

    expect(
      deriveRangeCapacitySummary("2026-12-25", "2026-12-27", events, {
        dailyCapacityHours: 4,
        includeArchived: true,
      }),
    ).toEqual({
      meetingMinutes: 270, // 90 + (60 + 60) + 60
      openMinutes: 450, // (240-90) + (240-120) + (240-60)
      capacityMinutes: 720, // 3 * 240
    });

    expect(
      deriveRangeCapacitySummary("2026-12-25", "2026-12-27", events, {
        dailyCapacityHours: 4,
        includeArchived: false,
      }),
    ).toEqual({
      meetingMinutes: 210,
      openMinutes: 510,
      capacityMinutes: 720,
    });
  });

  it("returns zero capacity for invalid or reversed ranges", () => {
    expect(
      deriveRangeCapacitySummary("2026-12-27", "2026-12-25", [], {
        dailyCapacityHours: 8,
      }),
    ).toEqual({
      meetingMinutes: 0,
      openMinutes: 0,
      capacityMinutes: 0,
    });

    expect(
      deriveRangeCapacitySummary("not-a-date", "2026-12-25", [], {
        dailyCapacityHours: 8,
      }),
    ).toEqual({
      meetingMinutes: 0,
      openMinutes: 0,
      capacityMinutes: 0,
    });
  });
});

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: `Task ${id}`,
    description: null,
    priority: 4,
    due_date: null,
    do_date: null,
    is_evening: false,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeHabit(
  id: string,
  entries: HabitEntry[],
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  return {
    id,
    user_id: "user-1",
    name: `Habit ${id}`,
    description: null,
    color: "#4B6CB7",
    icon: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    archived_at: null,
    start_date: "2026-12-01",
    sort_order: 0,
    habit_type: "boolean",
    entries,
    ...overrides,
  };
}

function makeEntry(
  id: string,
  habitId: string,
  date: string,
  value: number,
  overrides: Partial<HabitEntry> = {},
): HabitEntry {
  return {
    id,
    habit_id: habitId,
    date,
    value,
    created_at: "2026-12-27T08:00:00.000Z",
    ...overrides,
  };
}

function makeFocusLog(
  id: string,
  startTime: string,
  durationSeconds: number,
): FocusLog {
  return {
    id,
    user_id: "user-1",
    task_id: null,
    start_time: startTime,
    end_time: null,
    duration_seconds: durationSeconds,
    created_at: startTime,
  };
}

describe("selectDayLedger", () => {
  it("projects single-day tasks, postponed tasks, all 5 habit states, events, and focus logs", () => {
    const tasks: Task[] = [
      makeTask("done-1", {
        is_completed: true,
        completed_at: new Date(2026, 11, 27, 10, 0).toISOString(),
      }),
      makeTask("log-a-win", {
        content: "Unblocked release",
        is_completed: true,
        completed_at: new Date(2026, 11, 27, 15, 0).toISOString(),
      }),
      makeTask("step-1", {
        parent_id: "done-1",
        is_completed: true,
        completed_at: new Date(2026, 11, 27, 9, 30).toISOString(),
      }),
      makeTask("done-other-day", {
        is_completed: true,
        completed_at: new Date(2026, 11, 26, 10, 0).toISOString(),
      }),
      makeTask("postponed-orig", {
        postpone_count: 2,
        original_do_date: "2026-12-27",
        do_date: "2026-12-29",
      }),
      makeTask("postponed-do", {
        postpone_count: 1,
        original_do_date: "2026-12-24",
        do_date: new Date(2026, 11, 27, 14, 0).toISOString(),
      }),
      makeTask("postponed-completed", {
        is_completed: true,
        completed_at: new Date(2026, 11, 26, 10, 0).toISOString(),
        postpone_count: 3,
        original_do_date: "2026-12-27",
      }),
      makeTask("postponed-step", {
        parent_id: "postponed-orig",
        postpone_count: 1,
        do_date: "2026-12-27",
      }),
      makeTask("unpostponed-today", {
        postpone_count: 0,
        do_date: "2026-12-27",
      }),
    ];

    const habits: HabitWithEntries[] = [
      makeHabit("bool-done", [
        makeEntry("e1", "bool-done", "2026-12-27", 1, {
          notes: "Strong session",
        }),
      ]),
      makeHabit("bool-missed", [
        makeEntry("e2", "bool-missed", "2026-12-27", 0),
      ]),
      makeHabit(
        "meas-partial",
        [makeEntry("e3", "meas-partial", "2026-12-27", 5)],
        {
          habit_type: "measurable",
          target_type: "at_least",
          target_value: 10,
          unit: "pages",
        },
      ),
      makeHabit("meas-done", [makeEntry("e4", "meas-done", "2026-12-27", 12)], {
        habit_type: "measurable",
        target_type: "at_least",
        target_value: 10,
        unit: "pages",
      }),
      makeHabit("skipped", [
        makeEntry("e5", "skipped", "2026-12-27", ENTRY_VALUE_SKIPPED, {
          notes: null,
          unreadable: ["notes"],
        }),
      ]),
      makeHabit("rest", [
        makeEntry("e6", "rest", "2026-12-27", ENTRY_VALUE_REST, {
          notes: "Travel day",
        }),
      ]),
      makeHabit("unlogged", []),
      makeHabit("archived-empty", [], {
        archived_at: "2026-12-10T00:00:00.000Z",
      }),
      makeHabit(
        "archived-with-entry",
        [makeEntry("e7", "archived-with-entry", "2026-12-27", 1)],
        {
          archived_at: "2026-12-28T00:00:00.000Z",
        },
      ),
    ];

    const events: CalendarEvent[] = [
      makeEvent("standup", {
        start_time: new Date(2026, 11, 27, 9, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 9, 30).toISOString(),
      }),
      makeEvent("archived-review", {
        start_time: new Date(2026, 11, 27, 13, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 14, 0).toISOString(),
        is_archived: true,
      }),
      makeEvent("all-day", {
        start_time: "2026-12-27",
        end_time: "2026-12-27",
        all_day: true,
      }),
      makeEvent("habit-block", {
        start_time: new Date(2026, 11, 27, 18, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 18, 45).toISOString(),
        category: "habit",
        metadata: { isVirtualHabitBlock: true },
      }),
    ];

    const focusLogs: FocusLog[] = [
      makeFocusLog("f1", new Date(2026, 11, 27, 10, 0).toISOString(), 1500),
      makeFocusLog("f2", new Date(2026, 11, 27, 16, 0).toISOString(), 2100),
      makeFocusLog("f3", new Date(2026, 11, 26, 10, 0).toISOString(), 3600),
    ];

    const ledger = selectDayLedger(
      { startDate: "2026-12-27", endDate: "2026-12-27" },
      { tasks, habits, events, focusLogs, dailyCapacityHours: 4 },
    );

    expect(ledger.completedTasks.map((t) => t.id)).toEqual([
      "done-1",
      "log-a-win",
    ]);
    expect(ledger.postponedTasks.map((t) => t.id)).toEqual([
      "postponed-orig",
      "postponed-do",
    ]);

    expect(ledger.habitCounts).toEqual({
      done: 3, // bool-done, meas-done, archived-with-entry
      notDone: 2, // bool-missed, meas-partial (dayValue = 0.5 !== 1)
      skipped: 1,
      rest: 1,
      unknown: 1, // unlogged (archived-empty omitted)
    });

    const byHabit = new Map(ledger.habits.map((h) => [h.habitId, h]));
    expect(byHabit.get("bool-done")?.notes).toBe("Strong session");
    expect(byHabit.get("meas-partial")?.state).toBe("not_done");
    expect(byHabit.get("meas-done")?.state).toBe("done");
    expect(byHabit.get("skipped")?.state).toBe("skipped");
    expect(byHabit.get("skipped")?.notes).toBeNull();
    expect(byHabit.get("skipped")?.notesUnreadable).toBe(true);
    expect(byHabit.get("rest")?.state).toBe("rest");
    expect(byHabit.get("rest")?.notes).toBe("Travel day");
    expect(byHabit.get("unlogged")?.state).toBe("unknown");
    expect(byHabit.has("archived-empty")).toBe(false);
    expect(byHabit.get("archived-with-entry")?.state).toBe("done");

    expect(ledger.events.map((e) => e.id)).toEqual([
      "standup",
      "archived-review",
    ]);
    expect(ledger.capacity).toEqual({
      meetingMinutes: 90,
      openMinutes: 150,
      capacityMinutes: 240,
    });
    expect(ledger.meetingLoadLabel).toBe("1h 30m");
    expect(ledger.totalFocusSeconds).toBe(3600);
    expect(ledger.focusLabel).toBe("1h");
  });

  it("excludes Steps and aggregates events, focus, and habit entries across multi-day spans", () => {
    const tasks: Task[] = [
      makeTask("t1", {
        is_completed: true,
        completed_at: new Date(2026, 11, 21, 10, 0).toISOString(),
      }),
      makeTask("step-range", {
        parent_id: "t1",
        is_completed: true,
        completed_at: new Date(2026, 11, 22, 10, 0).toISOString(),
      }),
      makeTask("t2", {
        is_completed: true,
        completed_at: new Date(2026, 11, 27, 10, 0).toISOString(),
      }),
      makeTask("outside", {
        is_completed: true,
        completed_at: new Date(2026, 11, 28, 10, 0).toISOString(),
      }),
    ];

    const habits: HabitWithEntries[] = [
      makeHabit("run", [
        makeEntry("e1", "run", "2026-12-21", 1),
        makeEntry("e2", "run", "2026-12-24", ENTRY_VALUE_REST),
        makeEntry("e3", "run", "2026-12-29", 1),
      ]),
    ];

    const events: CalendarEvent[] = [
      makeEvent("ev1", {
        start_time: new Date(2026, 11, 21, 9, 0).toISOString(),
        end_time: new Date(2026, 11, 21, 10, 0).toISOString(),
      }),
      makeEvent("ev2", {
        start_time: new Date(2026, 11, 27, 15, 0).toISOString(),
        end_time: new Date(2026, 11, 27, 16, 30).toISOString(),
        is_archived: true,
      }),
    ];

    const focusLogs: FocusLog[] = [
      makeFocusLog("f1", new Date(2026, 11, 21, 8, 0).toISOString(), 1800),
      makeFocusLog("f2", new Date(2026, 11, 27, 14, 0).toISOString(), 2700),
    ];

    const ledger = selectDayLedger(
      { startDate: "2026-12-21", endDate: "2026-12-27" },
      { tasks, habits, events, focusLogs, dailyCapacityHours: 2 },
    );

    expect(ledger.completedTasks.map((t) => t.id)).toEqual(["t2", "t1"]);
    expect(ledger.habitCounts).toEqual({
      done: 1,
      notDone: 0,
      skipped: 0,
      rest: 1,
      unknown: 0,
    });
    expect(ledger.habits).toHaveLength(2);
    expect(ledger.capacity).toEqual({
      meetingMinutes: 150,
      openMinutes: 690, // 7 * 120 - 150
      capacityMinutes: 840,
    });
    expect(ledger.meetingLoadLabel).toBe("2h 30m");
    expect(ledger.totalFocusSeconds).toBe(4500);
    expect(ledger.focusLabel).toBe("1h 15m");
  });

  it("handles invalid or reversed date ranges without throwing", () => {
    const ledger = selectDayLedger(
      { startDate: "2026-12-27", endDate: "2026-12-21" },
      { tasks: [], habits: [], events: [], focusLogs: [] },
    );

    expect(ledger.completedTasks).toEqual([]);
    expect(ledger.postponedTasks).toEqual([]);
    expect(ledger.habits).toEqual([]);
    expect(ledger.events).toEqual([]);
    expect(ledger.focusLogs).toEqual([]);
    expect(ledger.totalFocusSeconds).toBe(0);
    expect(ledger.focusLabel).toBe("0m");
    expect(ledger.meetingLoadLabel).toBe("0m");
  });
});
