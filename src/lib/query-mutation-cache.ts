import { MutationCache, type QueryClient } from "@tanstack/react-query";
import {
  isRecordNotFoundError,
  isVersionConflictError,
  type VersionedEntityType,
} from "@/lib/data/errors";
import { notify } from "@/lib/notify";

const TOAST_DEDUPE_WINDOW_MS = 3000;

const CREATE_KEYS = new Set([
  "createTask",
  "createHabit",
  "createProject",
  "createCalendarEvent",
]);

const MUTATION_KEY_ENTITY: Record<string, VersionedEntityType> = {
  createTask: "task",
  updateTask: "task",
  toggleTask: "task",
  createHabit: "habit",
  updateHabit: "habit",
  createProject: "project",
  updateProject: "project",
  archiveProject: "project",
  createCalendarEvent: "event",
  updateCalendarEvent: "event",
};

function getMutationKeyName(
  mutationKey: readonly unknown[] | undefined,
): string | undefined {
  return typeof mutationKey?.[0] === "string" ? mutationKey[0] : undefined;
}

function getEntityIdFromVariables(variables: unknown): string | undefined {
  if (typeof variables === "string") return variables;
  if (typeof variables !== "object" || variables === null) return undefined;
  const record = variables as { id?: unknown; _clientId?: unknown };
  if (typeof record.id === "string") return record.id;
  if (typeof record._clientId === "string") return record._clientId;
  return undefined;
}

function extractReturnedRowMeta(
  keyName: string,
  data: unknown,
  variables: unknown,
): { entityId?: string; version?: number } {
  if (keyName === "toggleTask") {
    const toggled = data as
      { task?: { id?: unknown; version?: unknown } } | undefined;
    return {
      entityId:
        typeof toggled?.task?.id === "string"
          ? toggled.task.id
          : getEntityIdFromVariables(variables),
      version:
        typeof toggled?.task?.version === "number"
          ? toggled.task.version
          : undefined,
    };
  }

  const row = data as { id?: unknown; version?: unknown } | undefined;
  return {
    entityId:
      typeof row?.id === "string"
        ? row.id
        : getEntityIdFromVariables(variables),
    version: typeof row?.version === "number" ? row.version : undefined,
  };
}

export function findCachedEntityVersion<
  T extends { id: string; version?: number },
>(
  snapshots: Array<[readonly unknown[], T[] | undefined]>,
  id: string,
): number | undefined {
  for (const [, list] of snapshots) {
    const found = list?.find((item) => item.id === id);
    if (found && typeof found.version === "number") return found.version;
  }
  return undefined;
}

export function invalidateEntityQueries(
  queryClient: QueryClient,
  entityType: VersionedEntityType,
): void {
  switch (entityType) {
    case "task":
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["task"] }),
        queryClient.invalidateQueries({ queryKey: ["subtasks"] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["goal-progress"] }),
        queryClient.invalidateQueries({ queryKey: ["heatmap-data"] }),
        queryClient.invalidateQueries({ queryKey: ["focus-tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["task-series"] }),
      ]);
      break;
    case "habit":
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["habits"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] }),
      ]);
      break;
    case "project":
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      ]);
      break;
    case "event":
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["calendar-events"] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] }),
      ]);
      break;
  }
}

export function createAppMutationCache(
  getQueryClient: () => QueryClient,
): MutationCache {
  const recentToasts = new Map<string, number>();

  const emitDeduplicatedWarning = (dedupeKey: string, message: string) => {
    const now = Date.now();
    const lastShown = recentToasts.get(dedupeKey);
    if (lastShown !== undefined && now - lastShown < TOAST_DEDUPE_WINDOW_MS) {
      return;
    }
    recentToasts.set(dedupeKey, now);
    notify.warning(message, { id: dedupeKey });
  };

  const cache = new MutationCache({
    onSuccess: (data, variables, _context, mutation) => {
      const keyName = getMutationKeyName(mutation.options.mutationKey);
      if (!keyName) return;

      const entityType = MUTATION_KEY_ENTITY[keyName];
      if (!entityType) return;

      const { entityId, version: returnedVersion } = extractReturnedRowMeta(
        keyName,
        data,
        variables,
      );
      if (!entityId || typeof returnedVersion !== "number") return;

      const prevVersion = CREATE_KEYS.has(keyName)
        ? 1
        : typeof (variables as { expectedVersion?: unknown } | null)
              ?.expectedVersion === "number"
          ? (variables as { expectedVersion: number }).expectedVersion
          : undefined;

      if (prevVersion === undefined || returnedVersion === prevVersion) return;

      // Mutate queued variables in place so both post-reload restored mutations
      // (which read state.variables) and in-session paused retryers (which
      // close over the variables object) see the rebased expectedVersion.
      for (const pending of cache.getAll()) {
        if (pending === mutation || pending.state.status !== "pending")
          continue;

        const pendingKey = getMutationKeyName(pending.options.mutationKey);
        if (!pendingKey || MUTATION_KEY_ENTITY[pendingKey] !== entityType) {
          continue;
        }

        const pendingVars = pending.state.variables;
        if (typeof pendingVars !== "object" || pendingVars === null) continue;

        if (getEntityIdFromVariables(pendingVars) !== entityId) continue;

        const varsObj = pendingVars as { expectedVersion?: unknown };
        if (varsObj.expectedVersion === prevVersion) {
          varsObj.expectedVersion = returnedVersion;
        }
      }
    },

    onError: (error) => {
      if (isVersionConflictError(error)) {
        invalidateEntityQueries(getQueryClient(), error.entityType);
        emitDeduplicatedWarning(
          `concurrency:conflict:${error.entityType}:${error.entityId}`,
          "Updated on another device — showing the latest version",
        );
        return;
      }

      if (isRecordNotFoundError(error)) {
        invalidateEntityQueries(getQueryClient(), error.entityType);
        emitDeduplicatedWarning(
          `concurrency:not-found:${error.entityType}:${error.entityId}`,
          "Item was deleted on another device",
        );
      }
    },
  });

  return cache;
}
