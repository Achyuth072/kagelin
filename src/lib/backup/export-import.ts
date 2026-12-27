import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import {
  normalizeBackupFocusLog,
  normalizeBackupHabit,
  normalizeBackupTask,
  pickBackupProfile,
  type BackupData,
} from "./types";
import { generateICS } from "@/lib/utils/ics-generator";
import { toCalendarEventUI } from "@/lib/types/calendar-event";

export async function createBackupZip(data: BackupData): Promise<Blob> {
  const jsonContent = JSON.stringify(data, null, 2);

  const eventsUI = data.events
    .filter((e) => !e.is_archived)
    .map((e) => toCalendarEventUI(e));

  const icsContent =
    eventsUI.length > 0 ? generateICS(eventsUI, "Kagelin Backup") : "";

  const files = Object.create(null);
  const jsonU8 = strToU8(jsonContent);
  files["backup.json"] = new Uint8Array(jsonU8);

  if (icsContent) {
    const icsU8 = strToU8(icsContent);
    files["calendars/kanso-events.ics"] = new Uint8Array(icsU8);
  }

  const zipData = zipSync(files, { level: 6 });
  return new Blob([zipData as BlobPart], { type: "application/zip" });
}

const MAX_BACKUP_JSON_BYTES = 50 * 1024 * 1024;

function isBackupJsonEntry(entryName: string): boolean {
  if (entryName.includes("__MACOSX/")) return false;
  const base = entryName.split("/").pop() ?? entryName;
  return base.toLowerCase() === "backup.json";
}

export async function parseBackupZip(blob: Blob): Promise<BackupData> {
  if (blob.size > MAX_BACKUP_JSON_BYTES) {
    throw new Error("Invalid backup archive: backup.json exceeds size limit");
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("FileReader failed to read Blob"));
    reader.readAsArrayBuffer(blob);
  });
  const uint8 = new Uint8Array(buffer);

  if (uint8.length === 0) {
    throw new Error("Invalid backup archive: empty file");
  }

  try {
    let foundBackupEntry = false;
    const files = unzipSync(uint8, {
      filter(file) {
        if (foundBackupEntry || !isBackupJsonEntry(file.name)) return false;
        const effectiveSize = Math.max(file.originalSize, file.size);
        if (effectiveSize > MAX_BACKUP_JSON_BYTES) {
          throw new Error(
            "Invalid backup archive: backup.json exceeds size limit",
          );
        }
        foundBackupEntry = true;
        return true;
      },
    });

    let backupJsonRaw: Uint8Array | undefined;
    for (const [name, data] of Object.entries(files)) {
      if (isBackupJsonEntry(name) && data.length > 0) {
        if (data.byteLength > MAX_BACKUP_JSON_BYTES) {
          throw new Error(
            "Invalid backup archive: backup.json exceeds size limit",
          );
        }
        backupJsonRaw = data;
        break;
      }
    }

    if (!backupJsonRaw) {
      throw new Error("Backup archive does not contain backup.json");
    }

    const jsonStr = strFromU8(backupJsonRaw);
    const data = JSON.parse(jsonStr) as BackupData;

    if (!data.metadata?.version) {
      throw new Error("Invalid backup format: missing version");
    }

    return normalizeBackupData(data);
  } catch (e) {
    if (e instanceof Error) throw e;
    throw new Error(`Failed to parse backup archive: ${String(e)}`);
  }
}

export function downloadBackup(blob: Blob, filename?: string): void {
  const timestamp = new Date().toISOString().split("T")[0];
  const finalName = filename || `kanso-backup-${timestamp}.zip`;

  const url = URL.createObjectURL(blob);
  const anchor = document.body.appendChild(document.createElement("a"));

  anchor.href = url;
  anchor.download = finalName;
  anchor.click();

  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

// Defaults omitted v2 fields so version 1 and older v2 archives import cleanly.
export function normalizeBackupData(data: BackupData): BackupData {
  return {
    ...data,
    tasks: (data.tasks ?? []).map(normalizeBackupTask),
    projects: data.projects ?? [],
    habits: (data.habits ?? []).map(normalizeBackupHabit),
    habit_entries: data.habit_entries ?? [],
    focus_logs: (data.focus_logs ?? []).map(normalizeBackupFocusLog),
    events: data.events ?? [],
    labels: data.labels ?? [],
    task_labels: data.task_labels ?? [],
    profiles: (data.profiles ?? []).map(pickBackupProfile),
    location_history: data.location_history ?? [],
  };
}
