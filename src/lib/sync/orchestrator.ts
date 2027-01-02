import "./register-adapters";
import { CalDavSyncError } from "@/lib/caldav/errors";
import { getDataAdapter } from "@/lib/data";
import { describeError } from "@/lib/errors/describeError";
import { isContentKeyUnavailableError } from "@/lib/supabase/wrapClient";
import type {
  ExternalCalendar,
  UpdateExternalCalendarInput,
} from "@/lib/types/external-calendar";
import {
  getAdapter,
  type SyncResult,
  type SyncAdapter,
  type SyncAdapterConfig,
  type RemoteEvent,
} from "./adapter-interface";
import { computePullMutations, type PullMutations } from "./pull-merge";
import { randomUuid } from "@/lib/utils/uuid";

function describeSyncError(e: unknown): string {
  if (isContentKeyUnavailableError(e)) {
    return "Content is locked — unlock the app to sync";
  }
  return describeError(e);
}

function recordMutationError(
  errors: string[],
  action: string,
  error: unknown,
): void {
  if (isContentKeyUnavailableError(error)) throw error;
  errors.push(`Failed to ${action}: ${describeSyncError(error)}`);
}

const memoryLocks = new Map<string, Promise<unknown>>();

export async function withCollectionLock<T>(
  calendarId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const lockName = `kagelin-sync:${calendarId}`;
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(lockName, fn);
  }
  const prev = memoryLocks.get(lockName) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.then(
    () => {
      if (memoryLocks.get(lockName) === cleanup) {
        memoryLocks.delete(lockName);
      }
    },
    () => {
      if (memoryLocks.get(lockName) === cleanup) {
        memoryLocks.delete(lockName);
      }
    },
  );
  memoryLocks.set(lockName, cleanup);
  return next;
}

export async function syncExternalCalendar(
  calendarId: string,
  config: Partial<SyncAdapterConfig> = {},
): Promise<SyncResult> {
  return withCollectionLock(calendarId, async () => {
    const dataAdapter = getDataAdapter();
    const result: SyncResult = {
      created: 0,
      updated: 0,
      archived: 0,
      pushed: 0,
      errors: [],
      newSyncToken: null,
    };

    try {
      const calendar =
        await dataAdapter.calendar.getExternalCalendar(calendarId);
      if (!calendar) {
        throw new Error(`Calendar not found: ${calendarId}`);
      }

      const adapter = getAdapter(calendar.provider);

      await adapter.initialize({
        externalCalendar: calendar,
        ...config,
      });

      await updateCalendarStatus(calendarId, { sync_status: "syncing" });

      let remoteEvents: RemoteEvent[] = [];
      let deletedRemoteIds: string[] = [];
      let newSyncToken = "";
      let fallbackUsed = false;

      if (calendar.sync_token) {
        try {
          const delta = await adapter.incrementalSync(calendar.sync_token);
          remoteEvents = [...delta.created, ...delta.updated];
          deletedRemoteIds = delta.deleted;
          newSyncToken = delta.newSyncToken;
          fallbackUsed = Boolean(delta.fallbackUsed);
        } catch (e: unknown) {
          if (e instanceof Error && e.message === "SYNC_TOKEN_EXPIRED") {
            const full = await adapter.fullSync();
            remoteEvents = full.events;
            newSyncToken = full.syncToken;
          } else {
            throw e;
          }
        }
      } else {
        const full = await adapter.fullSync();
        remoteEvents = full.events;
        newSyncToken = full.syncToken;
      }

      // Fetch all rows: computePullMutations keys by remote_id, so omitted rows would duplicate.
      const localEvents =
        await dataAdapter.calendar.listEventsByRemoteCalendar(calendarId);

      if (fallbackUsed) {
        const presentRemoteIds = new Set(remoteEvents.map((r) => r.remoteId));
        const deletedSet = new Set(deletedRemoteIds);
        for (const local of localEvents) {
          if (
            local.remote_id &&
            !local.is_archived &&
            local.sync_state !== "pending_create" &&
            !presentRemoteIds.has(local.remote_id) &&
            !deletedSet.has(local.remote_id)
          ) {
            deletedRemoteIds.push(local.remote_id);
            deletedSet.add(local.remote_id);
          }
        }
      }

      const incoming = remoteEvents
        .map((remote) => {
          const parsed = adapter.parseRemoteEvent(remote);
          if (!parsed) return null;
          return {
            remoteId: remote.remoteId,
            etag: remote.etag,
            updatedAt: remote.updatedAt ?? new Date(),
            kansoId: remote.kansoId,
            parsed,
          };
        })
        .filter((e): e is NonNullable<typeof e> => e !== null);

      const mutations = computePullMutations(
        localEvents,
        incoming,
        deletedRemoteIds,
      );

      const pullResult = await applyPullMutations(mutations, calendar);
      result.created += pullResult.created;
      result.updated += pullResult.updated;
      result.archived += pullResult.archived;
      result.errors.push(...pullResult.errors);

      if (calendar.sync_direction === "bidirectional") {
        const pushResult = await pushPendingEvents(calendar, adapter);
        result.pushed += pushResult.pushed;
        result.errors.push(...pushResult.errors);
      }

      result.newSyncToken = newSyncToken;
      await updateCalendarStatus(calendarId, {
        sync_status: result.errors.length > 0 ? "error" : "success",
        sync_error: result.errors.length > 0 ? result.errors[0] : null,
        ...(result.errors.length === 0 ? { sync_token: newSyncToken } : {}),
        last_sync_at: new Date().toISOString(),
      });
    } catch (e: unknown) {
      const descriptor = describeSyncError(e);
      result.errors.push(descriptor);
      await updateCalendarStatus(calendarId, {
        sync_status: "error",
        sync_error: descriptor,
      });
      if (
        e instanceof CalDavSyncError &&
        (e.code === "RATE_LIMITED" ||
          e.code === "SERVICE_UNAVAILABLE" ||
          e.code === "AUTH_FAILED")
      ) {
        throw e;
      }
    }

    return result;
  });
}

