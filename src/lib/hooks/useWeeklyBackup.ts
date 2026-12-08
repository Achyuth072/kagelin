"use client";

import { useEffect, useCallback, useRef, useMemo } from "react";
import { notify } from "@/lib/notify";
import { useAuth } from "@/components/AuthProvider";
import { useUiStore } from "@/lib/store/uiStore";
import { useTelemetryConsent } from "@/lib/hooks/useTelemetryConsent";
import { buildGuestBackupData } from "@/lib/backup/guest-data";

const STORAGE_KEY = "kanso_last_backup_date";
const SESSION_KEY = "kanso_backup_prompted";
// Separate from STORAGE_KEY so a first visit is never recorded as a backup.
const SINCE_KEY = "kanso_backup_reminder_since";

export function useWeeklyBackup() {
  const { isGuestMode } = useAuth();
  const { shouldPrompt: isTelemetryPrompting } = useTelemetryConsent();
  const backupReminderEnabled = useUiStore((s) => s.backupReminderEnabled);
  const backupReminderFrequencyDays = useUiStore(
    (s) => s.backupReminderFrequencyDays,
  );
  const hasPrompted = useRef(false);

  const lastBackupDate = useMemo(() => {
    if (typeof window === "undefined") return null;
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? new Date(stored) : null;
  }, []);

  const updateLastBackupDate = useCallback(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    }
  }, []);

  const triggerBackup = useCallback(async () => {
    try {
      const backupData = buildGuestBackupData();

      const { createBackupZip, downloadBackup } =
        await import("@/lib/backup/export-import");
      const blob = await createBackupZip(backupData);
      downloadBackup(blob);

      updateLastBackupDate();

      notify.success("Backup downloaded successfully");
    } catch (error) {
      console.error("Backup failed:", error);
      notify.error("Failed to create backup");
    }
  }, [updateLastBackupDate]);

  useEffect(() => {
    if (!isGuestMode) return;
    if (!backupReminderEnabled) return;
    if (isTelemetryPrompting) return;
    if (hasPrompted.current) return;
    if (typeof window !== "undefined" && sessionStorage.getItem(SESSION_KEY))
      return;

    let since = lastBackupDate;
    if (!since) {
      const stored = localStorage.getItem(SINCE_KEY);
      if (!stored) {
        localStorage.setItem(SINCE_KEY, new Date().toISOString());
        return;
      }
      since = new Date(stored);
    }

    const frequencyMs = backupReminderFrequencyDays * 24 * 60 * 60 * 1000;
    const isStale = Date.now() - since.getTime() > frequencyMs;

    if (isStale) {
      // Delay so this doesn't interrupt initial page load.
      const timeoutId = setTimeout(() => {
        // Set flags only after the toast shows, so Strict Mode's double-invoke doesn't skip it.
        hasPrompted.current = true;
        if (typeof window !== "undefined") {
          sessionStorage.setItem(SESSION_KEY, "true");
        }

        notify(
          "It's been a while since your last backup — back up now to prevent loss",
          {
            id: "backup-reminder",
            duration: 10000,
            action: {
              label: "Back Up Now",
              onClick: () => {
                triggerBackup();
              },
            },
          },
        );
      }, 3000);

      return () => clearTimeout(timeoutId);
    }
  }, [
    isGuestMode,
    backupReminderEnabled,
    backupReminderFrequencyDays,
    lastBackupDate,
    isTelemetryPrompting,
    triggerBackup,
  ]);

  return {
    lastBackupDate,
    triggerBackup,
    updateLastBackupDate,
  };
}
