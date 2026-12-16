import type { QueryClient } from "@tanstack/react-query";
import { isUnreadable, type MaybeUnreadable } from "@/lib/crypto/unreadable";
import { getDataAdapter } from "@/lib/data";
import {
  isRecordNotFoundError,
  isVersionConflictError,
  type VersionedEntityType,
} from "@/lib/data/errors";
import { calendarEventMutations } from "@/lib/mutations/calendar-event";
import { habitMutations, type UpdateHabitInput } from "@/lib/mutations/habit";
import {
  projectMutations,
  type UpdateProjectInput,
} from "@/lib/mutations/project";
import { taskMutations } from "@/lib/mutations/task";
import type { UpdateTaskInput } from "@/lib/types/task";
import { invalidateEntityQueries } from "@/lib/query-mutation-cache";
import { isContentKeyUnavailableError } from "@/lib/supabase/wrapClient";
import {
  conflictCopyStore,
  type ConflictCopy,
} from "@/lib/sync/conflict-copies";
import type { UpdateCalendarEventInput } from "@/lib/types/calendar-event";

export type ResolvedServerRecord =
  | {
      status: "found";
      record: Record<string, unknown>;
      version: number | null;
      title: string;
    }
  | { status: "deleted" }
  | { status: "error"; error: unknown; message: string };

export interface ConflictFieldDiff {
  field: string;
  label: string;
  serverValue: string;
  yoursValue: string;
  isTextField: boolean;
}

export type ApplyConflictResult =
  | { status: "applied" }
  | { status: "conflict"; actualVersion: number | null }
  | { status: "deleted" }
  | { status: "content_key_unavailable" }
  | { status: "error"; message: string };

const ENTITY_QUERY_PREFIXES: Record<VersionedEntityType, string[]> = {
  task: ["tasks", "task", "subtasks", "calendar-tasks", "focus-tasks"],
  habit: ["habits"],
  project: ["projects"],
  event: ["calendar-events", "calendar-tasks"],
};

const TEXT_FIELDS = new Set([
  "content",
  "description",
  "name",
  "title",
  "location",
  "question",
]);

const FIELD_LABELS: Record<string, string> = {
  content: "Task",
  description: "Description",
  name: "Name",
  title: "Title",
  location: "Location",
  question: "Question",
  priority: "Priority",
  due_date: "Due date",
  do_date: "Do date",
  start_time: "Start time",
  end_time: "End time",
  all_day: "All day",
  is_evening: "Evening",
  is_completed: "Completed",
  completed_at: "Completed at",
  is_archived: "Archived",
  archived_at: "Archived",
  project_id: "Project",
  color: "Color",
  icon: "Icon",
  habit_type: "Type",
  frequency_count: "Frequency count",
  frequency_days: "Frequency days",
  frequency_period: "Frequency period",
  target_type: "Target type",
  target_value: "Target value",
  unit: "Unit",
  reminder_time: "Reminder time",
  reminder_days: "Reminder days",
  reminder_minutes: "Reminder",
  category: "Category",
  recurrence: "Recurrence",
  recurrence_rule: "Recurrence",
};

function getTitleField(entityType: VersionedEntityType): string {
  switch (entityType) {
    case "task":
      return "content";
    case "event":
      return "title";
    case "habit":
    case "project":
      return "name";
  }
}

function findRecordInQueryCache(
  queryClient: QueryClient,
  entityType: VersionedEntityType,
  entityId: string,
): Record<string, unknown> | null {
  for (const prefix of ENTITY_QUERY_PREFIXES[entityType]) {
    const snapshots = queryClient.getQueriesData({ queryKey: [prefix] });
    for (const [, data] of snapshots) {
      if (Array.isArray(data)) {
        const match = data.find(
          (item): item is Record<string, unknown> =>
            typeof item === "object" &&
            item !== null &&
            (item as { id?: unknown }).id === entityId,
        );
        if (match) return match;
      } else if (
        typeof data === "object" &&
        data !== null &&
        (data as { id?: unknown }).id === entityId
      ) {
        return data as Record<string, unknown>;
      }
    }
  }
  return null;
}

