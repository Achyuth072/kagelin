import {
  addDays,
  eachDayOfInterval,
  isSameDay,
  parseISO,
  startOfDay,
} from "date-fns";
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

export interface DayCapacitySummary {
  meetingMinutes: number;
  openMinutes: number;
  capacityMinutes: number;
}

export interface DayCapacityOptions {
  includeArchived?: boolean;
}

export interface RangeCapacityOptions extends DayCapacityOptions {
  dailyCapacityHours?: number;
}

export function isVirtualHabitBlock(
  event: Pick<CalendarEvent, "metadata">,
): boolean {
  return event.metadata?.isVirtualHabitBlock === true;
}

export function deriveDayCapacitySummary(
  events: CalendarEvent[],
  currentTime: Date,
  dailyCapacityHours: number,
  options: DayCapacityOptions = {},
): DayCapacitySummary {
  const { includeArchived = false } = options;
  const dayStart = startOfDay(currentTime);
  const dayStartMs = dayStart.getTime();
  const dayEndMs = addDays(dayStart, 1).getTime();

  const clipped: Array<[number, number]> = [];
  for (const event of events) {
    if ((!includeArchived && event.is_archived) || event.all_day) continue;
    if (isVirtualHabitBlock(event)) continue;
    const start = parseISO(event.start_time);
    const end = parseISO(event.end_time);
    const startMs = start.getTime();
    const endMs = end.getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      continue;
    }
    const clippedStart = Math.max(startMs, dayStartMs);
    const clippedEnd = Math.min(endMs, dayEndMs);
    if (clippedEnd > clippedStart) {
      clipped.push([clippedStart, clippedEnd]);
    }
  }

  clipped.sort((a, b) => a[0] - b[0]);

  let meetingMs = 0;
  let currentStart = 0;
  let currentEnd = 0;
  for (let i = 0; i < clipped.length; i += 1) {
    const [startMs, endMs] = clipped[i];
    if (i === 0) {
      currentStart = startMs;
      currentEnd = endMs;
    } else if (startMs <= currentEnd) {
      if (endMs > currentEnd) currentEnd = endMs;
    } else {
      meetingMs += currentEnd - currentStart;
      currentStart = startMs;
      currentEnd = endMs;
    }
  }
  if (clipped.length > 0) {
    meetingMs += currentEnd - currentStart;
  }

  const meetingMinutes = Math.round(meetingMs / 60_000);
  const capacityMinutes =
    dailyCapacityHours > 0 ? Math.round(dailyCapacityHours * 60) : 0;
  const openMinutes = Math.max(0, capacityMinutes - meetingMinutes);

  return {
    meetingMinutes,
    openMinutes,
    capacityMinutes,
  };
}

export function deriveRangeCapacitySummary(
  startDate: string,
  endDate: string,
  events: CalendarEvent[],
  options: RangeCapacityOptions = {},
): DayCapacitySummary {
  const start = parseISO(startDate);
  const end = parseISO(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { meetingMinutes: 0, openMinutes: 0, capacityMinutes: 0 };
  }
  const startDay = startOfDay(start);
  const endDay = startOfDay(end);
  if (startDay > endDay) {
    return { meetingMinutes: 0, openMinutes: 0, capacityMinutes: 0 };
  }

  const dailyCapacityHours = options.dailyCapacityHours ?? 0;
  const includeArchived = options.includeArchived ?? false;

  let meetingMinutes = 0;
  let openMinutes = 0;
  let capacityMinutes = 0;

  for (const day of eachDayOfInterval({ start: startDay, end: endDay })) {
    const summary = deriveDayCapacitySummary(events, day, dailyCapacityHours, {
      includeArchived,
    });
    meetingMinutes += summary.meetingMinutes;
    openMinutes += summary.openMinutes;
    capacityMinutes += summary.capacityMinutes;
  }

  return { meetingMinutes, openMinutes, capacityMinutes };
}

export function formatDurationMinutes(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  if (rounded === 0) return "0m";
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatDayCapacityLabel(
  summary: DayCapacitySummary,
): string | null {
  if (summary.capacityMinutes <= 0 || summary.meetingMinutes <= 0) return null;
  return `${formatDurationMinutes(summary.meetingMinutes)} meetings · ${formatDurationMinutes(summary.openMinutes)} open`;
}

export function getActiveTodayTaskCount(
  tasks: Task[],
  currentTime: Date,
): number {
  const todayStart = startOfDay(currentTime);
  return tasks.filter(
    (t) =>
      !t.is_completed && !t.parent_id && isTaskPlannedOrDueToday(t, todayStart),
  ).length;
}

export function getTodayLimitWarningMessage(params: {
  beforeCount: number;
  afterCount: number;
  todayLimit: number;
}): string | null {
  const { beforeCount, afterCount, todayLimit } = params;
  if (
    todayLimit <= 0 ||
    afterCount <= beforeCount ||
    afterCount <= todayLimit
  ) {
    return null;
  }
  return `Today limit reached (${afterCount} / ${todayLimit} active)`;
}

export function getDailyCapacityWarningMessage(params: {
  beforeMeetingMinutes: number;
  afterMeetingMinutes: number;
  dailyCapacityHours: number;
}): string | null {
  const { beforeMeetingMinutes, afterMeetingMinutes, dailyCapacityHours } =
    params;
  if (dailyCapacityHours <= 0) return null;
  const capacityMinutes = Math.round(dailyCapacityHours * 60);
  if (
    afterMeetingMinutes <= beforeMeetingMinutes ||
    afterMeetingMinutes < capacityMinutes
  ) {
    return null;
  }
  const verb = afterMeetingMinutes > capacityMinutes ? "exceeded" : "reached";
  return `Daily capacity ${verb} (${formatDurationMinutes(afterMeetingMinutes)} / ${dailyCapacityHours}h)`;
}

export function formatFocusMinutes(totalSeconds: number): string {
  return formatDurationMinutes(totalSeconds / 60);
}