export async function pushPendingEvents(
  calendar: Pick<
    ExternalCalendar,
    "id" | "user_id" | "sync_direction" | "provider"
  >,
  adapter: Pick<
    SyncAdapter,
    "pushEvent" | "updateRemoteEvent" | "deleteRemoteEvent"
  >,
): Promise<Pick<SyncResult, "pushed" | "errors">> {
  const dataAdapter = getDataAdapter();
  const result = { pushed: 0, errors: [] as string[] };

  const pending = await dataAdapter.calendar.listPendingEvents(calendar.id);

  for (const event of pending) {
    try {
      if (event.sync_state === "pending_delete") {
        await adapter.deleteRemoteEvent(event.remote_id!);
        await dataAdapter.calendar.deleteEvent(event.id);
        result.pushed++;
        continue;
      }
      // Pushing would blank the remote copy; the event stays pending until it is fixed (ADR 0023).
      if (event.unreadable) continue;

      let remoteId = event.remote_id;
      let etag: string;

      if (event.sync_state === "pending_create") {
        const pushed = await adapter.pushEvent(event);
        remoteId = pushed.remoteId;
        etag = pushed.etag;
      } else {
        const updated = await adapter.updateRemoteEvent(
          event.remote_id!,
          event,
        );
        if (updated.remoteDeleted) {
          await dataAdapter.calendar.deleteEvent(event.id);
          result.pushed++;
          continue;
        }
        if (updated.remoteEvent) {
          await dataAdapter.calendar.updateEvent(event.id, {
            title: updated.remoteEvent.title,
            description: updated.remoteEvent.description ?? null,
            location: updated.remoteEvent.location ?? null,
            start_time: updated.remoteEvent.start_time,
            end_time: updated.remoteEvent.end_time,
            all_day: updated.remoteEvent.all_day ?? false,
            etag: updated.etag,
            sync_state: null,
          });
          result.pushed++;
          continue;
        }
        etag = updated.etag;
      }

      const cleared = await dataAdapter.calendar.compareAndClearEventSyncState(
        event.id,
        event.updated_at,
        {
          remote_id: remoteId ?? undefined,
          etag,
          sync_state: null,
        },
      );

      if (!cleared) {
        // Concurrent edit advanced updated_at; keep pending_update to re-push.
        await dataAdapter.calendar.updateEvent(event.id, {
          remote_id: remoteId,
          etag,
          sync_state: "pending_update",
        });
      }

      result.pushed++;
    } catch (e: unknown) {
      result.errors.push(`Failed to push ${event.id}: ${describeSyncError(e)}`);
    }
  }

  return result;
}

