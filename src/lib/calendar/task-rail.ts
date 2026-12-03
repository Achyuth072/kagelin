import { endOfDay, parseISO } from "date-fns";
import type { Task } from "@/lib/types/task";

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns true when `doDate` carries an explicit non-midnight time component
 * (i.e. the task has already been timeblocked on the calendar).
 */
export function hasTimedDoDate(doDate: string | null | undefined): boolean {
  if (!doDate) return false;
  const trimmed = doDate.trim();
  if (!trimmed || DATE_ONLY_PATTERN.test(trimmed)) return false;
  if (trimmed.endsWith("T00:00:00.000Z") || trimmed.endsWith("T00:00:00Z")) {
    return false;
  }

  const parsed = parseISO(trimmed);
  if (Number.isNaN(parsed.getTime())) return false;

  return (
    parsed.getHours() !== 0 ||
    parsed.getMinutes() !== 0 ||
    parsed.getSeconds() !== 0
  );
}

function isOnOrBeforeToday(
  dateStr: string | null | undefined,
  todayEnd: Date,
): boolean {
  if (!dateStr) return false;
  const parsed = parseISO(dateStr);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed <= todayEnd;
}

export interface TaskRailSegments {
  unscheduled: Task[];
  today: Task[];
}

/**
 * Partitions tasks for the Calendar Task Rail into Unscheduled and Today,
 * excluding completed tasks, subtasks, and tasks with a timed `do_date`.
 */
export function partitionTaskRailTasks(
  tasks: Task[],
  now: Date = new Date(),
): TaskRailSegments {
  const todayEnd = endOfDay(now);
  const unscheduled: Task[] = [];
  const today: Task[] = [];

  for (const task of tasks) {
    if (task.is_completed || task.parent_id) continue;
    if (hasTimedDoDate(task.do_date)) continue;

    if (!task.do_date && !task.due_date) {
      unscheduled.push(task);
    } else if (
      isOnOrBeforeToday(task.do_date, todayEnd) ||
      isOnOrBeforeToday(task.due_date, todayEnd)
    ) {
      today.push(task);
    }
  }

  return { unscheduled, today };
}
