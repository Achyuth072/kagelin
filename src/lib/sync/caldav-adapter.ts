/**
 * CalDAV Sync Adapter
 * Implements SyncAdapter for CalDAV-compatible providers (caldav, icloud, fastmail, nextcloud)
 * using the typed CalDAV BFF proxy transport and Fetch-Patch-Put ICS engine.
 */

import {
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

function buildObjectUrl(calendarUrl: string, icsUid: string): string {
  const base = calendarUrl.endsWith("/") ? calendarUrl : `${calendarUrl}/`;
  return `${base}${encodeURIComponent(icsUid)}.ics`;
}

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

export class CalDAVAdapter implements SyncAdapter {
  readonly provider: CalendarProvider = "caldav";

  private transport: CalDavTransport | null = null;
  private externalCalendar: ExternalCalendar | null = null;

  async initialize(config: SyncAdapterConfig): Promise<void> {
    const { externalCalendar } = config;
    if (!externalCalendar.connection_id) {
      throw new Error(
        "CalDAV adapter requires connection_id on externalCalendar",
      );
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
      });
    }

    return {
      events,
      syncToken: meta.syncToken ?? meta.ctag ?? "",
    };
  }

  async incrementalSync(syncToken: string): Promise<SyncDelta> {
    const { transport, calendarUrl } = this.requireInitialized();
    const result = await transport.syncCollection(calendarUrl, syncToken);

    const created: RemoteEvent[] = [];
    for (const obj of result.items) {
      const parsed = parseICS(obj.ics);
      const uid = parsed.events[0]?.ics_uid;
      if (uid && obj.etag) {
        await rawIcsCache.set(uid, obj.etag, obj.ics);
      }
      created.push({
        remoteId: obj.href,
        etag: obj.etag,
        data: obj.ics,
      });
    }

    return {
      created,
      updated: [],
      deleted: result.deletedHrefs,
      newSyncToken: result.syncToken ?? syncToken,
    };
  }

  async pushEvent(
    event: CalendarEvent,
  ): Promise<{ remoteId: string; etag: string }> {
    const { transport, calendarUrl } = this.requireInitialized();
    const icsUid = event.ics_uid ?? event.id;
    const targetUrl = buildObjectUrl(calendarUrl, icsUid);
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
  ): Promise<{ etag: string }> {
    const { transport } = this.requireInitialized();
    const icsUid = event.ics_uid ?? event.id;
    let baseIcs = event.etag ? await rawIcsCache.get(icsUid, event.etag) : null;

    if (!baseIcs) {
      const fetched = await transport.getObject(remoteId);
      baseIcs = fetched.ics;
    }

    const patchedIcs = patchVEventIcs(baseIcs, toVEventPatch(event));
    const res = await transport.putObject(
      remoteId,
      patchedIcs,
      event.etag ? { ifMatch: event.etag } : undefined,
    );
    if (res.etag) {
      await rawIcsCache.set(icsUid, res.etag, patchedIcs);
    }
    return { etag: res.etag };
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
