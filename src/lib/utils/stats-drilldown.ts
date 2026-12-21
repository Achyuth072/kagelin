import {
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
} from "date-fns";
import { PERIOD_DAY_COUNT, type StatsPeriod } from "@/lib/types/stats";
import type { Task } from "@/lib/types/task";
import type { FocusLog } from "@/lib/types/focus";
import type { TrendGranularity } from "@/lib/utils/chart-aggregation";

export type StatsDrilldownTab = "tasks" | "sessions";

export type StatsDrilldownTarget =
  | { kind: "focus-sessions"; title: string; period: StatsPeriod }
  | { kind: "completed-tasks"; title: string; period: StatsPeriod }
  | {
      kind: "project-tasks";
      title: string;
      period: StatsPeriod;
      projectId: string | null;
    }
  | {
      kind: "other-projects-tasks";
      title: string;
      period: StatsPeriod;
      excludedProjectIds: Array<string | null>;
    }
  | {
      kind: "priority-tasks";
      title: string;
      period: StatsPeriod;
      priority: 1 | 2 | 3 | 4;
    }
  | {
      kind: "trend-bucket";
      title: string;
      startDate: string; // yyyy-MM-dd (local)
      endDate: string; // yyyy-MM-dd (local)
      granularity: TrendGranularity;
    }
  | {
      kind: "activity-day";
      title: string;
      date: string; // yyyy-MM-dd (local)
    }
  | {
      kind: "time-of-day";
      title: string;
      period: StatsPeriod;
      weekday: number; // 0=Mon..6=Sun
      hour: number; // 0..23
    };

export function getStatsPeriodStart(
  period: StatsPeriod,
  now: Date = new Date(),
): Date | null {
  if (period === "all") return null;
  return startOfDay(subDays(now, PERIOD_DAY_COUNT[period] - 1));
}

export function getDrilldownTabs(
  target: StatsDrilldownTarget,
): StatsDrilldownTab[] {
  switch (target.kind) {
    case "focus-sessions":
    case "time-of-day":
      return ["sessions"];
    case "completed-tasks":
    case "project-tasks":
    case "other-projects-tasks":
    case "priority-tasks":
      return ["tasks"];
    case "trend-bucket":
    case "activity-day":
      return ["tasks", "sessions"];
  }
}

export function getTrendBucketRange(
  dateKey: string,
  granularity: TrendGranularity,
): { startDate: string; endDate: string } {
  const parsed = parseISO(dateKey);
  if (granularity === "week") {
    return {
      startDate: format(startOfWeek(parsed, { weekStartsOn: 1 }), "yyyy-MM-dd"),
      endDate: format(endOfWeek(parsed, { weekStartsOn: 1 }), "yyyy-MM-dd"),
    };
  }
  if (granularity === "month") {
    return {
      startDate: format(startOfMonth(parsed), "yyyy-MM-dd"),
      endDate: format(endOfMonth(parsed), "yyyy-MM-dd"),
    };
  }
  return { startDate: dateKey, endDate: dateKey };
}

export function getDrilldownQueryWindow(
  target: StatsDrilldownTarget,
  now: Date = new Date(),
): { startIso?: string; endIso?: string } {
  if (target.kind === "activity-day") {
    const day = parseISO(target.date);
    return {
      startIso: startOfDay(day).toISOString(),
      endIso: endOfDay(day).toISOString(),
    };
  }
  if (target.kind === "trend-bucket") {
    return {
      startIso: startOfDay(parseISO(target.startDate)).toISOString(),
      endIso: endOfDay(parseISO(target.endDate)).toISOString(),
    };
  }
  const start = getStatsPeriodStart(target.period, now);
  return {
    startIso: start?.toISOString(),
    endIso: undefined,
  };
}

function getLocalDateKey(isoString: string): string {
  return format(new Date(Date.parse(isoString)), "yyyy-MM-dd");
}

function isWithinPeriod(
  isoString: string,
  period: StatsPeriod,
  now: Date,
): boolean {
  const start = getStatsPeriodStart(period, now);
  if (!start) return true;
  return Date.parse(isoString) >= start.getTime();
}

export function filterDrilldownTasks(
  tasks: Task[],
  target: StatsDrilldownTarget,
  now: Date = new Date(),
): Task[] {
  const completed = tasks.filter(
    (task): task is Task & { completed_at: string } =>
      task.is_completed && Boolean(task.completed_at),
  );

  let filtered: Array<Task & { completed_at: string }>;
  switch (target.kind) {
    case "completed-tasks":
      filtered = completed.filter((t) =>
        isWithinPeriod(t.completed_at, target.period, now),
      );
      break;
    case "project-tasks":
      filtered = completed.filter(
        (t) =>
          isWithinPeriod(t.completed_at, target.period, now) &&
          (t.project_id ?? null) === target.projectId,
      );
      break;
    case "other-projects-tasks": {
      const excluded = new Set(target.excludedProjectIds);
      filtered = completed.filter(
        (t) =>
          isWithinPeriod(t.completed_at, target.period, now) &&
          !excluded.has(t.project_id ?? null),
      );
      break;
    }
    case "priority-tasks":
      filtered = completed.filter(
        (t) =>
          isWithinPeriod(t.completed_at, target.period, now) &&
          t.priority === target.priority,
      );
      break;
    case "trend-bucket":
      filtered = completed.filter((t) => {
        const key = getLocalDateKey(t.completed_at);
        return key >= target.startDate && key <= target.endDate;
      });
      break;
    case "activity-day":
      filtered = completed.filter(
        (t) => getLocalDateKey(t.completed_at) === target.date,
      );
      break;
    case "focus-sessions":
    case "time-of-day":
      return [];
  }

  return filtered.sort(
    (a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at),
  );
}

export function filterDrilldownFocusLogs(
  logs: FocusLog[],
  target: StatsDrilldownTarget,
  now: Date = new Date(),
): FocusLog[] {
  let filtered: FocusLog[];
  switch (target.kind) {
    case "focus-sessions":
      filtered = logs.filter((l) =>
        isWithinPeriod(l.start_time, target.period, now),
      );
      break;
    case "trend-bucket":
      filtered = logs.filter((l) => {
        const key = getLocalDateKey(l.start_time);
        return key >= target.startDate && key <= target.endDate;
      });
      break;
    case "activity-day":
      filtered = logs.filter(
        (l) => getLocalDateKey(l.start_time) === target.date,
      );
      break;
    case "time-of-day":
      filtered = logs.filter((l) => {
        if (!isWithinPeriod(l.start_time, target.period, now)) return false;
        const localDate = new Date(Date.parse(l.start_time));
        const weekday = (localDate.getDay() + 6) % 7; // Mon=0..Sun=6
        return (
          weekday === target.weekday && localDate.getHours() === target.hour
        );
      });
      break;
    case "completed-tasks":
    case "project-tasks":
    case "other-projects-tasks":
    case "priority-tasks":
      return [];
  }

  return filtered.sort(
    (a, b) => Date.parse(b.start_time) - Date.parse(a.start_time),
  );
}

export function resolveFocusSessionTitle(
  log: Pick<FocusLog, "task_id" | "habit_id">,
  taskTitleById: ReadonlyMap<string, string | null | undefined>,
  habitNameById: ReadonlyMap<string, string | null | undefined>,
): string {
  if (log.task_id) {
    const taskTitle = taskTitleById.get(log.task_id);
    if (taskTitle) return taskTitle;
  }
  if (log.habit_id) {
    const habitName = habitNameById.get(log.habit_id);
    if (habitName) return habitName;
  }
  return "Focus session";
}
