import { addDays, format, parseISO, startOfDay } from "date-fns";
import type { Task } from "@/lib/types/task";
import { categorizeTaskSchedule } from "@/lib/utils/task-metrics";

export type DayCutDecision = "today" | "tomorrow" | "someday";

export interface DayCutUpdate {
  do_date: string | null;
  due_date?: string | null;
}

/**
 * Returns incomplete tasks where categorizeTaskSchedule is "overdue" or "reschedule_needed",
 * ordered cleanly with oldest/highest priority tasks first.
 */
export function getLingeringTasks(
  tasks: Task[],
  today: Date = new Date(),
): Task[] {
  const lingering = tasks.filter((task) => {
    if (task.is_completed) return false;
    const category = categorizeTaskSchedule(task, today);
    return category === "overdue" || category === "reschedule_needed";
  });

  const getTaskSortDate = (task: Task): Date | null => {
    const dates: Date[] = [];
    if (task.due_date) {
      const d = parseISO(task.due_date);
      if (!isNaN(d.getTime())) dates.push(d);
    }
    if (task.do_date) {
      const d = parseISO(task.do_date);
      if (!isNaN(d.getTime())) dates.push(d);
    }
    if (dates.length === 0) return null;
    return dates.reduce((min, cur) => (cur < min ? cur : min));
  };

  return lingering.sort((a, b) => {
    const aDate = getTaskSortDate(a);
    const bDate = getTaskSortDate(b);

    if (aDate && bDate) {
      const aDay = startOfDay(aDate).getTime();
      const bDay = startOfDay(bDate).getTime();
      if (aDay !== bDay) {
        // Oldest day first
        return aDay - bDay;
      }
    } else if (aDate && !bDate) {
      return -1;
    } else if (!aDate && bDate) {
      return 1;
    }

    // Same day or both missing dates: Highest priority first (1=Critical, 4=Low)
    const aPriority = a.priority ?? 4;
    const bPriority = b.priority ?? 4;
    if (aPriority !== bPriority) {
      return aPriority - bPriority;
    }

    // If same priority and both have times on the same day: earlier time first
    if (aDate && bDate) {
      const timeDiff = aDate.getTime() - bDate.getTime();
      if (timeDiff !== 0) return timeDiff;
    }

    // Tie-breaker: oldest created_at first
    return (a.created_at || "").localeCompare(b.created_at || "");
  });
}

/**
 * Returns the exact do_date / due_date patch for a rollover decision.
 * - "today": sets do_date to today's date string (clearing stale past time)
 * - "tomorrow": sets do_date to tomorrow's date string
 * - "someday": clears both do_date and due_date to null
 */
export function buildDayCutUpdate(
  decision: DayCutDecision,
  today: Date = new Date(),
): DayCutUpdate {
  switch (decision) {
    case "today":
      return {
        do_date: format(today, "yyyy-MM-dd"),
      };
    case "tomorrow":
      return {
        do_date: format(addDays(today, 1), "yyyy-MM-dd"),
      };
    case "someday":
      return {
        do_date: null,
        due_date: null,
      };
  }
}

export type SwipeDeferAction = "defer_tomorrow" | "defer_evening";

export interface SwipeDeferUpdate {
  do_date: string;
  is_evening: boolean;
}

// Defers only the operational do_date; due_date is a deadline and must never
// shift. Evening means 6:00 PM local, rolling to tomorrow once that has passed;
// tomorrow preserves any time already on do_date.
export function buildSwipeDeferUpdate(
  action: SwipeDeferAction,
  currentDoDate: string | null | undefined,
  now: Date = new Date(),
): SwipeDeferUpdate {
  if (action === "defer_evening") {
    const target = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      18,
      0,
      0,
      0,
    );
    if (now.getTime() >= target.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    return {
      do_date: target.toISOString(),
      is_evening: true,
    };
  }

  const tomorrow = addDays(now, 1);
  if (currentDoDate && currentDoDate.includes("T")) {
    const parsed = parseISO(currentDoDate);
    if (!isNaN(parsed.getTime())) {
      const target = new Date(
        tomorrow.getFullYear(),
        tomorrow.getMonth(),
        tomorrow.getDate(),
        parsed.getHours(),
        parsed.getMinutes(),
        parsed.getSeconds(),
        parsed.getMilliseconds(),
      );
      return {
        do_date: target.toISOString(),
        is_evening: false,
      };
    }
  }

  return {
    do_date: format(tomorrow, "yyyy-MM-dd"),
    is_evening: false,
  };
}