async function fetchRecordFromAdapter(
  entityType: VersionedEntityType,
  entityId: string,
): Promise<Record<string, unknown> | null> {
  const adapter = getDataAdapter();
  switch (entityType) {
    case "task":
      return (await adapter.tasks.getTask(entityId)) as Record<
        string,
        unknown
      > | null;
    case "habit": {
      const habits = await adapter.habits.listHabits({ includeArchived: true });
      const match = habits.find((habit) => habit.id === entityId);
      return (match as unknown as Record<string, unknown>) ?? null;
    }
    case "project":
      return (await adapter.tasks.getProject(entityId)) as Record<
        string,
        unknown
      > | null;
    case "event":
      return (await adapter.calendar.getEvent(entityId)) as Record<
        string,
        unknown
      > | null;
  }
}

/**
 * Resolves the latest server record for a Conflict copy from TanStack Query
 * cache first, falling back to an on-demand DataAdapter fetch.
 */
export async function resolveServerRecord(
  queryClient: QueryClient,
  copy: ConflictCopy,
  options?: { forceFetch?: boolean },
): Promise<ResolvedServerRecord> {
  try {
    const cached = options?.forceFetch
      ? null
      : findRecordInQueryCache(queryClient, copy.entityType, copy.entityId);
    const record =
      cached ?? (await fetchRecordFromAdapter(copy.entityType, copy.entityId));

    if (!record) {
      return { status: "deleted" };
    }

    if (
      copy.entityType === "event" &&
      record.is_archived === true &&
      copy.losingPatch.is_archived !== false
    ) {
      return { status: "deleted" };
    }

    const titleField = getTitleField(copy.entityType);
    const rawTitle = record[titleField];
    const title = isUnreadable(record as MaybeUnreadable, titleField)
      ? copy.displayTitle || "Can't be read"
      : typeof rawTitle === "string" && rawTitle.trim().length > 0
        ? rawTitle.trim()
        : copy.displayTitle;

    return {
      status: "found",
      record,
      version: typeof record.version === "number" ? record.version : null,
      title,
    };
  } catch (error) {
    return {
      status: "error",
      error,
      message:
        error instanceof Error
          ? error.message
          : "Failed to load latest server version",
    };
  }
}

