"use client";

import { useQuery } from "@tanstack/react-query";
import { endOfDay, parseISO, startOfDay } from "date-fns";
import { useAuth } from "@/components/AuthProvider";
import { getDataAdapter } from "@/lib/data";
import { useFocusLogs } from "@/lib/hooks/useFocusLogs";
import { useHabits } from "@/lib/hooks/useHabits";
import { useIsOnline } from "@/lib/hooks/useIsOnline";
import { useTasks } from "@/lib/hooks/useTasks";
import { mockStore } from "@/lib/mock/mock-store";
import { useUiStore } from "@/lib/store/uiStore";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import { type DayLedgerSummary, selectDayLedger } from "@/lib/vault/day-ledger";

export interface UseDayLedgerOptions {
  startDate: string; // local YYYY-MM-DD
  endDate?: string; // local YYYY-MM-DD (defaults to startDate)
  enabled?: boolean;
}

export interface UseDayLedgerResult {
  ledger: DayLedgerSummary;
  isLoading: boolean;
  isError: boolean;
  isOfflineCacheMiss: boolean;
}

export function useDayLedger({
  startDate,
  endDate = startDate,
  enabled = true,
}: UseDayLedgerOptions): UseDayLedgerResult {
  const { isGuestMode } = useAuth();
  const isOnline = useIsOnline();
  const dailyCapacityHours = useUiStore((state) => state.dailyCapacityHours);

  const parsedStart = parseISO(startDate);
  const parsedEnd = parseISO(endDate);
  const isValidRange =
    enabled &&
    !Number.isNaN(parsedStart.getTime()) &&
    !Number.isNaN(parsedEnd.getTime()) &&
    startOfDay(parsedStart) <= startOfDay(parsedEnd);

  const rangeStart = isValidRange ? startOfDay(parsedStart) : null;
  const rangeEnd = isValidRange ? endOfDay(parsedEnd) : null;
  const startIso = rangeStart?.toISOString();
  const endIso = rangeEnd?.toISOString();

  const tasksQuery = useTasks({ showCompleted: true });
  const habitsQuery = useHabits({ includeArchived: true });
  const focusQuery = useFocusLogs({
    startIso,
    endIso,
    enabled: isValidRange,
  });

  // Omit isArchived so archived historical events remain in the ledger.
  const eventsQuery = useQuery({
    queryKey: ["calendar-events", "range", startDate, endDate, isGuestMode],
    enabled: isValidRange,
    staleTime: 60_000,
    queryFn: async (): Promise<CalendarEvent[]> => {
      if (isGuestMode && rangeStart && rangeEnd) {
        const rangeStartMs = rangeStart.getTime();
        const rangeEndMs = rangeEnd.getTime();
        return mockStore.getEvents().filter((event) => {
          const eventStartMs = Date.parse(event.start_time);
          const eventEndMs = Date.parse(event.end_time);
          if (Number.isNaN(eventStartMs) || Number.isNaN(eventEndMs)) {
            return false;
          }
          return eventEndMs >= rangeStartMs && eventStartMs <= rangeEndMs;
        });
      }
      return getDataAdapter().calendar.listEvents({ startIso, endIso });
    },
  });

  const ledger = selectDayLedger(
    { startDate, endDate },
    {
      tasks: tasksQuery.data ?? [],
      habits: habitsQuery.data ?? [],
      events: eventsQuery.data ?? [],
      focusLogs: focusQuery.data ?? [],
      dailyCapacityHours,
    },
  );

  const hasCacheMiss =
    tasksQuery.data === undefined ||
    habitsQuery.data === undefined ||
    eventsQuery.data === undefined ||
    focusQuery.data === undefined;

  const isOfflineCacheMiss = !isOnline && hasCacheMiss;

  const isLoading =
    isValidRange &&
    isOnline &&
    (tasksQuery.isPending ||
      habitsQuery.isPending ||
      eventsQuery.isPending ||
      focusQuery.isPending);

  const isError =
    isOnline &&
    (tasksQuery.isError ||
      habitsQuery.isError ||
      eventsQuery.isError ||
      focusQuery.isError);

  return {
    ledger,
    isLoading,
    isError,
    isOfflineCacheMiss,
  };
}
