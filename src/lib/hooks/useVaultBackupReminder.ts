"use client";

import { useEffect, useRef } from "react";
import { notify } from "@/lib/notify";
import { useTelemetryConsent } from "@/lib/hooks/useTelemetryConsent";
import { useVault } from "@/lib/vault/provider";
import { VAULT_LAST_EXPORT_DATE_KEY, exportVaultZip } from "@/lib/vault/zip";

const VAULT_REMINDER_SESSION_KEY = "kanso_vault_backup_prompted";
const VAULT_REMINDER_SINCE_KEY = "kanso_vault_backup_reminder_since";
const DEFAULT_REMINDER_INTERVAL_DAYS = 7;

export interface VaultBackupReminderOptions {
  // Reuses caller's loaded list to avoid a duplicate OPFS scan on mount.
  hasFiles?: boolean;
}

export function useVaultBackupReminder(
  intervalDays: number = DEFAULT_REMINDER_INTERVAL_DAYS,
  options?: VaultBackupReminderOptions,
): void {
  const { adapter, status } = useVault();
  const { shouldPrompt: isTelemetryPrompting } = useTelemetryConsent();
  const hasPrompted = useRef(false);
  const callerHasFiles = options?.hasFiles;

  useEffect(() => {
    if (status !== "ready" || !adapter) return;
    if (
      adapter.capabilities.userOwnedDisk ||
      adapter.capabilities.cloudSynced
    ) {
      return;
    }
    if (callerHasFiles === false) return;
    if (isTelemetryPrompting) return;
    if (hasPrompted.current) return;
    if (
      typeof window !== "undefined" &&
      sessionStorage.getItem(VAULT_REMINDER_SESSION_KEY)
    ) {
      return;
    }

    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    void (async () => {
      try {
        if (callerHasFiles === undefined) {
          const files = await adapter.listFiles();
          if (cancelled || files.length === 0) return;
        }

        const lastExportRaw = localStorage.getItem(VAULT_LAST_EXPORT_DATE_KEY);
        let since = lastExportRaw ? new Date(lastExportRaw) : null;
        if (!since || Number.isNaN(since.getTime())) {
          const storedSince = localStorage.getItem(VAULT_REMINDER_SINCE_KEY);
          if (!storedSince) {
            localStorage.setItem(
              VAULT_REMINDER_SINCE_KEY,
              new Date().toISOString(),
            );
            return;
          }
          since = new Date(storedSince);
        }

        const frequencyMs = intervalDays * 24 * 60 * 60 * 1000;
        if (Date.now() - since.getTime() <= frequencyMs) return;

        timeoutId = setTimeout(() => {
          if (cancelled) return;
          hasPrompted.current = true;
          sessionStorage.setItem(VAULT_REMINDER_SESSION_KEY, "true");
          notify(
            "Your local Notes Vault isn't synced to the cloud — export a Vault ZIP backup to prevent browser eviction loss.",
            {
              id: "vault-backup-reminder",
              duration: 10000,
              action: {
                label: "Export Vault ZIP",
                onClick: () => {
                  void exportVaultZip(adapter, { download: true })
                    .then(({ fileCount }) => {
                      notify.success(
                        `Exported ${fileCount} ${fileCount === 1 ? "note" : "notes"} to Vault ZIP`,
                      );
                    })
                    .catch(() => {
                      notify.error("Failed to export Vault ZIP");
                    });
                },
              },
            },
          );
        }, 3500);
      } catch {
        // Non-fatal: OPFS may be unavailable or locked.
      }
    })();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [adapter, status, isTelemetryPrompting, intervalDays, callerHasFiles]);
}
