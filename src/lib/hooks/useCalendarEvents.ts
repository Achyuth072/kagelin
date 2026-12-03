import { useQuery } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import { createClient } from "@/lib/supabase/client";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { useCalendarStore } from "@/lib/calendar/store";
import { useEffect, useMemo } from "react";
import type { CalendarEventUI } from "@/lib/calendar/types";
import { toCalendarEventUI } from "@/lib/types/calendar-event";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import { useDedicatedCalendarEventsQuery } from "@/lib/hooks/useCalendarEventsList";

const TASK_TIMEBLOCK_DURATION_MS = 30 * 60 * 1000;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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
  const { isGuestMode } = useAuth();

  const { data: dedicatedEvents, isLoading: eventsLoading } =
    useDedicatedCalendarEventsQuery();

  const { data: tasks, isLoading: tasksLoading } = useQuery({
    queryKey: ["calendar-tasks", isGuestMode],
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

      const supabase = createClient();
      return fetchAllRows<CalendarTaskRow>((from, to) =>
        supabase
          .from("tasks")
          .select(
            `
          id,
          content,
          do_date,
          due_date,
          project_id,
          projects (
            color
          )
        `,
          )
          .or("do_date.not.is.null,due_date.not.is.null")
          .order("do_date", { ascending: true, nullsFirst: false })
          .order("due_date", { ascending: true, nullsFirst: false })
          .order("id", { ascending: true })
          .range(from, to),
      );
    },
  });

  const calendarEvents = useMemo(() => {
    const dedicated: CalendarEventUI[] = (dedicatedEvents ?? []).map(
      toCalendarEventUI,
    );

    const taskEvents: CalendarEventUI[] = (tasks ?? [])
      .map(mapCalendarTaskToEvent)
      .filter((event): event is CalendarEventUI => event !== null);

    return [...dedicated, ...taskEvents];
  }, [dedicatedEvents, tasks]);

  useEffect(() => {
    setEvents(calendarEvents);
  }, [calendarEvents, setEvents]);

  return { isLoading: eventsLoading || tasksLoading };
}
