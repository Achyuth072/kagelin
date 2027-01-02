import {
  buildCalDavObjectUrl,
  createCalDavTransport,
  type CalDavTransport,
} from "@/lib/caldav/client";
import { CalDavSyncError } from "@/lib/caldav/errors";
import { patchVTodoIcs, type VTodoPatch } from "@/lib/caldav/ics-patcher";
import { rawIcsCache } from "@/lib/caldav/raw-ics-cache";
import type { DataAdapter } from "@/lib/data/types";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { Task } from "@/lib/types/task";
import { parseVTodo, type ParsedVTodo } from "@/lib/utils/ics-parser";
import { resolveLWW } from "./conflict";
import { withCollectionLock } from "./orchestrator";
import { randomUuid } from "@/lib/utils/uuid";

export interface TaskReconcileResult {
  created: number;
  updated: number;
  deleted: number;
  pushed: number;
  quarantined: number;
  newSyncToken: string | null;
}

function toVTodoPatch(task: Task, uid: string): VTodoPatch {
  return {
    uid,
    content: task.content ?? "",
    description: task.description,
    priority: task.priority,
    dueDate: task.due_date,
    doDate: task.do_date,
    isCompleted: task.is_completed,
    completedAt: task.completed_at,
  };
}

function parsedVTodoToRow(
  parsed: ParsedVTodo,
  opts: {
    id?: string;
    userId: string;
    projectId: string;
    remoteCalendarId: string;
    remoteId: string;
    etag: string;
  },
): Record<string, unknown> {
  return {
    ...(opts.id ? { id: opts.id } : {}),
    user_id: opts.userId,
    project_id: opts.projectId,
    parent_id: null,
    content: parsed.summary || "Untitled task",
    description: parsed.description,
    priority: parsed.priority,
    due_date: parsed.dueDate,
    do_date: parsed.dtstart,
    is_completed: parsed.isCompleted,
    completed_at: parsed.completedAt,
    remote_calendar_id: opts.remoteCalendarId,
    remote_id: opts.remoteId,
    etag: opts.etag,
    ics_uid: parsed.uid,
    sync_state: parsed.hasRrule ? "readonly_recurring" : null,
  };
}

async function flushPendingDeletes(
  transport: CalDavTransport,
  adapter: DataAdapter,
  calendarId: string,
): Promise<number> {
  const pendingDeletes = await adapter.tasks.listPendingDeletes(calendarId);
  let deleted = 0;
  for (const item of pendingDeletes) {
    try {
      await transport.deleteObject(item.remote_id, item.etag ?? undefined);
    } catch (err) {
      if (!(err instanceof CalDavSyncError && err.httpStatus === 404)) {
        throw err;
      }
    }
    await adapter.tasks.removePendingDelete(item.id);
    deleted++;
  }
  return deleted;
}

