import { MutationCache, type QueryClient } from "@tanstack/react-query";
import {
  isRecordNotFoundError,
  isVersionConflictError,
  type VersionedEntityType,
} from "@/lib/data/errors";
import { notify, type NotifyAction } from "@/lib/notify";
import {
  conflictCopyStore,
  VERSIONED_ENTITY_META,
} from "@/lib/sync/conflict-copies";
import {
  applyRollback,
  rebasePendingRollbackFields,
  ROLLBACK_MUTATION_KEYS,
  type RollbackDescriptor,
} from "@/lib/sync/mutation-rollback";
import { handleMutationError } from "@/lib/utils/mutation-error";
import { useUiStore } from "@/lib/store/uiStore";

const TOAST_DEDUPE_WINDOW_MS = 3000;

const GUARDED_UPDATE_KEY_ENTITY: Record<string, VersionedEntityType> = {
  updateTask: "task",
  toggleTask: "task",
  updateHabit: "habit",
  updateProject: "project",
  archiveProject: "project",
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
  let maxVersion: number | undefined;
  for (const [, list] of snapshots) {
    const found = list?.find((item) => item.id === id);
    if (found && typeof found.version === "number") {
      if (maxVersion === undefined || found.version > maxVersion) {
        maxVersion = found.version;
      }
    }
  }
  return maxVersion;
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

function extractTitleFromRecord(
  entityType: VersionedEntityType,
  record: Record<string, unknown>,
): string | null {
  const raw = record[VERSIONED_ENTITY_META[entityType].titleField];
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
}

export function findVersionedRecordInQueryCache(
  queryClient: QueryClient,
  entityType: VersionedEntityType,
  entityId: string,
): Record<string, unknown> | null {
  for (const prefix of VERSIONED_ENTITY_META[entityType].queryPrefixes) {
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

function extractLosingPatch(
  keyName: string | undefined,
  variables: unknown,
): { losingPatch: Record<string, unknown>; includesToggle: boolean } {
  if (keyName === "archiveProject") {
    return { losingPatch: { is_archived: true }, includesToggle: false };
  }
  if (typeof variables !== "object" || variables === null) {
    return { losingPatch: {}, includesToggle: false };
  }
  const {
    id: _id,
    expectedVersion: _expectedVersion,
    _clientId: _clientId,
    ...rest
  } = variables as Record<string, unknown>;
  const losingPatch: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(rest)) {
    if (value !== undefined) {
      losingPatch[field] = value;
    }
  }
  return {
    losingPatch,
    includesToggle: keyName === "toggleTask",
  };
}

function resolveDisplayTitle(
  queryClient: QueryClient,
  entityType: VersionedEntityType,
  entityId: string,
  losingPatch: Record<string, unknown>,
): string {
  const fromPatch = extractTitleFromRecord(entityType, losingPatch);
  if (fromPatch) return fromPatch;

  const cached = findVersionedRecordInQueryCache(
    queryClient,
    entityType,
    entityId,
  );
  if (cached) {
    const title = extractTitleFromRecord(entityType, cached);
    if (title) return title;
  }

  return VERSIONED_ENTITY_META[entityType].label;
}

export function createAppMutationCache(
  getQueryClient: () => QueryClient,
): MutationCache {
  const recentToasts = new Map<string, number>();

  const shouldEmitToast = (dedupeKey: string): boolean => {
    const now = Date.now();
    const lastShown = recentToasts.get(dedupeKey);
    if (lastShown !== undefined && now - lastShown < TOAST_DEDUPE_WINDOW_MS) {
      return false;
    }
    recentToasts.set(dedupeKey, now);
    return true;
  };

  const emitDeduplicatedWarning = (
    dedupeKey: string,
    message: string,
    action?: NotifyAction,
  ) => {
    if (!shouldEmitToast(dedupeKey)) return;
    notify.warning(
      message,
      action ? { id: dedupeKey, action } : { id: dedupeKey },
    );
  };

  const cache = new MutationCache({
    onSuccess: (data, variables, _context, mutation) => {
      const keyName = getMutationKeyName(mutation.options.mutationKey);
      if (!keyName) return;

      const entityType = GUARDED_UPDATE_KEY_ENTITY[keyName];
      if (!entityType) return;

      const { entityId, version: returnedVersion } = extractReturnedRowMeta(
        keyName,
        data,
        variables,
      );
      if (!entityId || typeof returnedVersion !== "number") return;

      const prevVersion =
        typeof (variables as { expectedVersion?: unknown } | null)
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
        if (
          !pendingKey ||
          GUARDED_UPDATE_KEY_ENTITY[pendingKey] !== entityType
        ) {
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

    onError: (error, variables, context, mutation) => {
      const queryClient = getQueryClient();
      const keyName = getMutationKeyName(mutation.options.mutationKey);
      const rollback = (
        context as { rollback?: RollbackDescriptor } | undefined
      )?.rollback;

      const runRollback = () => {
        if (!rollback) return;
        applyRollback(queryClient, rollback);
        rebasePendingRollbackFields(cache, mutation, rollback);
      };

      if (isVersionConflictError(error)) {
        const { losingPatch, includesToggle } = extractLosingPatch(
          keyName,
          variables,
        );
        const displayTitle = resolveDisplayTitle(
          queryClient,
          error.entityType,
          error.entityId,
          losingPatch,
        );

        void conflictCopyStore.record({
          entityType: error.entityType,
          entityId: error.entityId,
          displayTitle,
          losingPatch,
          includesToggle,
          expectedVersion: error.expectedVersion,
          actualVersion: error.actualVersion,
        });

        runRollback();
        invalidateEntityQueries(queryClient, error.entityType);
        emitDeduplicatedWarning(
          `concurrency:conflict:${error.entityType}:${error.entityId}`,
          "Updated on another device — showing the latest version",
          {
            label: "Review",
            onClick: () => {
              useUiStore.getState().setConflictReviewOpen(true);
            },
          },
        );
        return;
      }

      if (isRecordNotFoundError(error)) {
        runRollback();
        invalidateEntityQueries(queryClient, error.entityType);
        emitDeduplicatedWarning(
          `concurrency:not-found:${error.entityType}:${error.entityId}`,
          "Item was deleted on another device",
        );
        return;
      }

      const coveredEntity = keyName
        ? ROLLBACK_MUTATION_KEYS[keyName]
        : undefined;
      if (!coveredEntity && !rollback) return;

      runRollback();
      if (coveredEntity) {
        invalidateEntityQueries(queryClient, coveredEntity);
      }

      const message = error instanceof Error ? error.message : String(error);
      if (shouldEmitToast(`mutation-error:${message}`)) {
        handleMutationError(error);
      }
    },
  });

  return cache;
}
