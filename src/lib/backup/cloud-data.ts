import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { useLocationHistoryStore } from "@/lib/store/locationHistoryStore";
import type { Profile } from "@/lib/types/profile";
import {
  pickBackupProfile,
  stripCalDavSyncState,
  type BackupData,
  type BackupMetadata,
  type TaskLabel,
} from "./types";
import { resolveTaskDayPart } from "@/lib/utils/day-part";
import pkg from "../../../package.json";

// RLS scopes selects to the caller; no user_id filter needed.
export async function collectCloudBackup(
  supabase: SupabaseClient,
): Promise<BackupData> {
  // Order by primary key so .range() pages deterministically.
  const fetchTable = <T>(table: string) =>
    fetchAllRows<T>((from, to) =>
      supabase
        .from(table)
        .select("*")
        .order("id", { ascending: true })
        .range(from, to),
    );

  const fetchTaskLabels = () =>
    fetchAllRows<TaskLabel>((from, to) =>
      supabase
        .from("task_labels")
        .select("*")
        .order("task_id", { ascending: true })
        .order("label_id", { ascending: true })
        .range(from, to),
    );

  const [
    tasks,
    projects,
    labels,
    task_labels,
    habits,
    habit_entries,
    focus_logs,
    events,
    rawProfiles,
  ] = await Promise.all([
    fetchTable<BackupData["tasks"][number]>("tasks"),
    fetchTable<BackupData["projects"][number]>("projects"),
    fetchTable<NonNullable<BackupData["labels"]>[number]>("labels"),
    fetchTaskLabels(),
    fetchTable<BackupData["habits"][number]>("habits"),
    fetchTable<BackupData["habit_entries"][number]>("habit_entries"),
    fetchTable<BackupData["focus_logs"][number]>("focus_logs"),
    fetchTable<BackupData["events"][number]>("calendar_events"),
    fetchTable<Partial<Profile> & { id: string }>("profiles"),
  ]);

  const metadata: BackupMetadata = {
    version: 2,
    appVersion: pkg.version,
    exportedAt: new Date().toISOString(),
  };

  return {
    metadata,
    tasks,
    projects,
    habits,
    habit_entries,
    focus_logs,
    events,
    labels,
    task_labels,
    profiles: rawProfiles.map(pickBackupProfile),
    location_history: useLocationHistoryStore.getState().locations,
  };
}

// Parents first to satisfy foreign key constraints.
const RESTORE_ORDER = [
  "profiles",
  "projects",
  "labels",
  "tasks",
  "task_labels",
  "habits",
  "habit_entries",
  "focus_logs",
  "calendar_events",
] as const;

type RestoreTable = (typeof RESTORE_ORDER)[number];

const PRUNE_ORDER = RESTORE_ORDER.filter(
  (table): table is Exclude<RestoreTable, "profiles"> => table !== "profiles",
);

// Chunk writes to avoid PostgREST request body size limits.
const WRITE_BATCH_SIZE = 500;

function batched<T>(items: T[], size = WRITE_BATCH_SIZE): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

async function fetchExistingIds(
  supabase: SupabaseClient,
  table: string,
): Promise<string[]> {
  const rows = await fetchAllRows<{ id: string }>((from, to) =>
    supabase
      .from(table)
      .select("id")
      .order("id", { ascending: true })
      .range(from, to),
  );
  return rows.map((row) => row.id);
}

async function fetchExistingTaskLabelKeys(
  supabase: SupabaseClient,
): Promise<Array<{ task_id: string; label_id: string }>> {
  return fetchAllRows<{ task_id: string; label_id: string }>((from, to) =>
    supabase
      .from("task_labels")
      .select("task_id, label_id")
      .order("task_id", { ascending: true })
      .order("label_id", { ascending: true })
      .range(from, to),
  );
}

export function unrestorableRowIds(data: BackupData): Set<string> {
  const ids = new Set<string>();
  const skip = (rows: { id: string }[] | undefined) =>
    rows?.forEach((row) => {
      if ("unreadable" in row) ids.add(row.id);
    });
  skip(data.projects);
  skip(data.labels);
  skip(data.habits);
  skip(data.tasks);
  skip(data.habit_entries);
  skip(data.events);
  for (const entry of data.habit_entries ?? []) {
    if (ids.has(entry.habit_id)) ids.add(entry.id);
  }
  // Subtasks may appear before their parent in the backup array.
  let grew = true;
  while (grew) {
    grew = false;
    for (const task of data.tasks ?? []) {
      if (ids.has(task.id)) continue;
      const parentSkipped =
        (task.project_id !== null && ids.has(task.project_id)) ||
        (task.parent_id != null && ids.has(task.parent_id));
      if (parentSkipped) {
        ids.add(task.id);
        grew = true;
      }
    }
  }
  return ids;
}

