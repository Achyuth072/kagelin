/**
 * CalDAV Sync Adapter
 * Implements SyncAdapter for CalDAV-compatible providers (caldav, icloud, fastmail, nextcloud)
 * using the typed CalDAV BFF proxy transport and Fetch-Patch-Put ICS engine.
 */

import {
  buildCalDavObjectUrl,
  createCalDavTransport,
  type CalDavTransport,
} from "@/lib/caldav/client";
import { CalDavSyncError } from "@/lib/caldav/errors";
import { patchVEventIcs, type VEventPatch } from "@/lib/caldav/ics-patcher";
import { rawIcsCache } from "@/lib/caldav/raw-ics-cache";
import { getDataAdapter } from "@/lib/data";
import {
  type CalendarEvent,
  type CreateCalendarEventInput,
} from "@/lib/types/calendar-event";
import type {
  CalendarProvider,
  DiscoveredCalendar,
  ExternalCalendar,
} from "@/lib/types/external-calendar";
import { parseICS } from "@/lib/utils/ics-parser";
import {
  registerAdapter,
  type RemoteEvent,
  type SyncAdapter,
  type SyncAdapterConfig,
  type SyncDelta,
} from "./adapter-interface";

import { resolveLWW } from "./conflict";

function toVEventPatch(event: CalendarEvent): VEventPatch {
  return {
    uid: event.ics_uid ?? event.id,
    title: event.title ?? "",
    description: event.description,
    location: event.location,
    startTime: event.start_time,
    endTime: event.end_time,
    allDay: event.all_day,
  };
}