export async function applyPullMutations(
  mutations: PullMutations,
  calendar: Pick<ExternalCalendar, "id" | "user_id">,
): Promise<Pick<SyncResult, "created" | "updated" | "archived" | "errors">> {
  const dataAdapter = getDataAdapter();
  const result = {
    created: 0,
    updated: 0,
    archived: 0,
    errors: [] as string[],
  };

  // Dedup across user's calendars: skip existing events, but revive archived orphans from disconnects.
  if (mutations.toCreate.length > 0) {
    const remoteIds = new Set(
      mutations.toCreate
        .map((item) => item.remote_id)
        .filter((id): id is string => !!id),
    );

    let existingByRemoteId = new Map<
      string,
      { id: string; is_archived: boolean }
    >();
    if (remoteIds.size > 0) {
      const existing = await dataAdapter.calendar.listEvents();
      existingByRemoteId = new Map(
        existing
          .filter((e) => e.remote_id && remoteIds.has(e.remote_id))
          .map((e) => [e.remote_id!, { id: e.id, is_archived: e.is_archived }]),
      );
    }

    const rows: Array<Record<string, unknown>> = [];
    const revivals: Array<{
      id: string;
      item: (typeof mutations.toCreate)[number];
    }> = [];
    for (const item of mutations.toCreate) {
      const match = item.remote_id
        ? existingByRemoteId.get(item.remote_id)
        : undefined;
      if (!match) {
        rows.push({
          ...item,
          id: randomUuid(),
          user_id: calendar.user_id,
          remote_calendar_id: calendar.id,
        });
      } else if (match.is_archived) {
        revivals.push({ id: match.id, item });
      }
    }

    if (rows.length > 0) {
      try {
        await dataAdapter.calendar.batchUpsertEvents(rows);
        result.created += rows.length;
      } catch (error) {
        recordMutationError(result.errors, "batch-create events", error);
      }
    }

    await Promise.all(
      revivals.map(async ({ id, item }) => {
        try {
          await dataAdapter.calendar.updateEvent(id, {
            ...item,
            remote_calendar_id: calendar.id,
            is_archived: false,
          });
          result.created++;
        } catch (error) {
          recordMutationError(result.errors, `revive ${id}`, error);
        }
      }),
    );
  }

  await Promise.all(
    mutations.toUpdate.map(async (item) => {
      try {
        await dataAdapter.calendar.updateEvent(item.id, {
          ...item.data,
          etag: item.etag,
          ...(item.clearSyncState ? { sync_state: null } : {}),
        });
        result.updated++;
      } catch (error) {
        recordMutationError(result.errors, `update ${item.id}`, error);
      }
    }),
  );

  if (mutations.toArchive.length > 0) {
    try {
      await Promise.all(
        mutations.toArchive.map((id) =>
          dataAdapter.calendar.updateEvent(id, {
            is_archived: true,
            sync_state: null,
          }),
        ),
      );
      result.archived += mutations.toArchive.length;
    } catch (error) {
      recordMutationError(result.errors, "batch-archive events", error);
    }
  }

  if (mutations.toHardDelete.length > 0) {
    try {
      await Promise.all(
        mutations.toHardDelete.map((id) =>
          dataAdapter.calendar.deleteEvent(id),
        ),
      );
    } catch (error) {
      recordMutationError(result.errors, "batch-delete events", error);
    }
  }

  await Promise.all(
    mutations.toAdopt.map(async (item) => {
      try {
        await dataAdapter.calendar.updateEvent(item.id, {
          remote_id: item.remote_id,
          etag: item.etag,
          sync_state: null,
        });
      } catch (error) {
        recordMutationError(result.errors, `adopt ${item.id}`, error);
      }
    }),
  );

  return result;
}

async function updateCalendarStatus(
  id: string,
  updates: Partial<UpdateExternalCalendarInput>,
) {
  const dataAdapter = getDataAdapter();
  await dataAdapter.calendar.updateExternalCalendar(id, updates);
}
