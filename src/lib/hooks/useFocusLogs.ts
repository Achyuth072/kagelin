import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import type { FocusLog } from "@/lib/types/focus";

interface UseFocusLogsOptions {
  startIso?: string;
  endIso?: string;
  ascending?: boolean;
  enabled?: boolean;
}

export function useFocusLogs({
  startIso,
  endIso,
  ascending = false,
  enabled = true,
}: UseFocusLogsOptions = {}) {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: [
      "focus-logs",
      isGuestMode,
      startIso ?? "all",
      endIso ?? "now",
      ascending,
    ],
    enabled,
    staleTime: 60000,
    queryFn: async (): Promise<FocusLog[]> => {
      if (isGuestMode) {
        const logs = mockStore.getFocusLogs().filter((log) => {
          if (startIso && log.start_time < startIso) return false;
          if (endIso && log.start_time > endIso) return false;
          return true;
        });
        return ascending
          ? [...logs].sort((a, b) => a.start_time.localeCompare(b.start_time))
          : [...logs].sort((a, b) => b.start_time.localeCompare(a.start_time));
      }

      return getDataAdapter().focus.listFocusLogs({
        startIso,
        endIso,
        ascending,
      });
    },
  });
}