export function parseIcsLastModified(ics: string): Date | undefined {
  const match = ics.match(/LAST-MODIFIED(?:;[^:\r\n]*)?:(\S+)/i);
  if (!match) return undefined;
  const parsed = new Date(
    match[1].replace(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/,
      "$1-$2-$3T$4:$5:$6$7",
    ),
  );
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export class CalDAVAdapter implements SyncAdapter {
  readonly provider: CalendarProvider = "caldav";

  private transport: CalDavTransport | null = null;
  private externalCalendar: ExternalCalendar | null = null;

  async initialize(config: SyncAdapterConfig): Promise<void> {
    const { externalCalendar } = config;
    if (!externalCalendar.connection_id) {
      throw new CalDavSyncError({
        code: "AUTH_FAILED",
        message: "CalDAV connection requires reconnecting",
      });
    }
    if (!externalCalendar.calendar_url) {
      throw new Error(
        "CalDAV adapter requires calendar_url on externalCalendar",
      );
    }

    this.externalCalendar = externalCalendar;
    const proxyBasePath = `${getDataAdapter().profile.getCalDavProxyBasePath().replace(/\/+$/, "")}/proxy`;
    this.transport = createCalDavTransport({
      proxyBasePath,
      connectionId: externalCalendar.connection_id,
    });
  }

  private requireInitialized(): {
    transport: CalDavTransport;
    calendarUrl: string;
  } {
    if (!this.transport || !this.externalCalendar?.calendar_url) {
      throw new Error("CalDAVAdapter not initialized");
    }
    return {
      transport: this.transport,
      calendarUrl: this.externalCalendar.calendar_url,
    };
  }

  async discoverCalendars(): Promise<DiscoveredCalendar[]> {
    // Discovery is performed server-side via POST /api/caldav/connect.
    return [];
  }

  async fullSync(
    pastDays: number = 90,
    futureDays: number = 365,
  ): Promise<{ events: RemoteEvent[]; syncToken: string }> {
    const { transport, calendarUrl } = this.requireInitialized();
    const now = new Date();
    const start = new Date(now.getTime() - pastDays * 86_400_000);
    const end = new Date(now.getTime() + futureDays * 86_400_000);

    const [meta, queryResult] = await Promise.all([
      transport.fetchCollectionMeta(calendarUrl),
      transport.queryCollection(calendarUrl, "VEVENT", {
        start: start.toISOString(),
        end: end.toISOString(),
      }),
    ]);

    const events: RemoteEvent[] = [];
    for (const obj of queryResult.items) {
      const parsed = parseICS(obj.ics);
      const uid = parsed.events[0]?.ics_uid;
      if (uid && obj.etag) {
        await rawIcsCache.set(uid, obj.etag, obj.ics);
      }
      events.push({
        remoteId: obj.href,
        etag: obj.etag,
        data: obj.ics,
        updatedAt: parseIcsLastModified(obj.ics),
      });
    }

    return {
      events,
      syncToken: meta.syncToken ?? meta.ctag ?? "",
    };
  }

  async incrementalSync(syncToken: string): Promise<SyncDelta> {
    const { transport, calendarUrl } = this.requireInitialized();
    const meta = await transport.fetchCollectionMeta(calendarUrl);
    if (
      (meta.syncToken && meta.syncToken === syncToken) ||
      (meta.ctag && meta.ctag === syncToken)
    ) {
      return {
        created: [],
        updated: [],
        deleted: [],
        newSyncToken: syncToken,
      };
    }

    const result = await transport.syncCollection(calendarUrl, syncToken);

    const updated: RemoteEvent[] = [];
    for (const obj of result.items) {
      const parsed = parseICS(obj.ics);
      const uid = parsed.events[0]?.ics_uid;
      if (uid && obj.etag) {
        await rawIcsCache.set(uid, obj.etag, obj.ics);
      }
      updated.push({
        remoteId: obj.href,
        etag: obj.etag,
        data: obj.ics,
        updatedAt: parseIcsLastModified(obj.ics),
      });
    }

    return {
      created: [],
      updated,
      deleted: result.deletedHrefs,
      newSyncToken:
        result.syncToken ?? meta.syncToken ?? meta.ctag ?? syncToken,
      fallbackUsed: result.fallbackUsed,
    };
  }

  async pushEvent(
    event: CalendarEvent,
  ): Promise<{ remoteId: string; etag: string }> {
    const { transport, calendarUrl } = this.requireInitialized();
    const icsUid = event.ics_uid ?? event.id;
    const targetUrl = buildCalDavObjectUrl(calendarUrl, icsUid);
    const ics = patchVEventIcs(null, toVEventPatch(event));

    try {
      const res = await transport.putObject(targetUrl, ics, {
        ifNoneMatch: "*",
      });
      if (res.etag) {
        await rawIcsCache.set(icsUid, res.etag, ics);
      }
      return { remoteId: targetUrl, etag: res.etag };
    } catch (err) {
      // Idempotent create recovery: if 412 Precondition Failed on If-None-Match: *,
      // the object was already created on a previous interrupted attempt.
      if (err instanceof CalDavSyncError && err.httpStatus === 412) {
        const existing = await transport.getObject(targetUrl);
        if (existing.etag) {
          await rawIcsCache.set(icsUid, existing.etag, existing.ics);
        }
        return { remoteId: targetUrl, etag: existing.etag };
      }
      throw err;
    }
  }

  async updateRemoteEvent(
    remoteId: string,
    event: CalendarEvent,
  ): Promise<{
    etag: string;
    remoteDeleted?: boolean;
    remoteEvent?: CreateCalendarEventInput;
  }> {
    const { transport } = this.requireInitialized();
    const icsUid = event.ics_uid ?? event.id;
    let baseIcs = event.etag ? await rawIcsCache.get(icsUid, event.etag) : null;

    if (!baseIcs) {
      try {
        const fetched = await transport.getObject(remoteId);
        baseIcs = fetched.ics;
      } catch (getErr) {
        if (
          getErr instanceof CalDavSyncError &&
          (getErr.httpStatus === 404 || getErr.code === "NOT_FOUND")
        ) {
          return { etag: "", remoteDeleted: true };
        }
        throw getErr;
      }
    }

    const patchedIcs = patchVEventIcs(baseIcs, toVEventPatch(event));
    try {
      const res = await transport.putObject(
        remoteId,
        patchedIcs,
        event.etag ? { ifMatch: event.etag } : undefined,
      );
      if (res.etag) {
        await rawIcsCache.set(icsUid, res.etag, patchedIcs);
      }
      return { etag: res.etag };
    } catch (err) {
      if (
        err instanceof CalDavSyncError &&
        err.code === "PRECONDITION_FAILED"
      ) {
        let latest: { ics: string; etag: string };
        try {
          latest = await transport.getObject(remoteId);
        } catch (getErr) {
          if (
            getErr instanceof CalDavSyncError &&
            (getErr.httpStatus === 404 || getErr.code === "NOT_FOUND")
          ) {
            return { etag: "", remoteDeleted: true };
          }
          throw getErr;
        }
        const lastModMatch = latest.ics.match(/LAST-MODIFIED:(\S+)/i);
        const remoteUpdatedAt = lastModMatch
          ? new Date(
              lastModMatch[1].replace(
                /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/,
                "$1-$2-$3T$4:$5:$6$7",
              ),
            )
          : new Date();
        const winner = resolveLWW({
          syncState: event.sync_state ?? "pending_update",
          localUpdatedAt: event.updated_at,
          remoteUpdatedAt: (Number.isNaN(remoteUpdatedAt.getTime())
            ? new Date()
            : remoteUpdatedAt
          ).toISOString(),
        });
        if (winner === "local") {
          const rePatched = patchVEventIcs(latest.ics, toVEventPatch(event));
          const retryRes = await transport.putObject(remoteId, rePatched, {
            ifMatch: latest.etag,
          });
          if (retryRes.etag) {
            await rawIcsCache.set(icsUid, retryRes.etag, rePatched);
          }
          return { etag: retryRes.etag };
        }
        if (latest.etag) {
          await rawIcsCache.set(icsUid, latest.etag, latest.ics);
        }
        const remoteEvent = parseICS(latest.ics).events[0] ?? undefined;
        return { etag: latest.etag, remoteEvent };
      }
      throw err;
    }
  }

  async deleteRemoteEvent(remoteId: string): Promise<void> {
    const { transport } = this.requireInitialized();
    await transport.deleteObject(remoteId);
  }

  parseRemoteEvent(remote: RemoteEvent): CreateCalendarEventInput | null {
    if (typeof remote.data !== "string") return null;
    const parsed = parseICS(remote.data);
    return parsed.events[0] ?? null;
  }
}

for (const provider of ["caldav", "icloud", "fastmail", "nextcloud"] as const) {
  registerAdapter(provider, () => new CalDAVAdapter());
}
