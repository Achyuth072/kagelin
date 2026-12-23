"use client";

import { useContext } from "react";
import {
  QueryClient,
  QueryClientContext,
  useQuery,
} from "@tanstack/react-query";
import { subDays } from "date-fns";
import { useOptionalAuth } from "@/components/AuthProvider";
import { getDataAdapter } from "@/lib/data";
import { mockStore } from "@/lib/mock/mock-store";
import type { FocusLog } from "@/lib/types/focus";

export interface HabitFocusSummary {
  totalMinutes: number;
  last30DaysMinutes: number;
  sessionCount: number;
}

const FALLBACK_QUERY_CLIENT = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

function summarizeLogs(logs: FocusLog[], habitId: string): HabitFocusSummary {
  const cutoffIso = subDays(new Date(), 30).toISOString();
  let totalSeconds = 0;
  let last30Seconds = 0;
  let sessionCount = 0;

  for (const log of logs) {
    if (log.habit_id !== habitId) continue;
    const secs = log.duration_seconds ?? 0;
    totalSeconds += secs;
    sessionCount += 1;
    if (log.start_time >= cutoffIso) {
      last30Seconds += secs;
    }
  }

  return {
    totalMinutes: Math.round(totalSeconds / 60),
    last30DaysMinutes: Math.round(last30Seconds / 60),
    sessionCount,
  };
}

export function useHabitFocusSummary(habitId: string): HabitFocusSummary {
  const auth = useOptionalAuth();
  const isGuestMode = auth?.isGuestMode ?? false;
  const contextClient = useContext(QueryClientContext);

  const { data: logs = [] } = useQuery(
    {
      queryKey: ["habit-focus-summary", isGuestMode],
      enabled: Boolean(contextClient),
      staleTime: 30_000,
      queryFn: async () =>
        isGuestMode
          ? mockStore.getFocusLogs()
          : getDataAdapter().focus.listFocusLogs(),
    },
    contextClient ?? FALLBACK_QUERY_CLIENT,
  );

  return summarizeLogs(logs, habitId);
}
