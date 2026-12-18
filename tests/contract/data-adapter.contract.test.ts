// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { openDatabase, type KagelinDatabase } from "@/server/db/connection";
import { loadOrCreateSecrets } from "@/server/auth/secrets";
import { createPushScheduler } from "@/server/scheduler/pushScheduler";
import { createSelfHostedApp } from "@/server/app";
import { createRestApiAdapter } from "@/lib/data/restApiAdapter";
import {
  RecordNotFoundError,
  VersionConflictError,
  isRecordNotFoundError,
  isVersionConflictError,
} from "@/lib/data/errors";
import type { DataAdapter } from "@/lib/data/types";

const VERSIONED_TABLES = new Set([
  "projects",
  "tasks",
  "habits",
  "calendar_events",
]);

// Lightweight in-memory Supabase query-contract mock for parity testing
const mockTables = new Map<string, Record<string, unknown>[]>();
const mockUserId = "00000000-0000-0000-0000-000000000001";

function resetMockTables() {
  mockTables.clear();
  mockTables.set("profiles", [
    {
      id: mockUserId,
      display_name: "Owner",
      settings: {},
      timezone: "UTC",
      is_premium: false,
      is_admin: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ]);
  for (const t of [
    "projects",
    "tasks",
    "labels",
    "task_labels",
    "habits",
    "habit_entries",
    "habit_imports",
    "calendar_events",
    "external_calendars",
    "focus_logs",
    "user_timer_state",
  ]) {
    mockTables.set(t, []);
  }
}

function makeQueryBuilder(table: string) {
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  const orders: Array<{ col: string; asc: boolean }> = [];
  let rangeBounds: [number, number] | null = null;
  let limitCount: number | null = null;
  let pendingOp: "select" | "insert" | "upsert" | "update" | "delete" =
    "select";
  let payloadData: unknown = null;
  let upsertConflict: string | undefined;
  let upsertIgnoreDuplicates = false;
  let singleMode: "none" | "single" | "maybe" = "none";

  const isVisibleUnderRls = (row: Record<string, unknown>) =>
    row.user_id === undefined || row.user_id === mockUserId;

  const execute = async () => {
    const rows = mockTables.get(table) ?? [];

    if (pendingOp === "insert") {
      const items = (
        Array.isArray(payloadData) ? payloadData : [payloadData]
      ) as Record<string, unknown>[];
      const now = new Date().toISOString();
      const inserted: Record<string, unknown>[] = [];
      for (const item of items) {
        if (
          item.id !== undefined &&
          (rows.some((r) => r.id === item.id) ||
            inserted.some((r) => r.id === item.id))
        ) {
          return {
            data: null,
            error: {
              message: "duplicate key value violates unique constraint",
              code: "23505",
            },
          };
        }
        inserted.push({
          id: item.id ?? crypto.randomUUID(),
          created_at: item.created_at ?? now,
          updated_at: item.updated_at ?? now,
          ...(VERSIONED_TABLES.has(table) ? { version: 1 } : {}),
          ...item,
        });
      }
      rows.push(...inserted);
      mockTables.set(table, rows);
      const out = singleMode !== "none" ? (inserted[0] ?? null) : inserted;
      return { data: out, error: null };
    }

    if (pendingOp === "upsert") {
      const items = (
        Array.isArray(payloadData) ? payloadData : [payloadData]
      ) as Record<string, unknown>[];
      const conflictCols = (upsertConflict ?? "id")
        .split(",")
        .map((s) => s.trim());
      const now = new Date().toISOString();
      const upserted: Record<string, unknown>[] = [];
      for (const item of items) {
        const existingIdx = rows.findIndex((r) =>
          conflictCols.every((c) => r[c] === item[c]),
        );
        if (existingIdx >= 0) {
          if (upsertIgnoreDuplicates) {
            continue;
          }
          const merged = {
            ...rows[existingIdx],
            ...item,
            id: rows[existingIdx].id,
            updated_at: now,
          };
          rows[existingIdx] = merged;
          upserted.push(merged);
        } else {
          const created =
            table === "task_labels"
              ? { ...item }
              : {
                  id: item.id ?? crypto.randomUUID(),
                  created_at: item.created_at ?? now,
                  updated_at: item.updated_at ?? now,
                  ...(VERSIONED_TABLES.has(table) ? { version: 1 } : {}),
                  ...item,
                };
          rows.push(created);
          upserted.push(created);
        }
      }
      const out = singleMode !== "none" ? (upserted[0] ?? null) : upserted;
      return { data: out, error: null };
    }

    if (pendingOp === "update") {
      const updates = payloadData as Record<string, unknown>;
      const matched: Record<string, unknown>[] = [];
      for (let i = 0; i < rows.length; i++) {
        if (isVisibleUnderRls(rows[i]) && filters.every((f) => f(rows[i]))) {
          const nextVersion = VERSIONED_TABLES.has(table)
            ? typeof rows[i].version === "number"
              ? (rows[i].version as number) + 1
              : 2
            : rows[i].version;
          rows[i] = {
            ...rows[i],
            ...updates,
            ...(VERSIONED_TABLES.has(table) ? { version: nextVersion } : {}),
            updated_at: updates.updated_at ?? new Date().toISOString(),
          };
          matched.push(rows[i]);
        }
      }
      const out = singleMode !== "none" ? (matched[0] ?? null) : matched;
      return { data: out, error: null };
    }

    if (pendingOp === "delete") {
      const kept = rows.filter(
        (r) => !(isVisibleUnderRls(r) && filters.every((f) => f(r))),
      );
      mockTables.set(table, kept);
      return { data: null, error: null };
    }

    let result = rows.filter(
      (r) => isVisibleUnderRls(r) && filters.every((f) => f(r)),
    );
    for (const ord of [...orders].reverse()) {
      result = [...result].sort((a, b) => {
        const av = a[ord.col];
        const bv = b[ord.col];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        return (av < bv ? -1 : 1) * (ord.asc ? 1 : -1);
      });
    }
    const count = result.length;
    if (rangeBounds) {
      result = result.slice(rangeBounds[0], rangeBounds[1] + 1);
    } else if (limitCount !== null) {
      result = result.slice(0, limitCount);
    }
    const out = singleMode !== "none" ? (result[0] ?? null) : result;
    return { data: out, error: null, count };
  };

  const builder: Record<string, unknown> = {
    select: () => builder,
    insert: (data: unknown) => {
      pendingOp = "insert";
      payloadData = data;
      return builder;
    },
    upsert: (
      data: unknown,
      opts?: { onConflict?: string; ignoreDuplicates?: boolean },
    ) => {
      pendingOp = "upsert";
      payloadData = data;
      upsertConflict = opts?.onConflict;
      upsertIgnoreDuplicates = opts?.ignoreDuplicates === true;
      return builder;
    },
    update: (data: unknown) => {
      pendingOp = "update";
      payloadData = data;
      return builder;
    },
    delete: () => {
      pendingOp = "delete";
      return builder;
    },
    eq: (col: string, val: unknown) => {
      filters.push((r) => r[col] === val);
      return builder;
    },
    in: (col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]));
      return builder;
    },
    is: (col: string, val: unknown) => {
      filters.push((r) => (val === null ? r[col] == null : r[col] === val));
      return builder;
    },
    not: (col: string, op: string, val: unknown) => {
      if (op === "is" && val === null) {
        filters.push((r) => r[col] !== null && r[col] !== undefined);
      }
      return builder;
    },
    gte: (col: string, val: string) => {
      filters.push(
        (r) => typeof r[col] === "string" && (r[col] as string) >= val,
      );
      return builder;
    },
    lte: (col: string, val: string) => {
      filters.push(
        (r) => typeof r[col] === "string" && (r[col] as string) <= val,
      );
      return builder;
    },
    or: () => builder,
    order: (col: string, opts?: { ascending?: boolean }) => {
      orders.push({ col, asc: opts?.ascending !== false });
      return builder;
    },
    range: (from: number, to: number) => {
      rangeBounds = [from, to];
      return builder;
    },
    limit: (n: number) => {
      limitCount = n;
      return builder;
    },
    single: () => {
      singleMode = "single";
      return builder;
    },
    maybeSingle: () => {
      singleMode = "maybe";
      return builder;
    },
    then: (
      onFulfilled?: (val: unknown) => unknown,
      onRejected?: (err: unknown) => unknown,
    ) => execute().then(onFulfilled, onRejected),
  };

  return builder;
}

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => makeQueryBuilder(table),
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      if (fn === "server_now_ms") return { data: Date.now(), error: null };
      if (fn === "has_password") return { data: true, error: null };
      if (fn === "reorder_habits") {
        const updates = (args?.updates ?? []) as Array<{
          id: string;
          sort_order: number;
        }>;
        const habits = mockTables.get("habits") ?? [];
        for (const u of updates) {
          const h = habits.find((row) => row.id === u.id);
          if (h) h.sort_order = u.sort_order;
        }
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
    auth: {
      getUser: async () => ({
        data: { user: { id: mockUserId, email: "mock@test.local" } },
        error: null,
      }),
      getSession: async () => ({
        data: {
          session: { user: { id: mockUserId, email: "owner@test.local" } },
        },
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  }),
}));

