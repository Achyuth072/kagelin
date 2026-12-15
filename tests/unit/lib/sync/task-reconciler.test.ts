import { beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileBoundProject } from "@/lib/sync/task-reconciler";
import { CalDavSyncError } from "@/lib/caldav/errors";
import type { DataAdapter } from "@/lib/data/types";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { Task } from "@/lib/types/task";

const mockTransport = {
  fetchCollectionMeta: vi.fn(),
  syncCollection: vi.fn(),
  queryCollection: vi.fn(),
  getObject: vi.fn(),
  putObject: vi.fn(),
  deleteObject: vi.fn(),
};

vi.mock("@/lib/caldav/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/caldav/client")>();
  return {
    ...actual,
    createCalDavTransport: () => mockTransport,
  };
});

vi.mock("@/lib/caldav/raw-ics-cache", () => ({
  rawIcsCache: {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@/lib/caldav/ics-patcher", () => ({
  patchVTodoIcs: vi.fn().mockReturnValue("BEGIN:VCALENDAR\r\nEND:VCALENDAR"),
}));

const boundCal: ExternalCalendar = {
  id: "cal-vtodo-1",
  user_id: "user-1",
  provider: "caldav",
  name: "Tasks",
  color: "#10b981",
  server_url: "https://caldav.example.com",
  calendar_url: "https://caldav.example.com/u/tasks/",
  principal_url: null,
  username: null,
  oauth_provider_token_id: null,
  remote_calendar_id: null,
  connection_id: "conn-1",
  component_type: "vtodo",
  linked_project_id: "proj-1",
  sync_token: null,
  last_sync_at: null,
  sync_status: "pending",
  sync_error: null,
  sync_enabled: true,
  sync_direction: "bidirectional",
  is_premium_provider: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function makeAdapter(
  overrides: Partial<DataAdapter["tasks"]> = {},
): DataAdapter {
  return {
    profile: {
      getCalDavProxyBasePath: () => "/api/caldav",
    },
    calendar: {
      updateExternalCalendar: vi.fn().mockResolvedValue(undefined),
    },
    tasks: {
      listPendingDeletes: vi.fn().mockResolvedValue([]),
      removePendingDelete: vi.fn().mockResolvedValue(undefined),
      listTasksByRemoteCalendar: vi.fn().mockResolvedValue([]),
      batchUpsertSyncedTasks: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
      listPendingTasks: vi.fn().mockResolvedValue([]),
      compareAndClearTaskSyncState: vi.fn().mockResolvedValue(true),
      ...overrides,
    },
  } as unknown as DataAdapter;
}

describe("TaskProjectReconciler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("flushes caldav_pending_deletes and quarantines RRULE VTODOs", async () => {
    const adapter = makeAdapter({
      listPendingDeletes: vi.fn().mockResolvedValue([
        {
          id: "del-1",
          user_id: "user-1",
          remote_calendar_id: "cal-vtodo-1",
          remote_id: "https://caldav.example.com/u/tasks/old.ics",
          etag: '"e1"',
          created_at: "2026-05-01T00:00:00Z",
        },
      ]),
    });

    mockTransport.deleteObject.mockResolvedValueOnce(undefined);
    mockTransport.fetchCollectionMeta.mockResolvedValueOnce({
      ctag: "ctag-2",
    });
    mockTransport.queryCollection.mockResolvedValueOnce({
      items: [
        {
          href: "https://caldav.example.com/u/tasks/rec.ics",
          etag: '"e2"',
          ics: [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "BEGIN:VTODO",
            "UID:rec-1",
            "SUMMARY:Weekly review",
            "RRULE:FREQ=WEEKLY",
            "END:VTODO",
            "END:VCALENDAR",
          ].join("\r\n"),
        },
      ],
    });

    const res = await reconcileBoundProject(boundCal, adapter);
    expect(res.deleted).toBe(1);
    expect(res.quarantined).toBe(1);
    expect(adapter.tasks.removePendingDelete).toHaveBeenCalledWith("del-1");
    expect(adapter.tasks.batchUpsertSyncedTasks).toHaveBeenCalledWith([
      expect.objectContaining({
        ics_uid: "rec-1",
        sync_state: "readonly_recurring",
      }),
    ]);
  });

  it("skips local Steps (parent_id !== null) and handles 412 with resolveLWW", async () => {
    const stepTask: Task = {
      id: "step-1",
      user_id: "user-1",
      project_id: "proj-1",
      parent_id: "parent-1",
      content: "Local step",
      description: null,
      priority: 4,
      due_date: null,
      do_date: null,
      is_evening: false,
      is_completed: false,
      completed_at: null,
      day_order: 0,
      recurrence: null,
      recurring_series_id: null,
      google_event_id: null,
      google_etag: null,
      remote_calendar_id: "cal-vtodo-1",
      sync_state: "pending_create",
      created_at: "2026-05-01T00:00:00Z",
      updated_at: "2026-05-01T00:00:00Z",
    };

    const parentTask: Task = {
      ...stepTask,
      id: "task-1",
      parent_id: null,
      content: "Updated locally",
      remote_id: "https://caldav.example.com/u/tasks/t1.ics",
      etag: '"e-old"',
      ics_uid: "t1",
      sync_state: "pending_update",
      updated_at: "2026-05-02T12:00:00Z",
    };

    const adapter = makeAdapter({
      listPendingTasks: vi.fn().mockResolvedValue([stepTask, parentTask]),
    });

    mockTransport.fetchCollectionMeta.mockResolvedValueOnce({ ctag: "c1" });
    mockTransport.queryCollection.mockResolvedValueOnce({ items: [] });
    mockTransport.getObject
      .mockResolvedValueOnce({
        href: parentTask.remote_id,
        etag: '"e-old"',
        ics: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:t1\r\nSUMMARY:Old\r\nEND:VTODO\r\nEND:VCALENDAR",
      })
      .mockResolvedValueOnce({
        href: parentTask.remote_id,
        etag: '"e-fresh"',
        ics: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:t1\r\nSUMMARY:Remote\r\nLAST-MODIFIED:20260501T000000Z\r\nEND:VTODO\r\nEND:VCALENDAR",
      });

    mockTransport.putObject
      .mockRejectedValueOnce(
        new CalDavSyncError({
          code: "PRECONDITION_FAILED",
          httpStatus: 412,
          method: "PUT",
          phase: "put",
          message: "412",
        }),
      )
      .mockResolvedValueOnce({ etag: '"e-new"' });

    const res = await reconcileBoundProject(boundCal, adapter);
    expect(res.pushed).toBe(1);
    expect(adapter.tasks.compareAndClearTaskSyncState).toHaveBeenCalledWith(
      "task-1",
      "2026-05-02T12:00:00Z",
      { etag: '"e-new"', sync_state: null },
    );
  });
});
