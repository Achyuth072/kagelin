"use client";

import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import {
  createBackupZip,
  parseBackupZip,
  downloadBackup,
} from "@/lib/backup/export-import";
import { unrestorableRowIds } from "@/lib/backup/cloud-data";
import { pickBackupProfile } from "@/lib/backup/types";
import { useLocationHistoryStore } from "@/lib/store/locationHistoryStore";
import { notify } from "@/lib/notify";
import { randomUuid } from "@/lib/utils/uuid";

// Self-hosted inserts row by row, so a subtask must follow its parent.
export function parentsFirst<
  T extends { id: string; parent_id?: string | null },
>(rows: T[]): T[] {
  const pending = new Map(rows.map((row) => [row.id, row]));
  const ordered: T[] = [];
  while (pending.size > 0) {
    const ready = [...pending.values()].filter(
      (row) => !row.parent_id || !pending.has(row.parent_id),
    );
    const batch = ready.length > 0 ? ready : [...pending.values()];
    for (const row of batch) pending.delete(row.id);
    ordered.push(...batch);
  }
  return ordered;
}

export function useAccountData() {
  const { user } = useAuth();

  const exportData = async () => {
    if (!user) {
      notify.error("You must be logged in to export cloud data");
      return;
    }

    const promise = async () => {
      const data = await getDataAdapter().profile.collectBackup();

      const blob = await createBackupZip(data);
      downloadBackup(blob);

      return data;
    };

    return notify.promise(promise(), {
      loading: "Preparing your data export...",
      success: "Data exported successfully",
      error: (err) => `Export failed: ${err.message}`,
    });
  };

  const importData = async (file: File) => {
    if (!user) {
      notify.error("You must be logged in to import cloud data");
      return;
    }

    const promise = async () => {
      const data = await parseBackupZip(file);

      if (!data.metadata || !data.tasks) {
        throw new Error("Invalid backup file format: missing essential data");
      }

      // Remap IDs to attach imported rows to current user and preserve relationships without collisions.
      const idMap = new Map<string, string>();
      const unrestorable = unrestorableRowIds(data);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const remapAndPrepare = (items: any[], type: string) => {
        const kept = items.filter((item) => !unrestorable.has(item.id));
        for (const item of kept) idMap.set(item.id, randomUuid());
        return kept.map((item) => {
          const newItem = { ...item, id: idMap.get(item.id) };

          // habit_entries is scoped through habit_id and has no user_id column.
          if (type !== "habit_entries") {
            newItem.user_id = user.id;
          }

          if (type === "tasks") {
            if (item.project_id) {
              newItem.project_id = idMap.get(item.project_id) ?? null;
            }
            if (item.parent_id) {
              newItem.parent_id = idMap.get(item.parent_id) ?? null;
            }
            delete newItem.remote_calendar_id;
            delete newItem.remote_id;
            delete newItem.etag;
            delete newItem.sync_state;
          }
          if (type === "calendar_events") {
            delete newItem.remote_calendar_id;
            delete newItem.remote_id;
            delete newItem.etag;
            delete newItem.sync_state;
          }
          if (type === "focus_logs" && item.task_id) {
            newItem.task_id = idMap.get(item.task_id) ?? null;
          }
          if (type === "habit_entries" && item.habit_id) {
            newItem.habit_id = idMap.get(item.habit_id) || item.habit_id;
          }

          return newItem;
        });
      };

      const adapter = getDataAdapter();

      // Insert parents first to satisfy foreign key constraints.
      const profilesPrepared = (data.profiles ?? []).map((p) => ({
        ...pickBackupProfile(p),
        id: user.id,
      }));
      if (profilesPrepared.length > 0) {
        await adapter.profile.upsertBackupProfile(
          profilesPrepared[profilesPrepared.length - 1],
        );
      }

      const projectsPrepared = remapAndPrepare(data.projects ?? [], "projects");
      if (projectsPrepared.length > 0) {
        await adapter.profile.insertBackupRows("projects", projectsPrepared);
      }

      const labelsPrepared = remapAndPrepare(data.labels ?? [], "labels");
      if (labelsPrepared.length > 0) {
        await adapter.profile.insertBackupRows("labels", labelsPrepared);
      }

      const habitsPrepared = remapAndPrepare(data.habits ?? [], "habits");
      if (habitsPrepared.length > 0) {
        await adapter.profile.insertBackupRows("habits", habitsPrepared);
      }

      const remaining = [
        { table: "tasks", items: data.tasks },
        { table: "habit_entries", items: data.habit_entries },
        { table: "focus_logs", items: data.focus_logs },
        { table: "calendar_events", items: data.events },
      ];

      for (const { table, items } of remaining) {
        if (items && items.length > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const remapped = remapAndPrepare(items as any[], table);
          if (remapped.length === 0) continue;
          const prepared =
            table === "tasks" ? parentsFirst(remapped) : remapped;
          await adapter.profile.insertBackupRows(table, prepared, {
            ignoreDuplicateConflict: table === "calendar_events",
          });
        }
      }

      let skippedTaskLabels = 0;
      if (data.task_labels && data.task_labels.length > 0) {
        const taskLabelsPrepared = data.task_labels
          .filter((link) => {
            const skip =
              unrestorable.has(link.task_id) || unrestorable.has(link.label_id);
            if (skip) skippedTaskLabels++;
            return !skip;
          })
          .map((link) => ({
            ...link,
            task_id: idMap.get(link.task_id) || link.task_id,
            label_id: idMap.get(link.label_id) || link.label_id,
          }));
        if (taskLabelsPrepared.length > 0) {
          await adapter.profile.insertBackupRows(
            "task_labels",
            taskLabelsPrepared,
          );
        }
      }

      if (
        Array.isArray(data.location_history) &&
        data.location_history.every((x): x is string => typeof x === "string")
      ) {
        useLocationHistoryStore.setState({ locations: data.location_history });
      }

      return unrestorable.size + skippedTaskLabels;
    };

    return notify.promise(promise(), {
      loading: "Importing your cloud data...",
      success: (skipped) =>
        skipped === 0
          ? "Data imported successfully. Please refresh to see changes."
          : `Data imported, except ${skipped === 1 ? "1 item" : `${skipped} items`} that can't be read. Please refresh to see changes.`,
      error: (err) => `Import failed: ${err.message}`,
    });
  };

  const clearCloudData = async () => {
    if (!user) return;

    const promise = async () => {
      await getDataAdapter().profile.clearAccountData(user.id);
    };

    return notify.promise(promise(), {
      loading: "Clearing your cloud data...",
      success: "Cloud data cleared successfully",
      error: (err) => `Clear failed: ${err.message}`,
    });
  };

  return {
    exportData,
    importData,
    clearCloudData,
  };
}
