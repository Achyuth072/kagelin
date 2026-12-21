import { describe, expect, it } from "vitest";
import {
  filterDrilldownFocusLogs,
  filterDrilldownTasks,
  getDrilldownQueryWindow,
  getDrilldownTabs,
  getTrendBucketRange,
  resolveFocusSessionTitle,
  type StatsDrilldownTarget,
} from "@/lib/utils/stats-drilldown";
import type { Task } from "@/lib/types/task";
import type { FocusLog } from "@/lib/types/focus";

const NOW = new Date(2026, 11, 21, 14, 0, 0); // Dec 21, 2026 local 14:00

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    user_id: "u1",
    project_id: null,
    parent_id: null,
    content: `Task ${overrides.id}`,
    description: null,
    is_completed: true,
    completed_at: new Date(2026, 11, 20, 10, 0, 0).toISOString(),
    priority: 4,
    due_date: null,
    do_date: null,
    is_evening: false,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: new Date(2026, 11, 19, 10, 0, 0).toISOString(),
    updated_at: new Date(2026, 11, 20, 10, 0, 0).toISOString(),
    ...overrides,
  };
}

function makeLog(overrides: Partial<FocusLog> & { id: string }): FocusLog {
  const start =
    overrides.start_time ?? new Date(2026, 11, 20, 10, 0, 0).toISOString();
  return {
    user_id: "u1",
    task_id: null,
    habit_id: null,
    start_time: start,
    end_time:
      overrides.end_time ??
      new Date(Date.parse(start) + 1800 * 1000).toISOString(),
    duration_seconds: 1800,
    created_at: start,
    ...overrides,
  };
}