import { supabaseAdapter } from "@/lib/data/supabaseAdapter";

function createCookieJarFetch(
  app: ReturnType<typeof createSelfHostedApp>,
): typeof fetch {
  let cookieHeader = "";
  return async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const headers = new Headers(init?.headers);
    if (cookieHeader) {
      headers.set("cookie", cookieHeader);
    }
    const method = (init?.method ?? "GET").toUpperCase();
    if (
      method !== "GET" &&
      method !== "HEAD" &&
      !headers.has("origin") &&
      !headers.has("referer")
    ) {
      headers.set("origin", new URL(url).origin);
    }
    const res = await app.request(url, {
      ...init,
      headers,
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const pair = setCookie.split(";")[0];
      if (pair.endsWith("=")) {
        cookieHeader = "";
      } else {
        cookieHeader = pair;
      }
    }
    return res;
  };
}

function runAdapterContractSuite(
  name: string,
  setup: () => Promise<{
    adapter: DataAdapter;
    userId: string;
    cleanup: () => Promise<void>;
  }>,
) {
  describe(`DataAdapter Contract: ${name}`, () => {
    let adapter: DataAdapter;
    let userId: string;
    let cleanup: () => Promise<void>;

    beforeEach(async () => {
      const ctx = await setup();
      adapter = ctx.adapter;
      userId = ctx.userId;
      cleanup = ctx.cleanup;
    });

    afterEach(async () => {
      await cleanup();
    });

    it("supports project, task, label, and task_labels CRUD + batching", async () => {
      const project = await adapter.tasks.createProject({
        user_id: userId,
        name: "Work",
        color: "#D0BCFF",
      });
      expect(project.name).toBe("Work");

      const task = await adapter.tasks.createTask({
        user_id: userId,
        project_id: project.id,
        content: "Ship v1",
        priority: 1,
        due_date: "2026-12-10T10:00:00.000Z",
      });
      expect(task.content).toBe("Ship v1");
      expect(task.priority).toBe(1);

      const fetched = await adapter.tasks.getTask(task.id);
      expect(fetched?.id).toBe(task.id);

      const label = await adapter.tasks.createLabel({
        user_id: userId,
        name: "urgent",
      });
      await adapter.tasks.upsertTaskLabels([
        { task_id: task.id, label_id: label.id },
      ]);
      const links = await adapter.tasks.listTaskLabels();
      expect(links).toEqual([{ task_id: task.id, label_id: label.id }]);

      const batch = await adapter.tasks.createTasks([
        { user_id: userId, content: "Batch 1", day_order: 1 },
        { user_id: userId, content: "Batch 2", day_order: 2 },
      ]);
      expect(batch).toHaveLength(2);

      await adapter.tasks.deleteTaskLabelsForTask(task.id);
      expect(await adapter.tasks.listTaskLabels()).toEqual([]);

      await adapter.tasks.deleteTask(task.id);
      expect(await adapter.tasks.getTask(task.id)).toBeNull();
    });

    it("supports habits, reorderHabits, and id-preserving habit_entries upsert", async () => {
      const h1 = await adapter.habits.createHabit({
        user_id: userId,
        name: "Read",
        sort_order: 0,
      });
      const h2 = await adapter.habits.createHabit({
        user_id: userId,
        name: "Run",
        sort_order: 1,
      });

      await adapter.habits.reorderHabits([
        { id: h1.id, sort_order: 1 },
        { id: h2.id, sort_order: 0 },
      ]);

      const ordered = await adapter.habits.listHabits({ ordered: true });
      expect(ordered.map((h) => h.id)).toEqual([h2.id, h1.id]);

      const e1 = await adapter.habits.upsertHabitEntry({
        habit_id: h1.id,
        date: "2026-12-08",
        value: 1,
      });
      const e2 = await adapter.habits.upsertHabitEntry({
        habit_id: h1.id,
        date: "2026-12-08",
        value: 2,
      });
      expect(e2.id).toBe(e1.id);
      expect(e2.value).toBe(2);

      await adapter.habits.deleteHabitEntry(h1.id, "2026-12-08");
      const entries = await adapter.habits.listHabitEntries([h1.id]);
      expect(entries).toHaveLength(0);
    });

    it("supports calendar events, calendar tasks, and external calendars", async () => {
      const ev = await adapter.calendar.createEvent({
        user_id: userId,
        title: "Standup",
        start_time: "2026-12-08T09:00:00.000Z",
        end_time: "2026-12-08T09:30:00.000Z",
        ics_uid: "uid-standup-1",
      });
      expect(ev.title).toBe("Standup");

      const events = await adapter.calendar.listEvents();
      expect(events).toHaveLength(1);

      const uids = await adapter.calendar.listIcsUids(userId);
      expect(uids).toEqual(["uid-standup-1"]);

      await adapter.calendar.deleteEvent(ev.id);
      expect(await adapter.calendar.getEvent(ev.id)).toBeNull();
    });

    it("supports focus logs, server_now_ms, and atomic claimTimerCompletion", async () => {
      expect(await adapter.focus.hasFocusLog()).toBe(false);
      await adapter.focus.createFocusLog({
        user_id: userId,
        start_time: "2026-12-08T10:00:00.000Z",
        end_time: "2026-12-08T10:25:00.000Z",
        duration_seconds: 1500,
      });
      expect(await adapter.focus.hasFocusLog()).toBe(true);

      const nowMs = await adapter.focus.getServerNowMs();
      expect(typeof nowMs).toBe("number");
      expect(nowMs!).toBeGreaterThan(1_700_000_000_000);

      const endsAt = "2026-12-08T12:00:00.000Z";
      await adapter.focus.upsertTimerState({
        user_id: userId,
        mode: "focus",
        remaining_seconds: 1500,
        is_running: true,
        ends_at: endsAt,
        updated_at: "2026-12-08T11:35:00.000Z",
      });

      const firstClaim = await adapter.focus.claimTimerCompletion(
        userId,
        endsAt,
        {
          is_running: false,
          mode: "shortBreak",
          remaining_seconds: 300,
          ends_at: null,
          updated_at: "2026-12-08T12:00:00.000Z",
        },
      );
      expect(firstClaim).toBe(true);

      const secondClaim = await adapter.focus.claimTimerCompletion(
        userId,
        endsAt,
      );
      expect(secondClaim).toBe(false);

      const state = await adapter.focus.getTimerState(userId);
      expect(state?.is_running).toBe(false);
      expect(state?.updated_at).toBe("2026-12-08T12:00:00.000Z");

      const habit = await adapter.habits.createHabit({
        name: "Meditation",
        color: "#4B6CB7",
      });
      await adapter.focus.createFocusLog({
        user_id: userId,
        habit_id: habit.id,
        start_time: "2026-12-08T13:00:00.000Z",
        end_time: "2026-12-08T13:20:00.000Z",
        duration_seconds: 1200,
      });
      const logs = await adapter.focus.listFocusLogs();
      expect(
        logs.some(
          (l) => l.habit_id === habit.id && (l.task_id ?? null) === null,
        ),
      ).toBe(true);

      await adapter.focus.upsertTimerState({
        user_id: userId,
        mode: "focus",
        remaining_seconds: 1200,
        is_running: false,
        active_task_id: null,
        active_habit_id: habit.id,
        ends_at: null,
        updated_at: "2026-12-08T13:25:00.000Z",
      });
      const habitTimerState = await adapter.focus.getTimerState(userId);
      expect(habitTimerState?.active_habit_id).toBe(habit.id);
      expect(habitTimerState?.active_task_id).toBeNull();
    });

    it("supports profile, auth session, capabilities, and WebDAV path", async () => {
      const session = await adapter.auth.getSession();
      expect(session?.user.id).toBe(userId);
      expect(await adapter.auth.hasPassword()).toBe(true);

      await adapter.profile.updateProfile(userId, {
        timezone: "America/New_York",
      });
      const profile = await adapter.profile.getProfile(userId);
      expect(profile?.timezone).toBe("America/New_York");

      const caps = await adapter.getCapabilities();
      expect(["cloud", "self-hosted"]).toContain(caps.mode);
      expect(adapter.profile.getWebDavProxyPath("backup.json")).toContain(
        "webdav/backup.json",
      );
      expect(adapter.profile.getCalDavProxyBasePath()).toMatch(/\/caldav$/);
    });

    it("supports CalDAV sync parity methods (tombstones, compare-and-clear, unlink)", async () => {
      const project = await adapter.tasks.createProject({
        user_id: userId,
        name: "CalDAV List",
        color: "#D0BCFF",
      });

      await adapter.calendar.upsertExternalCalendar({
        id: "ext-cal-caldav-1",
        user_id: userId,
        provider: "caldav",
        provider_calendar_id: "caldav-list-1",
        name: "CalDAV List",
        color: "#D0BCFF",
        sync_enabled: true,
        sync_direction: "bidirectional",
        component_type: "vtodo",
        linked_project_id: project.id,
        calendar_url: "https://dav.example/cal/list-1/",
      });
      const extCals = await adapter.calendar.listExternalCalendars();
      const extCal = extCals.find(
        (c) => c.calendar_url === "https://dav.example/cal/list-1/",
      );
      expect(extCal?.component_type).toBe("vtodo");
      expect(extCal?.linked_project_id).toBe(project.id);

      const task = await adapter.tasks.createTask({
        user_id: userId,
        project_id: project.id,
        content: "Synced task",
        remote_calendar_id: extCal!.id,
        remote_id: "https://dav.example/cal/list-1/t1.ics",
        ics_uid: "t1",
        etag: "e1",
        sync_state: "pending_update",
      });

      const byCal = await adapter.tasks.listTasksByRemoteCalendar(extCal!.id);
      expect(byCal.map((t) => t.id)).toContain(task.id);

      const cleared = await adapter.tasks.compareAndClearTaskSyncState(
        task.id,
        task.updated_at,
        { etag: "e2", sync_state: null },
      );
      expect(cleared).toBe(true);

      await adapter.tasks.enqueuePendingDeletes([
        {
          remote_calendar_id: extCal!.id,
          remote_id: "https://dav.example/cal/list-1/deleted.ics",
          etag: "e-del",
        },
      ]);
      const pending = await adapter.tasks.listPendingDeletes(extCal!.id);
      expect(pending).toHaveLength(1);
      await adapter.tasks.removePendingDelete(pending[0].id);
      expect(await adapter.tasks.listPendingDeletes(extCal!.id)).toHaveLength(
        0,
      );

      await adapter.tasks.unlinkProjectTasks(project.id);
      const unlinked = await adapter.tasks.getTask(task.id);
      expect(unlinked?.remote_calendar_id).toBeNull();
      expect(unlinked?.sync_state).toBeNull();
    });
  });
}

