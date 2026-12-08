"use client";

import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";

export function useHasFocusLog() {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["has-focus-log", isGuestMode],
    staleTime: 60000,
    queryFn: async (): Promise<boolean> => {
      if (isGuestMode) return mockStore.getFocusLogs().length > 0;

      return getDataAdapter().focus.hasFocusLog();
    },
  });
}
