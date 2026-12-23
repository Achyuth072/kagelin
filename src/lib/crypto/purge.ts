import type { QueryClient } from "@tanstack/react-query";
import { keyStore } from "@/lib/crypto/keyStore";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { purgePersistedQueryCache } from "@/lib/query-cache-purge";
import { conflictCopyStore } from "@/lib/sync/conflict-copies";
import {
  clearLastSessionUserId,
  parkedQueueStore,
} from "@/lib/sync/parked-queue";
import { clearTokenCache } from "@/lib/sync/run-sync";

// Notifications in the OS tray retain decrypted plaintext until dismissed or closed.
async function closeDisplayedNotifications(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  const notifications = await registration.getNotifications();
  notifications.forEach((notification) => notification.close());
}

// Unified purge for lock and sign-out so cleanup cannot drift apart.
export async function purgeDeviceContent(
  queryClient: QueryClient,
  options?: { preserveParkedQueue?: boolean },
): Promise<void> {
  const preserveParkedQueue = options?.preserveParkedQueue ?? false;
  clearTokenCache();
  const tasks: Promise<unknown>[] = [
    keyStore.clear(),
    purgePersistedQueryCache(queryClient),
    conflictCopyStore.clear(),
    closeDisplayedNotifications(),
  ];

  if (!preserveParkedQueue) {
    tasks.push(parkedQueueStore.clear());
    clearLastSessionUserId();
  }

  const results = await Promise.allSettled(tasks);
  for (const result of results) {
    if (result.status === "rejected") {
      void recordDiagnosticError(result.reason);
    }
  }
}