runAdapterContractSuite("SupabaseAdapter (query mock)", async () => {
  resetMockTables();
  return {
    adapter: supabaseAdapter,
    userId: mockUserId,
    cleanup: async () => {
      resetMockTables();
    },
  };
});

runAdapterContractSuite("RestApiAdapter (SQLite + Hono)", async () => {
  const kagelinDb: KagelinDatabase = await openDatabase({
    dbPath: ":memory:",
    skipCheckpointTimer: true,
  });
  const secrets = loadOrCreateSecrets(":memory:");
  const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
  const app = createSelfHostedApp({
    db: kagelinDb.db,
    secrets,
    pushScheduler,
    walMode: kagelinDb.walMode,
  });
  const adapter = createRestApiAdapter({
    baseUrl: "http://localhost",
    fetchImpl: createCookieJarFetch(app),
  });

  const setupRes = await adapter.auth.setupOwner!(
    "owner@test.local",
    "correct-horse-battery-staple",
  );
  if (setupRes.error) {
    throw new Error(setupRes.error.message);
  }
  const userId = (await adapter.auth.getUserId())!;

  return {
    adapter,
    userId,
    cleanup: async () => {
      kagelinDb.close();
    },
  };
});

describe("SupabaseAdapter optimistic concurrency & idempotent creates", () => {
  beforeEach(() => {
    resetMockTables();
  });

  it("exposes VersionConflictError and RecordNotFoundError with type guards", () => {
    const conflict = new VersionConflictError({
      entityType: "task",
      entityId: "t1",
      expectedVersion: 1,
      actualVersion: 3,
    });
    expect(conflict.status).toBe(412);
    expect(conflict.code).toBe("VERSION_CONFLICT");
    expect(conflict.entityType).toBe("task");
    expect(conflict.entityId).toBe("t1");
    expect(conflict.expectedVersion).toBe(1);
    expect(conflict.actualVersion).toBe(3);
    expect(isVersionConflictError(conflict)).toBe(true);
    expect(isRecordNotFoundError(conflict)).toBe(false);

    const notFound = new RecordNotFoundError({
      entityType: "habit",
      entityId: "h1",
    });
    expect(notFound.status).toBe(404);
    expect(notFound.code).toBe("NOT_FOUND");
    expect(notFound.entityType).toBe("habit");
    expect(notFound.entityId).toBe("h1");
    expect(isRecordNotFoundError(notFound)).toBe(true);
    expect(isVersionConflictError(notFound)).toBe(false);
  });

  it("enforces expectedVersion on Project, Task, Habit, and CalendarEvent updates", async () => {
    const project = await supabaseAdapter.tasks.createProject({
      user_id: mockUserId,
      name: "Work",
      color: "#D0BCFF",
    });
    expect(project.version).toBe(1);
    const updatedProject = await supabaseAdapter.tasks.updateProject(
      project.id,
      { name: "Work v2", version: 99 },
      { expectedVersion: 1 },
    );
    expect(updatedProject.version).toBe(2);

    await expect(
      supabaseAdapter.tasks.updateProject(
        project.id,
        { name: "Stale" },
        { expectedVersion: 1 },
      ),
    ).rejects.toMatchObject({
      status: 412,
      code: "VERSION_CONFLICT",
      entityType: "project",
      entityId: project.id,
      expectedVersion: 1,
      actualVersion: 2,
    });

    const task = await supabaseAdapter.tasks.createTask({
      user_id: mockUserId,
      project_id: project.id,
      content: "Task 1",
    });
    expect(task.version).toBe(1);
    const updatedTask = await supabaseAdapter.tasks.updateTask(
      task.id,
      { content: "Task 2" },
      { expectedVersion: 1 },
    );
    expect(updatedTask.version).toBe(2);
    await expect(
      supabaseAdapter.tasks.updateTask(
        task.id,
        { content: "Stale task" },
        { expectedVersion: 1 },
      ),
    ).rejects.toBeInstanceOf(VersionConflictError);

    const habit = await supabaseAdapter.habits.createHabit({
      user_id: mockUserId,
      name: "Run",
      color: "#4B6CB7",
    });
    expect(habit.version).toBe(1);
    const updatedHabit = await supabaseAdapter.habits.updateHabit(
      habit.id,
      { name: "Run 5k" },
      { expectedVersion: 1 },
    );
    expect(updatedHabit.version).toBe(2);
    await expect(
      supabaseAdapter.habits.updateHabit(
        habit.id,
        { name: "Stale habit" },
        { expectedVersion: 1 },
      ),
    ).rejects.toBeInstanceOf(VersionConflictError);

    const event = await supabaseAdapter.calendar.createEvent({
      user_id: mockUserId,
      title: "Standup",
      start_time: "2026-04-10T09:00:00.000Z",
      end_time: "2026-04-10T09:30:00.000Z",
    });
    expect(event.version).toBe(1);
    const updatedEvent = await supabaseAdapter.calendar.updateEvent(
      event.id,
      { title: "Standup v2" },
      { expectedVersion: 1 },
    );
    expect(updatedEvent.version).toBe(2);
    await expect(
      supabaseAdapter.calendar.updateEvent(
        event.id,
        { title: "Stale event" },
        { expectedVersion: 1 },
      ),
    ).rejects.toBeInstanceOf(VersionConflictError);
  });

  it("throws RecordNotFoundError (404) when expectedVersion update targets a deleted row", async () => {
    const task = await supabaseAdapter.tasks.createTask({
      user_id: mockUserId,
      content: "Soon deleted",
    });
    await supabaseAdapter.tasks.deleteTask(task.id);

    await expect(
      supabaseAdapter.tasks.updateTask(
        task.id,
        { content: "Ghost edit" },
        { expectedVersion: 1 },
      ),
    ).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
      entityType: "task",
      entityId: task.id,
    });
  });

  it("allows unconditional updates when expectedVersion is omitted and still bumps version", async () => {
    const task = await supabaseAdapter.tasks.createTask({
      user_id: mockUserId,
      content: "Initial",
    });
    const updated = await supabaseAdapter.tasks.updateTask(task.id, {
      content: "Unconditional",
    });
    expect(updated.version).toBe(2);
  });

  it("treats retried single-row creates with explicit id as idempotent without overwriting newer edits", async () => {
    const pId = "11111111-1111-4111-8111-111111111111";
    await supabaseAdapter.tasks.createProject({
      id: pId,
      user_id: mockUserId,
      name: "Original Project",
      color: "#D0BCFF",
    });
    await supabaseAdapter.tasks.updateProject(pId, { name: "Edited Project" });
    const retriedProject = await supabaseAdapter.tasks.createProject({
      id: pId,
      user_id: mockUserId,
      name: "Original Project",
      color: "#D0BCFF",
    });
    expect(retriedProject.name).toBe("Edited Project");
    expect(retriedProject.version).toBe(2);

    const tId = "22222222-2222-4222-8222-222222222222";
    await supabaseAdapter.tasks.createTask({
      id: tId,
      user_id: mockUserId,
      content: "Original Task",
    });
    await supabaseAdapter.tasks.updateTask(tId, { content: "Edited Task" });
    const retriedTask = await supabaseAdapter.tasks.createTask({
      id: tId,
      user_id: mockUserId,
      content: "Original Task",
    });
    expect(retriedTask.content).toBe("Edited Task");
    expect(retriedTask.version).toBe(2);

    const hId = "33333333-3333-4333-8333-333333333333";
    await supabaseAdapter.habits.createHabit({
      id: hId,
      user_id: mockUserId,
      name: "Original Habit",
      color: "#4B6CB7",
    });
    await supabaseAdapter.habits.updateHabit(hId, { name: "Edited Habit" });
    const retriedHabit = await supabaseAdapter.habits.createHabit({
      id: hId,
      user_id: mockUserId,
      name: "Original Habit",
      color: "#4B6CB7",
    });
    expect(retriedHabit.name).toBe("Edited Habit");
    expect(retriedHabit.version).toBe(2);

    const eId = "44444444-4444-4444-8444-444444444444";
    await supabaseAdapter.calendar.createEvent({
      id: eId,
      user_id: mockUserId,
      title: "Original Event",
      start_time: "2026-04-10T09:00:00.000Z",
      end_time: "2026-04-10T09:30:00.000Z",
    });
    await supabaseAdapter.calendar.updateEvent(eId, { title: "Edited Event" });
    const retriedEvent = await supabaseAdapter.calendar.createEvent({
      id: eId,
      user_id: mockUserId,
      title: "Original Event",
      start_time: "2026-04-10T09:00:00.000Z",
      end_time: "2026-04-10T09:30:00.000Z",
    });
    expect(retriedEvent.title).toBe("Edited Event");
    expect(retriedEvent.version).toBe(2);
  });

  it("rethrows 23505 on single-row create when colliding row is not visible under RLS", async () => {
    const foreignId = "55555555-5555-4555-8555-555555555555";
    mockTables.get("tasks")!.push({
      id: foreignId,
      user_id: "00000000-0000-0000-0000-000000000099",
      content: "Foreign",
      version: 1,
    });

    await expect(
      supabaseAdapter.tasks.createTask({
        id: foreignId,
        user_id: mockUserId,
        content: "Mine",
      }),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("handles idempotent batch createTasks with ignoreDuplicates and rejects cross-user collisions", async () => {
    const t1 = "66666666-6666-4666-8666-666666666661";
    const t2 = "66666666-6666-4666-8666-666666666662";

    await supabaseAdapter.tasks.createTask({
      id: t1,
      user_id: mockUserId,
      content: "First",
    });
    await supabaseAdapter.tasks.updateTask(t1, { content: "First edited" });

    const batch = await supabaseAdapter.tasks.createTasks([
      { id: t1, user_id: mockUserId, content: "First" },
      { id: t2, user_id: mockUserId, content: "Second" },
    ]);
    expect(batch).toHaveLength(2);
    expect(batch.find((t) => t.id === t1)?.content).toBe("First edited");
    expect(batch.find((t) => t.id === t2)?.content).toBe("Second");

    const foreignId = "77777777-7777-4777-8777-777777777777";
    mockTables.get("tasks")!.push({
      id: foreignId,
      user_id: "00000000-0000-0000-0000-000000000099",
      content: "Foreign",
      version: 1,
    });

    await expect(
      supabaseAdapter.tasks.createTasks([
        { id: foreignId, user_id: mockUserId, content: "Collision" },
      ]),
    ).rejects.toThrow();
  });
});

describe("RestApiAdapter (SQLite + Hono) optimistic concurrency & idempotent creates", () => {
  async function createRestHarness() {
    const kagelinDb: KagelinDatabase = await openDatabase({
      dbPath: ":memory:",
      skipCheckpointTimer: true,
    });
    const secrets = loadOrCreateSecrets(":memory:");
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      walMode: kagelinDb.walMode,
    });
    const jarFetch = createCookieJarFetch(app);
    const adapter = createRestApiAdapter({
      baseUrl: "http://localhost",
      fetchImpl: jarFetch,
    });
    const setupRes = await adapter.auth.setupOwner!(
      "owner@test.local",
      "correct-horse-battery-staple",
    );
    if (setupRes.error) throw setupRes.error;
    return { kagelinDb, app, jarFetch, adapter };
  }

  it("enforces expectedVersion on Project, Task, Habit, and CalendarEvent updates", async () => {
    const { kagelinDb, adapter } = await createRestHarness();
    try {
      const proj = await adapter.tasks.createProject({ name: "P1" });
      expect(proj.version).toBe(1);
      const projV2 = await adapter.tasks.updateProject(
        proj.id,
        { name: "P1-v2", version: 999 } as Partial<typeof proj>,
        { expectedVersion: 1 },
      );
      expect(projV2.version).toBe(2);
      await expect(
        adapter.tasks.updateProject(
          proj.id,
          { name: "stale" },
          { expectedVersion: 1 },
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          isVersionConflictError(err) &&
          err.expectedVersion === 1 &&
          err.actualVersion === 2,
      );

      const task = await adapter.tasks.createTask({ content: "T1" });
      expect(task.version).toBe(1);
      expect(task.postpone_count).toBe(0);
      expect(task.original_do_date).toBeNull();
      expect(task.day_part).toBeNull();
      const taskV2 = await adapter.tasks.updateTask(
        task.id,
        {
          content: "T1-v2",
          postpone_count: 1,
          original_do_date: "2026-12-16",
          day_part: "afternoon",
        },
        { expectedVersion: 1 },
      );
      expect(taskV2.version).toBe(2);
      expect(taskV2.postpone_count).toBe(1);
      expect(taskV2.original_do_date).toBe("2026-12-16");
      expect(taskV2.day_part).toBe("afternoon");
      expect(taskV2.is_evening).toBe(false);
      await expect(
        adapter.tasks.updateTask(
          task.id,
          { content: "stale" },
          { expectedVersion: 1 },
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          isVersionConflictError(err) &&
          err.expectedVersion === 1 &&
          err.actualVersion === 2,
      );

      const habit = await adapter.habits.createHabit({ name: "H1" });
      expect(habit.version).toBe(1);
      expect(habit.show_on_calendar).toBe(false);
      expect(habit.allow_focus_timer).toBe(false);
      expect(habit.default_duration_minutes).toBeNull();
      const habitV2 = await adapter.habits.updateHabit(
        habit.id,
        {
          name: "H1-v2",
          show_on_calendar: true,
          allow_focus_timer: true,
          default_duration_minutes: 45,
        },
        { expectedVersion: 1 },
      );
      expect(habitV2.version).toBe(2);
      expect(habitV2.show_on_calendar).toBe(true);
      expect(habitV2.allow_focus_timer).toBe(true);
      expect(habitV2.default_duration_minutes).toBe(45);
      await expect(
        adapter.habits.updateHabit(
          habit.id,
          { name: "stale" },
          { expectedVersion: 1 },
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          isVersionConflictError(err) &&
          err.expectedVersion === 1 &&
          err.actualVersion === 2,
      );

      const ev = await adapter.calendar.createEvent({
        title: "E1",
        start_time: "2026-12-16T10:00:00.000Z",
        end_time: "2026-12-16T11:00:00.000Z",
      });
      expect(ev.version).toBe(1);
      const evV2 = await adapter.calendar.updateEvent(
        ev.id,
        { title: "E1-v2" },
        { expectedVersion: 1 },
      );
      expect(evV2.version).toBe(2);
      await expect(
        adapter.calendar.updateEvent(
          ev.id,
          { title: "stale" },
          { expectedVersion: 1 },
        ),
      ).rejects.toSatisfy(
        (err: unknown) =>
          isVersionConflictError(err) &&
          err.expectedVersion === 1 &&
          err.actualVersion === 2,
      );
    } finally {
      kagelinDb.close();
    }
  });

  it("throws RecordNotFoundError (404) when expectedVersion update targets a deleted row and 400 on malformed If-Match", async () => {
    const { kagelinDb, jarFetch, adapter } = await createRestHarness();
    try {
      const task = await adapter.tasks.createTask({ content: "To delete" });
      await adapter.tasks.deleteTask(task.id);
      await expect(
        adapter.tasks.updateTask(
          task.id,
          { content: "nope" },
          { expectedVersion: 1 },
        ),
      ).rejects.toSatisfy((err: unknown) => isRecordNotFoundError(err));

      const badRes = await jarFetch(
        `http://localhost/api/v1/tasks/${task.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "If-Match": '"not-a-number"',
          },
          body: JSON.stringify({ content: "nope" }),
        },
      );
      expect(badRes.status).toBe(400);
    } finally {
      kagelinDb.close();
    }
  });

  it("treats retried single-row and batch creates as idempotent and returns 409 on cross-user collision", async () => {
    const { kagelinDb, jarFetch, adapter } = await createRestHarness();
    try {
      const t1 = await adapter.tasks.createTask({
        id: "idem-task-1",
        content: "Original",
        due_date: "2026-12-20T09:00:00.000Z",
      });
      await adapter.tasks.updateTask(t1.id, { content: "Edited" });

      const retried = await adapter.tasks.createTask({
        id: "idem-task-1",
        content: "Stale retry",
        due_date: "2026-12-21T09:00:00.000Z",
      });
      expect(retried.content).toBe("Edited");
      expect(retried.version).toBe(2);

      const batchRetried = await adapter.tasks.createTasks([
        { id: "idem-task-1", content: "Batch stale" },
        { id: "idem-task-2", content: "New batch task" },
      ]);
      expect(batchRetried).toHaveLength(2);
      expect(batchRetried[0].content).toBe("Edited");
      expect(batchRetried[1].content).toBe("New batch task");

      // Cross-user PK collision -> 409 Conflict
      kagelinDb.db
        .prepare(
          "INSERT INTO users (id, email, password_hash, password_salt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          "other-user",
          "other@test.local",
          "hash",
          "salt",
          "2026-01-01T00:00:00.000Z",
          "2026-01-01T00:00:00.000Z",
        );
      kagelinDb.db
        .prepare(
          "INSERT INTO tasks (id, user_id, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(
          "other-user-task",
          "other-user",
          "Secret",
          "2026-01-01T00:00:00.000Z",
          "2026-01-01T00:00:00.000Z",
        );

      const conflictRes = await jarFetch("http://localhost/api/v1/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "other-user-task", content: "Hijack" }),
      });
      expect(conflictRes.status).toBe(409);
    } finally {
      kagelinDb.close();
    }
  });

  it("enforces mutual exclusivity between task and habit on focus_logs and user_timer_state", async () => {
    const { kagelinDb, adapter } = await createRestHarness();
    const userId = (await adapter.auth.getUserId())!;
    try {
      const task = await adapter.tasks.createTask({ content: "Task A" });
      const habit = await adapter.habits.createHabit({
        name: "Habit B",
        color: "#4B6CB7",
      });

      await expect(
        adapter.focus.createFocusLog({
          user_id: userId,
          task_id: task.id,
          habit_id: habit.id,
          start_time: "2026-12-08T10:00:00.000Z",
          end_time: "2026-12-08T10:25:00.000Z",
          duration_seconds: 1500,
        }),
      ).rejects.toThrow();

      await expect(
        adapter.focus.upsertTimerState({
          user_id: userId,
          mode: "focus",
          remaining_seconds: 1500,
          is_running: false,
          active_task_id: task.id,
          active_habit_id: habit.id,
          ends_at: null,
          updated_at: "2026-12-08T10:00:00.000Z",
        }),
      ).rejects.toThrow();
    } finally {
      kagelinDb.close();
    }
  });
});