describe("stats-drilldown", () => {
  describe("getDrilldownTabs", () => {
    it("returns tasks only for task targets", () => {
      expect(
        getDrilldownTabs({
          kind: "completed-tasks",
          title: "Completed tasks",
          period: "7d",
        }),
      ).toEqual(["tasks"]);
      expect(
        getDrilldownTabs({
          kind: "project-tasks",
          title: "Work",
          period: "30d",
          projectId: "p1",
        }),
      ).toEqual(["tasks"]);
      expect(
        getDrilldownTabs({
          kind: "other-projects-tasks",
          title: "Other",
          period: "30d",
          excludedProjectIds: ["p1"],
        }),
      ).toEqual(["tasks"]);
      expect(
        getDrilldownTabs({
          kind: "priority-tasks",
          title: "P1",
          period: "30d",
          priority: 1,
        }),
      ).toEqual(["tasks"]);
    });

    it("returns sessions only for focus KPI and time-of-day targets", () => {
      expect(
        getDrilldownTabs({
          kind: "focus-sessions",
          title: "Focus sessions",
          period: "7d",
        }),
      ).toEqual(["sessions"]);
      expect(
        getDrilldownTabs({
          kind: "time-of-day",
          title: "Mon 10:00 AM",
          period: "30d",
          weekday: 0,
          hour: 10,
        }),
      ).toEqual(["sessions"]);
    });

    it("returns both tabs for trend buckets and activity days", () => {
      expect(
        getDrilldownTabs({
          kind: "trend-bucket",
          title: "Dec 20",
          startDate: "2026-12-20",
          endDate: "2026-12-20",
          granularity: "day",
        }),
      ).toEqual(["tasks", "sessions"]);
      expect(
        getDrilldownTabs({
          kind: "activity-day",
          title: "Dec 20, 2026",
          date: "2026-12-20",
        }),
      ).toEqual(["tasks", "sessions"]);
    });
  });

  describe("getTrendBucketRange", () => {
    it("computes single-day range for day granularity", () => {
      expect(getTrendBucketRange("2026-12-15", "day")).toEqual({
        startDate: "2026-12-15",
        endDate: "2026-12-15",
      });
    });

    it("computes Mon-Sun range for week granularity", () => {
      // 2026-12-14 is Monday, 2026-12-20 is Sunday
      expect(getTrendBucketRange("2026-12-14", "week")).toEqual({
        startDate: "2026-12-14",
        endDate: "2026-12-20",
      });
    });

    it("computes full calendar month range for month granularity", () => {
      expect(getTrendBucketRange("2026-02-01", "month")).toEqual({
        startDate: "2026-02-01",
        endDate: "2026-02-28",
      });
    });
  });

  describe("filterDrilldownTasks", () => {
    const tasks: Task[] = [
      makeTask({
        id: "recent-p1-work",
        project_id: "p1",
        priority: 1,
        completed_at: new Date(2026, 11, 20, 11, 0, 0).toISOString(),
      }),
      makeTask({
        id: "recent-p2-none",
        project_id: null,
        priority: 2,
        completed_at: new Date(2026, 11, 18, 9, 0, 0).toISOString(),
      }),
      makeTask({
        id: "recent-p3-other",
        project_id: "p9",
        priority: 3,
        completed_at: new Date(2026, 11, 16, 15, 0, 0).toISOString(),
      }),
      makeTask({
        id: "old-p1-work",
        project_id: "p1",
        priority: 1,
        completed_at: new Date(2026, 10, 1, 10, 0, 0).toISOString(),
      }),
      makeTask({
        id: "open-task",
        project_id: "p1",
        priority: 1,
        is_completed: false,
        completed_at: null,
      }),
    ];

    it("filters completed tasks within the active period sorted newest first", () => {
      const target: StatsDrilldownTarget = {
        kind: "completed-tasks",
        title: "Completed tasks",
        period: "7d",
      };
      expect(filterDrilldownTasks(tasks, target, NOW).map((t) => t.id)).toEqual(
        ["recent-p1-work", "recent-p2-none", "recent-p3-other"],
      );
    });

    it("includes older completed tasks for all-time period", () => {
      const target: StatsDrilldownTarget = {
        kind: "completed-tasks",
        title: "Completed tasks",
        period: "all",
      };
      expect(filterDrilldownTasks(tasks, target, NOW).map((t) => t.id)).toEqual(
        ["recent-p1-work", "recent-p2-none", "recent-p3-other", "old-p1-work"],
      );
    });

    it("filters by specific project and No project", () => {
      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "project-tasks",
            title: "Work",
            period: "7d",
            projectId: "p1",
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["recent-p1-work"]);

      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "project-tasks",
            title: "No project",
            period: "7d",
            projectId: null,
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["recent-p2-none"]);
    });

    it("filters Other overflow by excluding top project ids", () => {
      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "other-projects-tasks",
            title: "Other",
            period: "7d",
            excludedProjectIds: ["p1"],
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["recent-p2-none", "recent-p3-other"]);

      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "other-projects-tasks",
            title: "Other",
            period: "7d",
            excludedProjectIds: ["p1", null],
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["recent-p3-other"]);
    });

    it("filters by priority within period", () => {
      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "priority-tasks",
            title: "P1",
            period: "7d",
            priority: 1,
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["recent-p1-work"]);
    });

    it("filters by trend bucket date range", () => {
      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "trend-bucket",
            title: "Dec 16 - Dec 18",
            startDate: "2026-12-16",
            endDate: "2026-12-18",
            granularity: "week",
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["recent-p2-none", "recent-p3-other"]);
    });

    it("filters by activity heatmap day even outside active period", () => {
      expect(
        filterDrilldownTasks(
          tasks,
          {
            kind: "activity-day",
            title: "Nov 1, 2026",
            date: "2026-11-01",
          },
          NOW,
        ).map((t) => t.id),
      ).toEqual(["old-p1-work"]);
    });
  });

  describe("filterDrilldownFocusLogs", () => {
    // Dec 21, 2026 is Monday (weekday=0)
    // Dec 20, 2026 is Sunday (weekday=6)
    const logs: FocusLog[] = [
      makeLog({
        id: "mon-10",
        start_time: new Date(2026, 11, 21, 10, 15, 0).toISOString(),
        duration_seconds: 1500,
      }),
      makeLog({
        id: "sun-10",
        start_time: new Date(2026, 11, 20, 10, 0, 0).toISOString(),
        duration_seconds: 3600,
      }),
      makeLog({
        id: "sun-14",
        start_time: new Date(2026, 11, 20, 14, 30, 0).toISOString(),
        duration_seconds: 900,
      }),
      makeLog({
        id: "old-mon-10",
        start_time: new Date(2026, 10, 16, 10, 0, 0).toISOString(), // Mon Nov 16
        duration_seconds: 1800,
      }),
    ];

    it("filters focus sessions within active period sorted newest first", () => {
      expect(
        filterDrilldownFocusLogs(
          logs,
          { kind: "focus-sessions", title: "Focus sessions", period: "7d" },
          NOW,
        ).map((l) => l.id),
      ).toEqual(["mon-10", "sun-14", "sun-10"]);
    });

    it("filters trend bucket sessions inclusively", () => {
      expect(
        filterDrilldownFocusLogs(
          logs,
          {
            kind: "trend-bucket",
            title: "Dec 20",
            startDate: "2026-12-20",
            endDate: "2026-12-20",
            granularity: "day",
          },
          NOW,
        ).map((l) => l.id),
      ).toEqual(["sun-14", "sun-10"]);
    });

    it("filters activity day sessions regardless of stats period", () => {
      expect(
        filterDrilldownFocusLogs(
          logs,
          { kind: "activity-day", title: "Nov 16, 2026", date: "2026-11-16" },
          NOW,
        ).map((l) => l.id),
      ).toEqual(["old-mon-10"]);
    });

    it("filters time-of-day weekday (Mon=0) and hour slot within period", () => {
      expect(
        filterDrilldownFocusLogs(
          logs,
          {
            kind: "time-of-day",
            title: "Mon 10:00 AM",
            period: "7d",
            weekday: 0,
            hour: 10,
          },
          NOW,
        ).map((l) => l.id),
      ).toEqual(["mon-10"]);

      expect(
        filterDrilldownFocusLogs(
          logs,
          {
            kind: "time-of-day",
            title: "Mon 10:00 AM",
            period: "90d",
            weekday: 0,
            hour: 10,
          },
          NOW,
        ).map((l) => l.id),
      ).toEqual(["mon-10", "old-mon-10"]);
    });
  });

  describe("getDrilldownQueryWindow", () => {
    it("scopes activity-day queries to the exact local day", () => {
      const window = getDrilldownQueryWindow(
        { kind: "activity-day", title: "Nov 16", date: "2026-11-16" },
        NOW,
      );
      expect(window.startIso).toBe(
        new Date(2026, 10, 16, 0, 0, 0, 0).toISOString(),
      );
      expect(window.endIso).toBe(
        new Date(2026, 10, 16, 23, 59, 59, 999).toISOString(),
      );
    });

    it("leaves startIso undefined for all-time period", () => {
      expect(
        getDrilldownQueryWindow(
          { kind: "focus-sessions", title: "All focus", period: "all" },
          NOW,
        ),
      ).toEqual({ startIso: undefined, endIso: undefined });
    });
  });

  describe("resolveFocusSessionTitle", () => {
    const taskMap = new Map([["t1", "Write quarterly report"]]);
    const habitMap = new Map([["h1", "Read 30 minutes"]]);

    it("prefers linked task title, then habit name, then fallback", () => {
      expect(
        resolveFocusSessionTitle(
          makeLog({ id: "l1", task_id: "t1", habit_id: "h1" }),
          taskMap,
          habitMap,
        ),
      ).toBe("Write quarterly report");

      expect(
        resolveFocusSessionTitle(
          makeLog({ id: "l2", task_id: null, habit_id: "h1" }),
          taskMap,
          habitMap,
        ),
      ).toBe("Read 30 minutes");

      expect(
        resolveFocusSessionTitle(
          makeLog({ id: "l3", task_id: "missing", habit_id: null }),
          taskMap,
          habitMap,
        ),
      ).toBe("Focus session");
    });
  });
});
