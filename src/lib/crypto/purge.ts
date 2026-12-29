import type { QueryClient } from "@tanstack/react-query";
import { rawIcsCache } from "@/lib/caldav/raw-ics-cache";
import { keyStore } from "@/lib/crypto/keyStore";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { purgePersistedQueryCache } from "@/lib/query-cache-purge";
import { useLocationHistoryStore } from "@/lib/store/locationHistoryStore";
import { useTaskEditorDrafts } from "@/lib/store/taskEditorDrafts";
import { conflictCopyStore } from "@/lib/sync/conflict-copies";
import {
  clearLastSessionUserId,
  parkedQueueStore,
} from "@/lib/sync/parked-queue";
import { clearConnectionCooldowns, clearTokenCache } from "@/lib/sync/run-sync";

import {
  clearDailyDatesCache,
  getVaultOwnerScope,
} from "@/lib/vault/daily-dates-cache";
import { removeOpfsVault } from "@/lib/vault/opfs-adapter";

export type VaultPurgeMode = "memory-only" | "delete-opfs";

export interface PurgeDeviceContentOptions {
  preserveParkedQueue?: boolean;
  vaultPurgeMode?: VaultPurgeMode;
  userId?: string | null;
}

const vaultPurgeListeners = new Set<() => void>();

export function registerVaultPurgeListener(fn: () => void): () => void {
  vaultPurgeListeners.add(fn);
  return () => {
    vaultPurgeListeners.delete(fn);
  };
}

export function notifyVaultPurgeListeners(): void {
  for (const listener of vaultPurgeListeners) {
    try {
      listener();
    } catch (err) {
      void recordDiagnosticError(err);
    }
  }
}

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

// Clear screen-reader live regions so decrypted titles do not linger in the DOM after lock.
function clearLiveRegions(): void {
  if (typeof document === "undefined") return;
  const regions = document.querySelectorAll<HTMLElement>(
    '[id^="DndLiveRegion"], [aria-live]',
  );
  regions.forEach((el) => {
    el.textContent = "";
  });
}

// Unified purge for lock and sign-out so cleanup cannot drift apart.
export async function purgeDeviceContent(
  queryClient: QueryClient,
  options?: PurgeDeviceContentOptions,
): Promise<void> {
  // Run synchronously before any async cleanup so active editors abort pending autosave timers.
  notifyVaultPurgeListeners();
  clearLiveRegions();

  const preserveParkedQueue = options?.preserveParkedQueue ?? false;
  const vaultPurgeMode = options?.vaultPurgeMode ?? "memory-only";
  const userId = options?.userId ?? null;
  clearTokenCache();
  clearConnectionCooldowns();
  useLocationHistoryStore.getState().clear();
  useTaskEditorDrafts.getState().clear();
  const tasks: Promise<unknown>[] = [
    keyStore.clear(),
    purgePersistedQueryCache(queryClient),
    conflictCopyStore.clear(),
    rawIcsCache.clear(),
    clearDailyDatesCache(),
    closeDisplayedNotifications(),
  ];

  if (userId) {
    tasks.push(
      clearDailyDatesCache(getVaultOwnerScope({ kind: "account", userId })),
    );
  }

  if (vaultPurgeMode === "delete-opfs" && userId !== null) {
    tasks.push(removeOpfsVault({ kind: "account", userId }));
  }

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
