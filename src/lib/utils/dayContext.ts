import { isSameDay, parseISO, startOfDay } from "date-fns";
import type { Task } from "@/lib/types/task";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import { isOverdue } from "@/components/tasks/task-utils";

function isSameCalendarDay(
  dateStr: string | null | undefined,
  dayStart: Date,
): boolean {
  if (!dateStr) return false;
  const parsed = parseISO(dateStr);
  return !Number.isNaN(parsed.getTime()) && isSameDay(parsed, dayStart);
}

/**
 * Matches CONTEXT.md: a Task is overdue when it is not done and its do date —
 * or its due date, if it has no do date — is before the start of today.
 */
export function isTaskOverdue(task: Task): boolean {
  if (task.is_completed) return false;
  const effectiveDate = task.do_date || task.due_date;
  return Boolean(effectiveDate && isOverdue(effectiveDate));
}

export function isTaskPlannedOrDueToday(task: Task, dayStart: Date): boolean {
  return (
    isSameCalendarDay(task.due_date, dayStart) ||
    isSameCalendarDay(task.do_date, dayStart)
  );
}

export interface DayContextSummary {
  overdueCount: number;
  todayCount: number;
  upcomingTodayEvents: CalendarEvent[];
}

export function deriveDayContextSummary(
  tasks: Task[],
  events: CalendarEvent[],
  currentTime: Date,
  maxUpcomingEvents = 3,
): DayContextSummary {
  const todayStart = startOfDay(currentTime);
  // Exclude completed tasks and Steps (parent_id !== null).
  const activeTasks = tasks.filter((t) => !t.is_completed && !t.parent_id);

  const overdueCount = activeTasks.filter(isTaskOverdue).length;
  const todayCount = activeTasks.filter((t) =>
    isTaskPlannedOrDueToday(t, todayStart),
  ).length;

  const upcomingTodayEvents = events
    .filter((event) => {
      if (event.is_archived) return false;
      const start = parseISO(event.start_time);
      if (Number.isNaN(start.getTime())) return false;
      if (!isSameDay(start, todayStart)) return false;
      if (event.all_day) return true;
      const end = parseISO(event.end_time);
      return Number.isNaN(end.getTime()) || end >= currentTime;
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .slice(0, maxUpcomingEvents);

  return {
    overdueCount,
    todayCount,
    upcomingTodayEvents,
  };
}

export function formatTodayLimitLabel(
  activeTodayCount: number,
  todayLimit: number,
): string | null {
  if (todayLimit <= 0 || activeTodayCount <= todayLimit) return null;
  return `${activeTodayCount} / ${todayLimit} active`;
}

export function formatFocusMinutes(totalSeconds: number): string {
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes <= 0) return "0m";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}
