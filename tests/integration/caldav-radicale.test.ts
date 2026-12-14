import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  handleCalDavConnect,
  handleCalDavUpdateCredentials,
  handleCalDavProxy,
  type CalDavCredentialRecord,
  type CalDavCredentialStore,
  type CalDavHandlerDeps,
} from "@/lib/api/handlers/caldav";
import { createCalDavTransport } from "@/lib/caldav/client";
import { CalDavSyncError } from "@/lib/caldav/errors";
import { encryptSecret } from "@/lib/crypto/server-secret";
import { reconcileBoundProject } from "@/lib/sync/task-reconciler";
import { CalDAVAdapter } from "@/lib/sync/caldav-adapter";
import type { DataAdapter } from "@/lib/data/types";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { CalDavPendingDelete, Task } from "@/lib/types/task";

const RADICALE_URL = process.env.RADICALE_TEST_URL ?? "http://127.0.0.1:5232";
const RADICALE_USER = process.env.RADICALE_TEST_USER ?? "kanso";
const RADICALE_PASS = process.env.RADICALE_TEST_PASS ?? "zen123";
const ENC_KEY_HEX =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function createInMemoryCredentialStore(): CalDavCredentialStore {
  const records = new Map<string, CalDavCredentialRecord>();
  return {
    async insertCredential(input) {
      const id = randomUUID();
      records.set(id, { id, ...input });
      return { id };
    },
    async getCredential(id, userId) {
      const rec = records.get(id);
      if (!rec || rec.user_id !== userId) return null;
      return rec;
    },
    async updateCredentialSecrets(id, userId, patch) {
      const rec = records.get(id);
      if (!rec || rec.user_id !== userId) return false;
      records.set(id, { ...rec, ...patch });
      return true;
    },
    async deleteCredential(id, userId) {
      const rec = records.get(id);
      if (!rec || rec.user_id !== userId) return false;
      records.delete(id);
      return true;
    },
  };
}

function createProxyFetch(deps: CalDavHandlerDeps) {
  return async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const match = urlStr.match(
      /^\/api(?:\/v1)?\/caldav\/proxy\/([^/]+)(\/.*)$/,
    );
    if (!match) {
      return new Response("Not found", { status: 404 });
    }
    const [, connectionId, pathSuffix] = match;
    const pathSegments = pathSuffix.split("/").filter(Boolean);
    const req = new Request(`http://localhost${urlStr}`, init);
    return handleCalDavProxy(req, connectionId, pathSegments, deps);
  };
}

