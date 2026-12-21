"use client";

import { useQueryClient } from "@tanstack/react-query";
import { mockStore } from "@/lib/mock/mock-store";
import { notify, type NotifyAction } from "@/lib/notify";

const GUEST_QUERY_KEYS = [
  "tasks",
  "projects",
  "habits",
  "stats-dashboard",
  "calendar-events",
  "calendar-tasks",
  "demo-mode",
  "has-focus-log",
];

function useGuestStoreAction(
  action: () => void,
  message: string,
  toastAction?: NotifyAction,
) {
  const queryClient = useQueryClient();

  return () => {
    action();
    // resetQueries notifies mounted observers; removeQueries leaves stale UI.
    queryClient.resetQueries({
      predicate: (query) =>
        GUEST_QUERY_KEYS.includes(query.queryKey[0] as string),
    });
    if (toastAction) {
      notify(message, { action: toastAction });
    } else {
      notify.success(message);
    }
  };
}

export function useClearGuestData(options?: {
  message?: string;
  action?: NotifyAction;
}) {
  return useGuestStoreAction(
    () => mockStore.clearData(),
    options?.message ?? "All data cleared",
    options?.action,
  );
}

export function useResetDemoData() {
  return useGuestStoreAction(
    () => mockStore.reset(),
    "Demo data reset successfully",
  );
}
