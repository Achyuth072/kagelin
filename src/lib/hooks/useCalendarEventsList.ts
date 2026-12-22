"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import type { CalendarEvent } from "@/lib/types/calendar-event";

export interface CalendarEventListItem {
  id: string;
  title: string | null;
  date: string; // ISO start_time
}

interface UseCalendarEventsListOptions {
  enabled?: boolean;
}

// Shared query dedupes calendar_events fetching across calendar and search.
export function useDedicatedCalendarEventsQuery(enabled = true) {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["calendar-events", isGuestMode],
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    queryFn: async (): Promise<CalendarEvent[]> => {
      if (isGuestMode) return mockStore.getEvents();

      return getDataAdapter().calendar.listEvents({ isArchived: false });
    },
    enabled,
  });
}

// Dedicated events only (no tasks with due dates) so search groups stay disjoint.
export function useCalendarEventsList(
  options: UseCalendarEventsListOptions = {},
): CalendarEventListItem[] {
  const { enabled = true } = options;
  const { data } = useDedicatedCalendarEventsQuery(enabled);

  return useMemo(
    () =>
      (data ?? [])
        .filter((e) => !e.is_archived)
        .map((e) => ({
          id: e.id,
          title: e.title,
          date: e.start_time,
        })),
    [data],
  );
}
