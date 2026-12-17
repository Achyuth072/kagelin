import { describe, it, expect } from "vitest";
import { format, subDays, addDays } from "date-fns";
import type { Task } from "@/lib/types/task";
import {
  getLingeringTasks,
  buildDayCutUpdate,
  buildSwipeDeferUpdate,
} from "@/lib/utils/day-cut";

const makeTask = (id: string, overrides: Partial<Task> = {}): Task =>
  ({
    id,
    content: `Task ${id}`,
    user_id: "user-1",
    project_id: null,
    parent_id: null,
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
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    ...overrides,
  }) as Task;

describe("day-cut utilities", () => {
  const refDate = new Date(2026, 10, 29, 12, 0, 0); // 2026-11-29 12:00:00

  describe("getLingeringTasks", () => {
    it("filters incomplete tasks that are overdue or need rescheduling", () => {
      const yesterday = subDays(refDate, 1).toISOString();
      const threeDaysAgo = subDays(refDate, 3).toISOString();
      const todayIso = refDate.toISOString();
      const tomorrowIso = addDays(refDate, 1).toISOString();

      const tasks: Task[] = [
        makeTask("overdue-1", {
          due_date: threeDaysAgo,
          is_completed: false,
        }),
        makeTask("reschedule-1", {
          do_date: yesterday,
          is_completed: false,
        }),
        makeTask("completed-past", {
          due_date: threeDaysAgo,
          do_date: yesterday,
          is_completed: true,
          completed_at: yesterday,
        }),
        makeTask("planned-today", {
          do_date: todayIso,
          is_completed: false,
        }),
        makeTask("due-today", {
          due_date: todayIso,
          is_completed: false,
        }),
        makeTask("future-task", {
          do_date: tomorrowIso,
          is_completed: false,
        }),
        makeTask("unscheduled-task", {
          do_date: null,
          due_date: null,
          is_completed: false,
        }),
      ];

      const lingering = getLingeringTasks(tasks, refDate);
      expect(lingering.map((t) => t.id)).toEqual(["overdue-1", "reschedule-1"]);
    });

    it("orders lingering tasks oldest first across different days", () => {
      const fiveDaysAgo = subDays(refDate, 5).toISOString();
      const twoDaysAgo = subDays(refDate, 2).toISOString();
      const oneDayAgo = subDays(refDate, 1).toISOString();

      const tasks: Task[] = [
        makeTask("task-recent", {
          do_date: oneDayAgo,
          priority: 1, // P1 but recent
        }),
        makeTask("task-oldest", {
          do_date: fiveDaysAgo,
          priority: 4, // P4 but oldest
        }),
        makeTask("task-middle", {
          due_date: twoDaysAgo,
          priority: 2,
        }),
      ];

      const lingering = getLingeringTasks(tasks, refDate);
      expect(lingering.map((t) => t.id)).toEqual([
        "task-oldest",
        "task-middle",
        "task-recent",
      ]);
    });

    it("orders lingering tasks by highest priority first when scheduled on the same day", () => {
      const yesterdayMorning = new Date(2026, 10, 28, 9, 0, 0).toISOString();
      const yesterdayEvening = new Date(2026, 10, 28, 18, 0, 0).toISOString();

      const tasks: Task[] = [
        makeTask("p4-task", {
          do_date: yesterdayMorning,
          priority: 4,
        }),
        makeTask("p1-task", {
          do_date: yesterdayEvening,
          priority: 1,
        }),
        makeTask("p2-task", {
          do_date: yesterdayMorning,
          priority: 2,
        }),
      ];

      const lingering = getLingeringTasks(tasks, refDate);
      expect(lingering.map((t) => t.id)).toEqual([
        "p1-task",
        "p2-task",
        "p4-task",
      ]);
    });

    it("breaks priority ties on the same day by earlier time", () => {
      const yesterday9am = new Date(2026, 10, 28, 9, 0, 0).toISOString();
      const yesterday3pm = new Date(2026, 10, 28, 15, 0, 0).toISOString();

      const tasks: Task[] = [
        makeTask("afternoon", {
          do_date: yesterday3pm,
          priority: 1,
        }),
        makeTask("morning", {
          do_date: yesterday9am,
          priority: 1,
        }),
      ];

      const lingering = getLingeringTasks(tasks, refDate);
      expect(lingering.map((t) => t.id)).toEqual(["morning", "afternoon"]);
    });
  });

  describe("buildDayCutUpdate", () => {
    it("builds the update patch for 'today' decision", () => {
      const result = buildDayCutUpdate("today", refDate);
      expect(result).toEqual({
        do_date: "2026-11-29",
      });
      expect(result.due_date).toBeUndefined();
    });

    it("builds the update patch for 'tomorrow' decision", () => {
      const result = buildDayCutUpdate("tomorrow", refDate);
      expect(result).toEqual({
        do_date: "2026-11-30",
      });
      expect(result.due_date).toBeUndefined();
    });

    it("builds the update patch for 'someday' decision", () => {
      const result = buildDayCutUpdate("someday", refDate);
      expect(result).toEqual({
        do_date: null,
        due_date: null,
      });
    });

    it("defaults today to current date when not provided", () => {
      const resultToday = buildDayCutUpdate("today");
      expect(resultToday.do_date).toBe(format(new Date(), "yyyy-MM-dd"));

      const resultTomorrow = buildDayCutUpdate("tomorrow");
      expect(resultTomorrow.do_date).toBe(
        format(addDays(new Date(), 1), "yyyy-MM-dd"),
      );

      const resultSomeday = buildDayCutUpdate("someday");
      expect(resultSomeday).toEqual({
        do_date: null,
        due_date: null,
      });
    });
  });

  describe("buildSwipeDeferUpdate", () => {
    it("defers to today date-only with day_part evening when current time is before 6:00 PM", () => {
      const afternoon = new Date(2026, 10, 29, 14, 15, 0, 0);
      const result = buildSwipeDeferUpdate("defer_evening", null, afternoon);

      expect(result).toEqual({
        do_date: "2026-11-29",
        day_part: "evening",
        is_evening: true,
      });
      expect("due_date" in result).toBe(false);
    });

    it("rolls Defer to Evening to tomorrow date-only with day_part evening when at or past 6:00 PM", () => {
      const atSixPm = new Date(2026, 10, 29, 18, 0, 0, 0);
      const result = buildSwipeDeferUpdate("defer_evening", null, atSixPm);

      expect(result).toEqual({
        do_date: "2026-11-30",
        day_part: "evening",
        is_evening: true,
      });
      expect("due_date" in result).toBe(false);
    });

    it("defers untimed task to tomorrow date-only and clears day_part and is_evening", () => {
      const morning = new Date(2026, 10, 29, 9, 0, 0, 0);
      const result = buildSwipeDeferUpdate(
        "defer_tomorrow",
        "2026-11-29",
        morning,
      );

      expect(result).toEqual({
        do_date: "2026-11-30",
        day_part: null,
        is_evening: false,
      });
      expect("due_date" in result).toBe(false);
    });

    it("defers timed task to tomorrow preserving the existing local time and clears day_part and is_evening", () => {
      const morning = new Date(2026, 10, 29, 9, 0, 0, 0);
      const existingTimedDoDate = new Date(
        2026,
        10,
        29,
        14,
        45,
        0,
        0,
      ).toISOString();
      const result = buildSwipeDeferUpdate(
        "defer_tomorrow",
        existingTimedDoDate,
        morning,
      );
      const expected = new Date(2026, 10, 30, 14, 45, 0, 0).toISOString();

      expect(result).toEqual({
        do_date: expected,
        day_part: null,
        is_evening: false,
      });
      expect("due_date" in result).toBe(false);
    });
  });
});
