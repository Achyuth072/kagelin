"use client";

import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useOptionalAuth } from "@/components/AuthProvider";
import type { ExternalCalendar } from "@/lib/types/external-calendar";

export const EXTERNAL_CALENDARS_QUERY_KEY = ["external-calendars"] as const;

export function useExternalCalendars() {
  const auth = useOptionalAuth();
  const isGuestMode = auth?.isGuestMode ?? false;
  const user = auth?.user ?? null;

  return useQuery<ExternalCalendar[]>({
    queryKey: EXTERNAL_CALENDARS_QUERY_KEY,
    queryFn: () => getDataAdapter().calendar.listExternalCalendars(),
    enabled: !isGuestMode && Boolean(user),
    staleTime: 30_000,
  });
}