export async function reconcileBoundProject(
  externalCalendar: ExternalCalendar,
  adapter: DataAdapter,
): Promise<TaskReconcileResult> {
  return withCollectionLock(externalCalendar.id, async () => {
    if (externalCalendar.component_type !== "vtodo") {
      throw new Error(
        "TaskProjectReconciler requires component_type === 'vtodo'",
      );
    }
    if (!externalCalendar.connection_id || !externalCalendar.calendar_url) {
      throw new Error(
        "TaskProjectReconciler requires connection_id and calendar_url",
      );
    }

    const calendarUrl = externalCalendar.calendar_url;
    const transport = createCalDavTransport({
      proxyBasePath: `${adapter.profile.getCalDavProxyBasePath().replace(/\/+$/, "")}/proxy`,
      connectionId: externalCalendar.connection_id,
    });

    const result: TaskReconcileResult = {
      created: 0,
      updated: 0,
      deleted: 0,
      pushed: 0,
      quarantined: 0,
      newSyncToken: externalCalendar.sync_token,
    };

    const canPush = externalCalendar.sync_direction !== "pull";

    if (canPush) {
      result.deleted += await flushPendingDeletes(
        transport,
        adapter,
        externalCalendar.id,
      );
    }

    if (!externalCalendar.linked_project_id) {
      // Bound project was deleted with remote-delete option: tombstones are flushed, remove binding.
      await adapter.calendar.deleteExternalCalendar(externalCalendar.id);
      return result;
    }

    const projectId = externalCalendar.linked_project_id;

    const localTasks = await adapter.tasks.listTasksByRemoteCalendar(
      externalCalendar.id,
    );
    const byRemoteId = new Map<string, Task>();
    const byIcsUid = new Map<string, Task>();
    for (const t of localTasks) {
      if (t.remote_id) byRemoteId.set(t.remote_id, t);
      if (t.ics_uid) byIcsUid.set(t.ics_uid, t);
    }

    let remoteObjects: Array<{ href: string; etag: string; ics: string }> = [];
    let deletedHrefs: string[] = [];
    let nextSyncToken: string | null = externalCalendar.sync_token;

    if (externalCalendar.sync_token) {
      const meta = await transport.fetchCollectionMeta(calendarUrl);
      if (
        (meta.syncToken && meta.syncToken === externalCalendar.sync_token) ||
        (meta.ctag && meta.ctag === externalCalendar.sync_token)
      ) {
        nextSyncToken = externalCalendar.sync_token;
      } else {
        const delta = await transport.syncCollection(
          calendarUrl,
          externalCalendar.sync_token,
        );
        remoteObjects = delta.items;
        deletedHrefs = [...delta.deletedHrefs];
        if (delta.fallbackUsed) {
          const presentHrefs = new Set(remoteObjects.map((o) => o.href));
          const deletedSet = new Set(deletedHrefs);
          for (const local of localTasks) {
            if (
              local.remote_id &&
              local.sync_state !== "pending_create" &&
              !presentHrefs.has(local.remote_id) &&
              !deletedSet.has(local.remote_id)
            ) {
              deletedHrefs.push(local.remote_id);
              deletedSet.add(local.remote_id);
            }
          }
        }
        nextSyncToken =
          delta.syncToken ??
          meta.syncToken ??
          meta.ctag ??
          externalCalendar.sync_token;
      }
    } else {
      const [meta, query] = await Promise.all([
        transport.fetchCollectionMeta(calendarUrl),
        transport.queryCollection(calendarUrl, "VTODO"),
      ]);
      remoteObjects = query.items;
      nextSyncToken = meta.syncToken ?? meta.ctag ?? null;
    }

    const upsertRows: Record<string, unknown>[] = [];
    for (const obj of remoteObjects) {
      const parsed = parseVTodo(obj.ics)[0];
      if (!parsed) continue;

      if (parsed.uid && obj.etag) {
        await rawIcsCache.set(parsed.uid, obj.etag, obj.ics);
      }

      const existing =
        byRemoteId.get(obj.href) ??
        (parsed.uid ? byIcsUid.get(parsed.uid) : undefined);

      if (parsed.hasRrule) {
        result.quarantined++;
      } else if (
        existing &&
        (existing.sync_state === "pending_update" ||
          existing.sync_state === "pending_create")
      ) {
        const winner = resolveLWW({
          syncState: existing.sync_state,
          localUpdatedAt: existing.updated_at,
          remoteUpdatedAt: parsed.lastModified ?? new Date(0).toISOString(),
        });
        if (winner === "local") {
          continue;
        }
      }

      if (existing) {
        result.updated++;
      } else {
        result.created++;
      }

      upsertRows.push(
        parsedVTodoToRow(parsed, {
          id: existing?.id ?? randomUuid(),
          userId: externalCalendar.user_id,
          projectId,
          remoteCalendarId: externalCalendar.id,
          remoteId: obj.href,
          etag: obj.etag,
        }),
      );
    }

    if (upsertRows.length > 0) {
      await adapter.tasks.batchUpsertSyncedTasks(upsertRows);
    }

    for (const href of deletedHrefs) {
      const existing = byRemoteId.get(href);
      if (existing && existing.sync_state !== "pending_update") {
        await adapter.tasks.deleteTask(existing.id);
        result.deleted++;
      }
    }

    const pendingTasks = canPush
      ? await adapter.tasks.listPendingTasks(externalCalendar.id)
      : [];
    for (const task of pendingTasks) {
      if (task.parent_id !== null) continue;
      if (task.sync_state === "readonly_recurring") continue;
      if (task.unreadable) continue;

      const icsUid = task.ics_uid ?? task.id;

      if (task.sync_state === "pending_create") {
        const targetUrl = buildCalDavObjectUrl(calendarUrl, icsUid);
        const ics = patchVTodoIcs(null, toVTodoPatch(task, icsUid));
        let etag = "";
        try {
          const putRes = await transport.putObject(targetUrl, ics, {
            ifNoneMatch: "*",
          });
          etag = putRes.etag;
        } catch (err) {
          if (err instanceof CalDavSyncError && err.httpStatus === 412) {
            const existing = await transport.getObject(targetUrl);
            etag = existing.etag;
          } else {
            throw err;
          }
        }
        if (etag) {
          await rawIcsCache.set(icsUid, etag, ics);
        }
        await adapter.tasks.compareAndClearTaskSyncState(
          task.id,
          task.updated_at,
          {
            remote_id: targetUrl,
            etag,
            sync_state: null,
          },
        );
        result.pushed++;
        continue;
      }

      if (task.sync_state === "pending_update" && task.remote_id) {
        let baseIcs = task.etag
          ? await rawIcsCache.get(icsUid, task.etag)
          : null;
        if (!baseIcs) {
          const fetched = await transport.getObject(task.remote_id);
          baseIcs = fetched.ics;
        }
        const patchedIcs = patchVTodoIcs(baseIcs, toVTodoPatch(task, icsUid));

        try {
          const putRes = await transport.putObject(
            task.remote_id,
            patchedIcs,
            task.etag ? { ifMatch: task.etag } : undefined,
          );
          if (putRes.etag) {
            await rawIcsCache.set(icsUid, putRes.etag, patchedIcs);
          }
          await adapter.tasks.compareAndClearTaskSyncState(
            task.id,
            task.updated_at,
            {
              etag: putRes.etag,
              sync_state: null,
            },
          );
          result.pushed++;
        } catch (err) {
          if (!(err instanceof CalDavSyncError && err.httpStatus === 412)) {
            throw err;
          }

          let fresh: { ics: string; etag: string };
          try {
            fresh = await transport.getObject(task.remote_id);
          } catch (getErr) {
            if (
              getErr instanceof CalDavSyncError &&
              getErr.httpStatus === 404
            ) {
              await adapter.tasks.deleteTask(task.id);
              result.deleted++;
              continue;
            }
            throw getErr;
          }

          const freshParsed = parseVTodo(fresh.ics)[0];
          const winner = resolveLWW({
            syncState: "pending_update",
            localUpdatedAt: task.updated_at,
            remoteUpdatedAt:
              freshParsed?.lastModified ?? new Date(0).toISOString(),
          });

          if (winner === "local") {
            const rePatched = patchVTodoIcs(
              fresh.ics,
              toVTodoPatch(task, icsUid),
            );
            const retryRes = await transport.putObject(
              task.remote_id,
              rePatched,
              fresh.etag ? { ifMatch: fresh.etag } : undefined,
            );
            if (retryRes.etag) {
              await rawIcsCache.set(icsUid, retryRes.etag, rePatched);
            }
            await adapter.tasks.compareAndClearTaskSyncState(
              task.id,
              task.updated_at,
              {
                etag: retryRes.etag,
                sync_state: null,
              },
            );
            result.pushed++;
          } else if (freshParsed) {
            await adapter.tasks.batchUpsertSyncedTasks([
              parsedVTodoToRow(freshParsed, {
                id: task.id,
                userId: externalCalendar.user_id,
                projectId,
                remoteCalendarId: externalCalendar.id,
                remoteId: task.remote_id,
                etag: fresh.etag,
              }),
            ]);
            result.updated++;
          }
        }
      }
    }

    result.newSyncToken = nextSyncToken;
    await adapter.calendar.updateExternalCalendar(externalCalendar.id, {
      sync_token: nextSyncToken ?? undefined,
      last_sync_at: new Date().toISOString(),
      sync_status: "success",
      sync_error: null,
    });

    return result;
  });
}
