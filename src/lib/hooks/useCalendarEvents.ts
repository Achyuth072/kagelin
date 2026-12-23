import { useQuery } from "@tanstack/react-query";
import {
  addDays,
  endOfMonth,
  endOfYear,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfYear,
  subDays,
} from "date-fns";
import { getDataAdapter } from "@/lib/data";
import { useCalendarStore } from "@/lib/calendar/store";
import { useEffect, useMemo } from "react";
import type { CalendarEventUI } from "@/lib/calendar/types";
import { toCalendarEventUI } from "@/lib/types/calendar-event";
import {
  DEFAULT_HABIT_DURATION_MINUTES,
  REMINDER_EVERY_DAY,
  type HabitWithEntries,
} from "@/lib/types/habit";
import { dayValue } from "@/lib/utils/habit-score";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import { useDedicatedCalendarEventsQuery } from "@/lib/hooks/useCalendarEventsList";
import { useHabits } from "@/lib/hooks/useHabits";

const TASK_TIMEBLOCK_DURATION_MS = 30 * 60 * 1000;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Virtually projects opt-in Habits with a `reminder_time` onto matching
 * `reminder_days` weekdays without writing `calendar_events` rows (ADR 0032).
 */
export function projectHabitsToCalendarEvents(
  habits: HabitWithEntries[],
  rangeStart: Date,
  rangeEnd: Date,
): CalendarEventUI[] {
  const start = startOfDay(rangeStart);
  const end = startOfDay(rangeEnd);
  if (end < start || habits.length === 0) return [];

  const days: { date: Date; dayKey: string; bit: number }[] = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    days.push({
      date: cursor,
      dayKey: format(cursor, "yyyy-MM-dd"),
      bit: 1 << cursor.getDay(),
    });
  }

  const projected: CalendarEventUI[] = [];

  for (const habit of habits) {
    if (habit.archived_at || !habit.show_on_calendar || !habit.reminder_time) {
      continue;
    }

    const match = REMINDER_TIME_PATTERN.exec(habit.reminder_time);
    if (!match) continue;

    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const durationMinutes =
      habit.default_duration_minutes && habit.default_duration_minutes > 0
        ? habit.default_duration_minutes
        : DEFAULT_HABIT_DURATION_MINUTES;
    const durationMs = durationMinutes * 60 * 1000;
    const reminderDays = habit.reminder_days ?? REMINDER_EVERY_DAY;
    const entryByDate = new Map(habit.entries.map((e) => [e.date, e]));

    for (const { date, dayKey, bit } of days) {
      if ((reminderDays & bit) === 0) continue;

      const blockStart = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        hours,
        minutes,
        0,
        0,
      );
      const blockEnd = new Date(blockStart.getTime() + durationMs);
      const entry = entryByDate.get(dayKey) ?? null;
      const isDone = entry !== null && dayValue(entry.value, habit) >= 1;

      projected.push({
        id: `habit:${habit.id}:${dayKey}`,
        title: habit.name ?? "",
        start: blockStart,
        end: blockEnd,
        allDay: false,
        color: habit.color || "#4B6CB7",
        description: habit.question || habit.description || null,
        category: "habit",
        metadata: {
          habitId: habit.id,
          date: dayKey,
          isDone,
          isVirtualHabitBlock: true,
        },
        ...(habit.unreadable && { unreadable: habit.unreadable }),
      });
    }
  }

  return projected;
}

export interface CalendarTaskRow {
  id: string;
  content: string | null;
  do_date: string | null;
  due_date: string | null;
  project_id: string | null;
  projects: { color: string } | { color: string }[] | null;
}

export function mapCalendarTaskToEvent(
  task: CalendarTaskRow,
): CalendarEventUI | null {
  const effectiveDate = task.do_date || task.due_date;
  if (!effectiveDate) return null;

  const trimmed = effectiveDate.trim();
  const isDateOnly = DATE_ONLY_PATTERN.test(trimmed);
  const startDate = isDateOnly ? parseISO(trimmed) : new Date(trimmed);
  if (Number.isNaN(startDate.getTime())) return null;

  const endDate = isDateOnly
    ? new Date(startDate.getTime())
    : new Date(startDate.getTime() + TASK_TIMEBLOCK_DURATION_MS);
  const projectColor = Array.isArray(task.projects)
    ? task.projects[0]?.color
    : task.projects?.color;

  return {
    id: task.id,
    title: task.content ?? "",
    start: startDate,
    end: endDate,
    allDay: isDateOnly,
    color: projectColor || "hsl(var(--primary))",
    category: "task",
  };
}

export function useCalendarEvents() {
  const setEvents = useCalendarStore((state) => state.setEvents);
  const currentDate = useCalendarStore((state) => state.currentDate);
  const view = useCalendarStore((state) => state.view);
  const { isGuestMode } = useAuth();

  const { data: dedicatedEvents, isLoading: eventsLoading } =
    useDedicatedCalendarEventsQuery();

  const { data: habits, isLoading: habitsLoading } = useHabits({
    includeArchived: false,
  });

  const { data: tasks, isLoading: tasksLoading } = useQuery({
    queryKey: ["calendar-tasks", isGuestMode],
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    queryFn: async (): Promise<CalendarTaskRow[]> => {
      if (isGuestMode) {
        const allTasks = mockStore.getTasks();
        const allProjects = mockStore.getProjects();
        const projectMap = new Map(allProjects.map((p) => [p.id, p]));

        return allTasks
          .filter((t) => t.do_date || t.due_date)
          .map((t) => ({
            id: t.id,
            content: t.content,
            do_date: t.do_date ?? null,
            due_date: t.due_date ?? null,
            project_id: t.project_id,
            projects: t.project_id
              ? {
                  color:
                    projectMap.get(t.project_id)?.color ||
                    "hsl(var(--primary))",
                }
              : null,
          }));
      }

      return getDataAdapter().calendar.listCalendarTasks();
    },
  });

  const calendarEvents = useMemo(() => {
    const dedicated: CalendarEventUI[] = (dedicatedEvents ?? []).map(
      toCalendarEventUI,
    );

    const taskEvents: CalendarEventUI[] = (tasks ?? [])
      .map(mapCalendarTaskToEvent)
      .filter((event): event is CalendarEventUI => event !== null);

    const rangeStart =
      view === "year"
        ? startOfYear(currentDate)
        : subDays(startOfMonth(currentDate), 7);
    const rangeEnd =
      view === "year"
        ? endOfYear(currentDate)
        : addDays(endOfMonth(currentDate), 31);

    const habitEvents = projectHabitsToCalendarEvents(
      habits ?? [],
      rangeStart,
      rangeEnd,
    );

    return [...dedicated, ...taskEvents, ...habitEvents];
  }, [dedicatedEvents, tasks, habits, currentDate, view]);

  useEffect(() => {
    setEvents(calendarEvents);
  }, [calendarEvents, setEvents]);

  return { isLoading: eventsLoading || tasksLoading || habitsLoading };
}