// Upsert before pruning so a partial failure leaves data recoverable rather than wiped.
export async function replaceCloudBackup(
  supabase: SupabaseClient,
  userId: string,
  data: BackupData,
): Promise<number> {
  const rowsFor = (table: Exclude<RestoreTable, "task_labels" | "profiles">) =>
    (table === "calendar_events" ? data.events : data[table]) ?? [];
  const unrestorable = unrestorableRowIds(data);
  let skippedTaskLabels = 0;

  for (const table of RESTORE_ORDER) {
    if (table === "profiles") {
      const profileRows = (data.profiles ?? []).map((row) => ({
        ...pickBackupProfile(row),
        id: userId,
      }));
      if (profileRows.length === 0) continue;
      // Keep only the last entry so a single batch never upserts duplicate PKs.
      const deduped = [profileRows[profileRows.length - 1]];
      const { error } = await supabase.from("profiles").upsert(deduped);
      if (error) throw error;
      continue;
    }

    if (table === "task_labels") {
      const readableLinks = (data.task_labels ?? []).filter((link) => {
        const skipLink =
          unrestorable.has(link.task_id) || unrestorable.has(link.label_id);
        if (skipLink) skippedTaskLabels++;
        return !skipLink;
      });
      const results = await Promise.all(
        batched(readableLinks).map((batch) =>
          supabase
            .from("task_labels")
            .upsert(batch, { onConflict: "task_id,label_id" }),
        ),
      );
      for (const { error } of results) {
        if (error) throw error;
      }
      continue;
    }

    const readable = rowsFor(table).filter((row) => !unrestorable.has(row.id));
    const rows = readable.map((row) => {
      const taskRow = row as BackupData["tasks"][number];
      const dayPart =
        table === "tasks" ? resolveTaskDayPart(taskRow) : undefined;
      const habitRow = row as BackupData["habits"][number];
      const focusRow = row as BackupData["focus_logs"][number];
      const base =
        table === "tasks"
          ? {
              ...row,
              postpone_count: taskRow.postpone_count ?? 0,
              original_do_date: taskRow.original_do_date ?? null,
              day_part: dayPart ?? null,
              is_evening: dayPart === "evening",
            }
          : table === "habits"
            ? {
                ...row,
                show_on_calendar: Boolean(habitRow.show_on_calendar ?? false),
                default_duration_minutes:
                  habitRow.default_duration_minutes ?? null,
              }
            : table === "focus_logs"
              ? {
                  ...row,
                  task_id: focusRow.task_id ?? null,
                  habit_id: focusRow.habit_id ?? null,
                }
              : { ...row };
      const cleaned =
        table === "tasks" || table === "calendar_events"
          ? stripCalDavSyncState(base as unknown as Record<string, unknown>)
          : base;
      // habit_entries is scoped through habit_id and has no user_id column.
      return table === "habit_entries"
        ? cleaned
        : { ...cleaned, user_id: userId };
    });

    const results = await Promise.all(
      batched(rows).map((batch) => supabase.from(table).upsert(batch)),
    );
    for (const { error } of results) {
      if (error) throw error;
    }
  }

  const existingByTable = Object.fromEntries(
    await Promise.all(
      PRUNE_ORDER.map(async (table) => [
        table,
        table === "task_labels"
          ? await fetchExistingTaskLabelKeys(supabase)
          : await fetchExistingIds(supabase, table),
      ]),
    ),
  ) as {
    [K in (typeof PRUNE_ORDER)[number]]: K extends "task_labels"
      ? Array<{ task_id: string; label_id: string }>
      : string[];
  };

  // Delete children first to prevent cascading deletes over newly written rows.
  for (const table of [...PRUNE_ORDER].reverse()) {
    if (table === "task_labels") {
      const keep = new Set(
        (data.task_labels ?? []).map(
          (link) => `${link.task_id}\0${link.label_id}`,
        ),
      );
      const stale = existingByTable.task_labels.filter(
        (link) => !keep.has(`${link.task_id}\0${link.label_id}`),
      );
      const results = await Promise.all(
        stale.map((link) =>
          supabase
            .from("task_labels")
            .delete()
            .eq("task_id", link.task_id)
            .eq("label_id", link.label_id),
        ),
      );
      for (const { error } of results) {
        if (error) throw error;
      }
      continue;
    }

    const keep = new Set(rowsFor(table).map((row) => row.id));
    const stale = existingByTable[table].filter((id) => !keep.has(id));

    const results = await Promise.all(
      batched(stale).map((batch) =>
        supabase.from(table).delete().in("id", batch),
      ),
    );
    for (const { error } of results) {
      if (error) throw error;
    }
  }
  return unrestorable.size + skippedTaskLabels;
}