describe("CalDAV live Radicale integration", () => {
  let radicaleAvailable = false;
  let store: CalDavCredentialStore;
  let deps: CalDavHandlerDeps;
  let connectionId: string;
  let collectionUrl: string;
  const createdUrls: string[] = [];

  beforeAll(async () => {
    try {
      const res = await fetch(`${RADICALE_URL}/${RADICALE_USER}/`, {
        headers: {
          Authorization: `Basic ${Buffer.from(`${RADICALE_USER}:${RADICALE_PASS}`).toString("base64")}`,
        },
        signal: AbortSignal.timeout(3000),
      });
      radicaleAvailable = res.status < 500;
    } catch {
      radicaleAvailable = false;
    }

    if (!radicaleAvailable) return;

    store = createInMemoryCredentialStore();
    deps = {
      userId: "radicale-test-user",
      encKeyHex: ENC_KEY_HEX,
      allowPrivateIps: true,
      store,
    };

    const connectReq = new Request("http://localhost/api/v1/caldav/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "caldav",
        serverUrl: RADICALE_URL,
        username: RADICALE_USER,
        password: RADICALE_PASS,
      }),
    });
    const connectRes = await handleCalDavConnect(connectReq, deps);
    expect(connectRes.status).toBe(200);
    const body = (await connectRes.json()) as {
      connectionId: string;
      collections: Array<{ url: string; componentTypes?: string[] }>;
    };
    connectionId = body.connectionId;

    // Ensure a dedicated test collection supporting both VEVENT and VTODO exists.
    const slug = `kagelin-test-${randomUUID().slice(0, 8)}`;
    collectionUrl = `${RADICALE_URL}/${RADICALE_USER}/${slug}/`;
    const mkcolRes = await fetch(collectionUrl, {
      method: "MKCOL",
      headers: {
        Authorization: `Basic ${Buffer.from(`${RADICALE_USER}:${RADICALE_PASS}`).toString("base64")}`,
        "Content-Type": "application/xml; charset=utf-8",
      },
      body: `<?xml version="1.0" encoding="utf-8"?>
<D:mkcol xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:set>
    <D:prop>
      <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
      <D:displayname>Kagelin Integration Test</D:displayname>
      <C:supported-calendar-component-set>
        <C:comp name="VEVENT"/>
        <C:comp name="VTODO"/>
      </C:supported-calendar-component-set>
    </D:prop>
  </D:set>
</D:mkcol>`,
    });
    expect([200, 201]).toContain(mkcolRes.status);
    createdUrls.push(collectionUrl);
  });

  afterAll(async () => {
    if (!radicaleAvailable) return;
    for (const url of createdUrls) {
      await fetch(url, {
        method: "DELETE",
        headers: {
          Authorization: `Basic ${Buffer.from(`${RADICALE_USER}:${RADICALE_PASS}`).toString("base64")}`,
        },
      }).catch(() => {});
    }
  });

  it("round-trips VEVENT create, pull, update, and delete against live Radicale", async () => {
    if (!radicaleAvailable) return;

    const origFetch = globalThis.fetch;
    globalThis.fetch = createProxyFetch(deps) as typeof fetch;
    try {
      const cal: ExternalCalendar = {
        id: "ext-vevent-1",
        user_id: "radicale-test-user",
        provider: "caldav",
        name: "Test Calendar",
        color: "#4B6CB7",
        server_url: RADICALE_URL,
        calendar_url: collectionUrl,
        principal_url: null,
        username: null,
        oauth_provider_token_id: null,
        remote_calendar_id: collectionUrl,
        connection_id: connectionId,
        component_type: "vevent",
        linked_project_id: null,
        sync_token: null,
        last_sync_at: null,
        sync_status: "success",
        sync_error: null,
        sync_enabled: true,
        sync_direction: "bidirectional",
        is_premium_provider: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const adapter = new CalDAVAdapter();
      await adapter.initialize({ externalCalendar: cal });

      const eventPayload = {
        id: randomUUID(),
        user_id: "radicale-test-user",
        title: "Radicale Event",
        description: "Integration check",
        location: null,
        start_time: "2026-12-15T10:00:00Z",
        end_time: "2026-12-15T11:00:00Z",
        all_day: false,
        color: "#4B6CB7",
        category: null,
        recurrence_rule: null,
        metadata: null,
        is_archived: false,
        remote_calendar_id: cal.id,
        remote_id: null,
        etag: null,
        ics_uid: randomUUID(),
        sync_state: "pending_create" as const,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const created = await adapter.pushEvent(eventPayload);
      expect(created.remoteId).toContain(collectionUrl);
      expect(created.etag).toBeTruthy();

      const full = await adapter.fullSync(30, 30);
      expect(
        full.events.some(
          (e) => adapter.parseRemoteEvent(e)?.title === "Radicale Event",
        ),
      ).toBe(true);

      const updated = await adapter.updateRemoteEvent(created.remoteId, {
        ...eventPayload,
        remote_id: created.remoteId,
        etag: created.etag,
        title: "Radicale Event Updated",
      });
      expect(updated.etag).toBeTruthy();

      await adapter.deleteRemoteEvent(created.remoteId);
      const afterDelete = await adapter.fullSync(30, 30);
      expect(
        afterDelete.events.some((e) => e.remoteId === created.remoteId),
      ).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("round-trips VTODO create, completion with VALARM preservation, RRULE quarantine, and pending delete", async () => {
    if (!radicaleAvailable) return;

    // Seed an external RRULE VTODO and a normal VTODO with VALARM directly on Radicale
    const rruleUid = `rrule-${randomUUID()}`;
    const rruleUrl = `${collectionUrl}${rruleUid}.ics`;
    await fetch(rruleUrl, {
      method: "PUT",
      headers: {
        Authorization: `Basic ${Buffer.from(`${RADICALE_USER}:${RADICALE_PASS}`).toString("base64")}`,
        "Content-Type": "text/calendar; charset=utf-8",
      },
      body: [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Test//Test//EN",
        "BEGIN:VTODO",
        `UID:${rruleUid}`,
        "SUMMARY:Recurring Remote Todo",
        "RRULE:FREQ=WEEKLY",
        "STATUS:NEEDS-ACTION",
        "END:VTODO",
        "END:VCALENDAR",
      ].join("\r\n"),
    });

    const alarmUid = `alarm-${randomUUID()}`;
    const alarmUrl = `${collectionUrl}${alarmUid}.ics`;
    await fetch(alarmUrl, {
      method: "PUT",
      headers: {
        Authorization: `Basic ${Buffer.from(`${RADICALE_USER}:${RADICALE_PASS}`).toString("base64")}`,
        "Content-Type": "text/calendar; charset=utf-8",
      },
      body: [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Test//Test//EN",
        "BEGIN:VTODO",
        `UID:${alarmUid}`,
        "SUMMARY:Todo with VALARM",
        "STATUS:NEEDS-ACTION",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:Reminder",
        "TRIGGER:-PT15M",
        "END:VALARM",
        "END:VTODO",
        "END:VCALENDAR",
      ].join("\r\n"),
    });

    const tasks = new Map<string, Task>();
    const pendingDeletes = new Map<string, CalDavPendingDelete>();
    const localUid = randomUUID();
    tasks.set("local-1", {
      id: "local-1",
      user_id: "radicale-test-user",
      project_id: "proj-1",
      parent_id: null,
      content: "Local Created Task",
      description: "Created in Kagelin",
      priority: 2,
      due_date: null,
      do_date: null,
      is_evening: false,
      is_completed: false,
      completed_at: null,
      day_order: 1,
      recurrence: null,
      recurring_series_id: null,
      google_event_id: null,
      google_etag: null,
      remote_calendar_id: "ext-vtodo-1",
      remote_id: null,
      etag: null,
      ics_uid: localUid,
      sync_state: "pending_create",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const cal: ExternalCalendar = {
      id: "ext-vtodo-1",
      user_id: "radicale-test-user",
      provider: "caldav",
      name: "Test Tasks",
      color: "#4B6CB7",
      server_url: RADICALE_URL,
      calendar_url: collectionUrl,
      principal_url: null,
      username: null,
      oauth_provider_token_id: null,
      remote_calendar_id: collectionUrl,
      connection_id: connectionId,
      component_type: "vtodo",
      linked_project_id: "proj-1",
      sync_token: null,
      last_sync_at: null,
      sync_status: "success",
      sync_error: null,
      sync_enabled: true,
      sync_direction: "bidirectional",
      is_premium_provider: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const mockDataAdapter = {
      profile: {
        getCalDavProxyBasePath: () => "/api/v1/caldav",
      },
      calendar: {
        updateExternalCalendar: vi.fn(async (_id, patch) => {
          Object.assign(cal, patch);
        }),
      },
      tasks: {
        listTasksByRemoteCalendar: async () => Array.from(tasks.values()),
        listPendingTasks: async () =>
          Array.from(tasks.values()).filter(
            (t) =>
              t.sync_state === "pending_create" ||
              t.sync_state === "pending_update",
          ),
        batchUpsertSyncedTasks: async (rows: Record<string, unknown>[]) => {
          for (const r of rows) {
            const id = (r.id as string) ?? randomUUID();
            const existing = tasks.get(id);
            tasks.set(id, {
              ...(existing ?? ({} as Task)),
              ...(r as Partial<Task>),
              id,
              updated_at: new Date().toISOString(),
            });
          }
        },
        compareAndClearTaskSyncState: async (
          id: string,
          _expected: string,
          updates: { remote_id?: string; etag?: string; sync_state: null },
        ) => {
          const existing = tasks.get(id);
          if (!existing) return false;
          tasks.set(id, { ...existing, ...updates });
          return true;
        },
        listPendingDeletes: async () => Array.from(pendingDeletes.values()),
        removePendingDelete: async (id: string) => {
          pendingDeletes.delete(id);
        },
      },
    } as unknown as DataAdapter;

    const origFetch = globalThis.fetch;
    globalThis.fetch = createProxyFetch(deps) as typeof fetch;
    try {
      const firstRun = await reconcileBoundProject(cal, mockDataAdapter);
      expect(firstRun.created).toBeGreaterThanOrEqual(2);
      expect(firstRun.pushed).toBe(1);
      expect(firstRun.quarantined).toBe(1);

      const allTasks = Array.from(tasks.values());
      const recurringTask = allTasks.find((t) => t.ics_uid === rruleUid);
      expect(recurringTask?.sync_state).toBe("readonly_recurring");

      const alarmTask = allTasks.find((t) => t.ics_uid === alarmUid);
      expect(alarmTask).toBeTruthy();

      // Complete alarmTask locally and push -> VALARM must survive on Radicale
      tasks.set(alarmTask!.id, {
        ...alarmTask!,
        is_completed: true,
        completed_at: new Date().toISOString(),
        sync_state: "pending_update",
      });

      const secondRun = await reconcileBoundProject(cal, mockDataAdapter);
      expect(secondRun.pushed).toBe(1);

      const transport = createCalDavTransport({
        proxyBasePath: "/api/v1/caldav/proxy",
        connectionId,
      });
      const fetchedAlarmObj = await transport.getObject(alarmUrl);
      expect(fetchedAlarmObj.ics).toContain("BEGIN:VALARM");
      expect(fetchedAlarmObj.ics).toContain("STATUS:COMPLETED");

      // Enqueue pending delete for local-1 and flush
      const localTask = tasks.get("local-1")!;
      tasks.delete("local-1");
      pendingDeletes.set("pd-1", {
        id: "pd-1",
        user_id: "radicale-test-user",
        remote_calendar_id: cal.id,
        remote_id: localTask.remote_id!,
        etag: localTask.etag ?? null,
        created_at: new Date().toISOString(),
      });

      const thirdRun = await reconcileBoundProject(cal, mockDataAdapter);
      expect(thirdRun.deleted).toBe(1);
      expect(pendingDeletes.size).toBe(0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("surfaces 401 AUTH_FAILED and recovers via handleCalDavUpdateCredentials", async () => {
    if (!radicaleAvailable) return;

    const badPass = await encryptSecret("wrong-password", ENC_KEY_HEX);
    await store.updateCredentialSecrets(connectionId, "radicale-test-user", {
      password_ciphertext: badPass.ciphertext,
      password_iv: badPass.iv,
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = createProxyFetch(deps) as typeof fetch;
    try {
      const transport = createCalDavTransport({
        proxyBasePath: "/api/v1/caldav/proxy",
        connectionId,
      });
      await expect(
        transport.fetchCollectionMeta(collectionUrl),
      ).rejects.toThrow(CalDavSyncError);
      try {
        await transport.fetchCollectionMeta(collectionUrl);
      } catch (err) {
        expect(err).toBeInstanceOf(CalDavSyncError);
        expect((err as CalDavSyncError).code).toBe("AUTH_FAILED");
        expect((err as CalDavSyncError).httpStatus).toBe(401);
      }
    } finally {
      globalThis.fetch = origFetch;
    }

    // Recover via PATCH /connections/:id/credentials
    const patchReq = new Request(
      `http://localhost/api/v1/caldav/connections/${connectionId}/credentials`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: RADICALE_PASS }),
      },
    );
    const patchRes = await handleCalDavUpdateCredentials(
      patchReq,
      connectionId,
      deps,
    );
    expect(patchRes.status).toBe(200);

    globalThis.fetch = createProxyFetch(deps) as typeof fetch;
    try {
      const transport = createCalDavTransport({
        proxyBasePath: "/api/v1/caldav/proxy",
        connectionId,
      });
      const meta = await transport.fetchCollectionMeta(collectionUrl);
      expect(meta).toBeTruthy();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
