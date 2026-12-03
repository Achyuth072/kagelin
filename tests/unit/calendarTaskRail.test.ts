import { describe, it, expect } from "vitest";
import {
  hasTimedDoDate,
  partitionTaskRailTasks,
} from "@/lib/calendar/task-rail";
import type { Task } from "@/lib/types/task";

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: `Task ${overrides.id}`,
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

describe("hasTimedDoDate", () => {
  it("returns false for null, date-only, or midnight timestamps", () => {
    expect(hasTimedDoDate(null)).toBe(false);
    expect(hasTimedDoDate(undefined)).toBe(false);
    expect(hasTimedDoDate("2026-12-03")).toBe(false);
    expect(hasTimedDoDate("2026-12-03T00:00:00.000Z")).toBe(false);
    expect(hasTimedDoDate("2026-12-03T00:00:00Z")).toBe(false);
  });

  it("returns true for timed ISO timestamps including local midnight", () => {
    expect(hasTimedDoDate("2026-12-03T14:30:00.000Z")).toBe(true);
    expect(hasTimedDoDate("2026-12-03T09:00:00")).toBe(true);
    expect(hasTimedDoDate("2026-12-03T00:00:00")).toBe(true);
  });
});

describe("partitionTaskRailTasks", () => {
  const now = new Date(2026, 11, 3, 10, 0, 0); // Dec 3, 2026 10:00 local

  it("partitions incomplete untimed tasks into unscheduled and today", () => {
    const tasks: Task[] = [
      makeTask({ id: "unscheduled-1" }),
      makeTask({ id: "today-do-date-only", do_date: "2026-12-03" }),
      makeTask({
        id: "today-do-midnight-utc",
        do_date: "2026-12-03T00:00:00.000Z",
      }),
      makeTask({
        id: "today-due",
        due_date: new Date(2026, 11, 3, 18, 0, 0).toISOString(),
      }),
      makeTask({
        id: "overdue-due",
        due_date: new Date(2026, 11, 1, 12, 0, 0).toISOString(),
      }),
      makeTask({
        id: "future-do",
        do_date: "2026-12-05",
      }),
      makeTask({
        id: "future-due-no-do",
        due_date: new Date(2026, 11, 8, 17, 0, 0).toISOString(),
      }),
    ];

    const result = partitionTaskRailTasks(tasks, now);

    expect(result.unscheduled.map((t) => t.id)).toEqual([
      "unscheduled-1",
      "future-do",
      "future-due-no-do",
    ]);
    expect(result.today.map((t) => t.id)).toEqual([
      "today-do-date-only",
      "today-do-midnight-utc",
      "today-due",
      "overdue-due",
    ]);
  });

  it("excludes completed tasks, subtasks, and already-timeblocked tasks", () => {
    const tasks: Task[] = [
      makeTask({ id: "completed-unscheduled", is_completed: true }),
      makeTask({
        id: "completed-today",
        is_completed: true,
        do_date: "2026-12-03",
      }),
      makeTask({ id: "subtask", parent_id: "parent-1" }),
      makeTask({
        id: "timeblocked-today",
        do_date: new Date(2026, 11, 3, 14, 0, 0).toISOString(),
      }),
      makeTask({
        id: "timeblocked-with-due",
        do_date: new Date(2026, 11, 3, 15, 30, 0).toISOString(),
        due_date: new Date(2026, 11, 3, 17, 0, 0).toISOString(),
      }),
      makeTask({ id: "valid-unscheduled" }),
    ];

    const result = partitionTaskRailTasks(tasks, now);

    expect(result.unscheduled.map((t) => t.id)).toEqual(["valid-unscheduled"]);
    expect(result.today).toEqual([]);
  });
});