function formatFieldLabel(field: string): string {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  const spaced = field.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatFieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "None";
  }
  if (field === "priority" && typeof value === "number") {
    return `P${value}`;
  }
  if (field === "is_completed" && typeof value === "boolean") {
    return value ? "Completed" : "Incomplete";
  }
  if (field === "is_archived" && typeof value === "boolean") {
    return value ? "Archived" : "Active";
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Builds human-readable field diffs restricted to keys present in `losingPatch`.
 */
export function buildConflictFieldDiffs(
  copy: ConflictCopy,
  serverRow: Record<string, unknown> | null,
): ConflictFieldDiff[] {
  return Object.entries(copy.losingPatch).map(([field, yoursRaw]) => {
    const serverValue =
      serverRow === null
        ? "—"
        : isUnreadable(serverRow as MaybeUnreadable, field)
          ? "Can't be read"
          : formatFieldValue(field, serverRow[field]);

    return {
      field,
      label: formatFieldLabel(field),
      serverValue,
      yoursValue: formatFieldValue(field, yoursRaw),
      isTextField: TEXT_FIELDS.has(field),
    };
  });
}

/**
 * Formats losing text fields (or all changed fields if no text field changed)
 * as plain text for clipboard recovery.
 */
export function formatConflictTextForClipboard(copy: ConflictCopy): string {
  const diffs = buildConflictFieldDiffs(copy, null);
  const textDiffs = diffs.filter(
    (diff) =>
      diff.isTextField && typeof copy.losingPatch[diff.field] === "string",
  );

  if (textDiffs.length === 1) {
    return String(copy.losingPatch[textDiffs[0].field]);
  }
  if (textDiffs.length > 1) {
    return textDiffs
      .map((diff) => `${diff.label}: ${String(copy.losingPatch[diff.field])}`)
      .join("\n");
  }
  return diffs.map((diff) => `${diff.label}: ${diff.yoursValue}`).join("\n");
}

async function replayMutation(
  queryClient: QueryClient,
  copy: ConflictCopy,
  serverVersion: number | null,
): Promise<void> {
  const expectedVersion = serverVersion ?? undefined;

  switch (copy.entityType) {
    case "task": {
      if (copy.includesToggle) {
        const isCompleted = Boolean(copy.losingPatch.is_completed);
        const {
          is_completed: _isCompleted,
          completed_at: _completedAt,
          ...fieldPatch
        } = copy.losingPatch;

        if (Object.keys(fieldPatch).length > 0) {
          const updatedTask = await taskMutations.update({
            ...(fieldPatch as Omit<UpdateTaskInput, "id" | "expectedVersion">),
            id: copy.entityId,
            expectedVersion,
          });
          const nextVersion =
            typeof updatedTask.version === "number"
              ? updatedTask.version
              : null;
          await conflictCopyStore.narrow(
            "task",
            copy.entityId,
            { is_completed: isCompleted },
            nextVersion,
          );
          invalidateEntityQueries(queryClient, "task");
          await taskMutations.toggle({
            id: copy.entityId,
            is_completed: isCompleted,
            expectedVersion: nextVersion ?? undefined,
          });
          return;
        }

        await taskMutations.toggle({
          id: copy.entityId,
          is_completed: isCompleted,
          expectedVersion,
        });
        return;
      }

      await taskMutations.update({
        ...(copy.losingPatch as Omit<
          UpdateTaskInput,
          "id" | "expectedVersion"
        >),
        id: copy.entityId,
        expectedVersion,
      });
      return;
    }

    case "habit": {
      await habitMutations.update({
        ...(copy.losingPatch as Omit<
          UpdateHabitInput,
          "id" | "expectedVersion"
        >),
        id: copy.entityId,
        expectedVersion,
      });
      return;
    }

    case "project": {
      const patchKeys = Object.keys(copy.losingPatch);
      if (patchKeys.length === 1 && copy.losingPatch.is_archived === true) {
        await projectMutations.archive({
          id: copy.entityId,
          expectedVersion,
        });
        return;
      }
      await projectMutations.update({
        ...(copy.losingPatch as Omit<
          UpdateProjectInput,
          "id" | "expectedVersion"
        >),
        id: copy.entityId,
        expectedVersion,
      });
      return;
    }

    case "event": {
      await calendarEventMutations.update({
        ...(copy.losingPatch as Omit<
          UpdateCalendarEventInput,
          "id" | "expectedVersion"
        >),
        id: copy.entityId,
        expectedVersion,
      });
      return;
    }
  }
}

/**
 * Replays a Conflict copy directly via domain mutations (bypassing guarded
 * MutationCache keys) against the latest server version.
 */
export async function applyConflictCopy(
  queryClient: QueryClient,
  copy: ConflictCopy,
  serverVersion: number | null,
): Promise<ApplyConflictResult> {
  try {
    await replayMutation(queryClient, copy, serverVersion);
    await conflictCopyStore.remove(copy.entityType, copy.entityId);
    invalidateEntityQueries(queryClient, copy.entityType);
    return { status: "applied" };
  } catch (error) {
    if (isContentKeyUnavailableError(error)) {
      return { status: "content_key_unavailable" };
    }

    if (isVersionConflictError(error)) {
      const refreshed = await resolveServerRecord(queryClient, copy, {
        forceFetch: true,
      });
      if (refreshed.status === "deleted") {
        invalidateEntityQueries(queryClient, copy.entityType);
        return { status: "deleted" };
      }

      const latestVersion =
        refreshed.status === "found"
          ? (refreshed.version ?? error.actualVersion)
          : error.actualVersion;

      const latestCopy =
        conflictCopyStore.getSnapshot().find((c) => c.key === copy.key) ?? copy;
      await conflictCopyStore.narrow(
        copy.entityType,
        copy.entityId,
        latestCopy.losingPatch,
        latestVersion,
      );
      invalidateEntityQueries(queryClient, copy.entityType);
      return { status: "conflict", actualVersion: latestVersion };
    }

    if (isRecordNotFoundError(error)) {
      invalidateEntityQueries(queryClient, copy.entityType);
      return { status: "deleted" };
    }

    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "Failed to apply changes",
    };
  }
}
