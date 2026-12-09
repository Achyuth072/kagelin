import { useQuery } from "@tanstack/react-query";
import { format, startOfDay } from "date-fns";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";

// Parameterized with current date so midnight rollover busts stale cached count
export function useTodayFocusSessions() {
  const { isGuestMode } = useAuth();
  const currentTime = useCurrentTime(60_000);
  const todayDate = format(currentTime, "yyyy-MM-dd");

  return useQuery({
    queryKey: ["today-focus-count", isGuestMode, todayDate],
    staleTime: 30_000,
    queryFn: async (): Promise<number> => {
      const startIso = startOfDay(currentTime).toISOString();

      if (isGuestMode) {
        return mockStore
          .getFocusLogs()
          .filter((log) => log.start_time >= startIso).length;
      }

      return getDataAdapter().focus.countFocusLogsSince(startIso);
    },
  });
}

export function useTodayFocusTotalSeconds() {
  const { isGuestMode } = useAuth();
  const currentTime = useCurrentTime(60_000);
  const todayDate = format(currentTime, "yyyy-MM-dd");

  return useQuery({
    queryKey: ["today-focus-seconds", isGuestMode, todayDate],
    staleTime: 30_000,
    queryFn: async (): Promise<number> => {
      const startIso = startOfDay(currentTime).toISOString();

      if (isGuestMode) {
        return mockStore
          .getFocusLogs()
          .filter((log) => log.start_time >= startIso)
          .reduce((sum, log) => sum + (log.duration_seconds ?? 0), 0);
      }

      return getDataAdapter().focus.getFocusTotalSecondsSince(startIso);
    },
  });
}
