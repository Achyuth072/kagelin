import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { Task } from "@/lib/types/task";

const mockNotifyLocalEdit = vi.fn();
vi.mock("@/lib/sync/sync-scheduler", () => ({
  notifyLocalEdit: () => mockNotifyLocalEdit(),
}));

const mockAdapter = {
  auth: {
    getUserId: vi.fn().mockResolvedValue("user-1"),
  },
  calendar: {
    listExternalCalendars: vi.fn<() => Promise<ExternalCalendar[]>>(),
    deleteExternalCalendar: vi.fn<(id: string) => Promise<void>>(),
  },
  tasks: {
    getMaxDayOrder: vi.fn().mockResolvedValue(0),
    getTask: vi.fn<(id: string) => Promise<Task | null>>(),
    listTasks: vi.fn<() => Promise<Task[]>>(),
    listSubtasks: vi.fn().mockResolvedValue([]),
    listTasksByRemoteCalendar: vi.fn<() => Promise<Task[]>>(),
    createTask: vi.fn(),
    createTasks: vi.fn(),
    updateTask: vi.fn(),
    updateTasks: vi.fn(),
    deleteTask: vi.fn(),
    deleteTasks: vi.fn(),
    deleteTasksForProject: vi.fn(),
    deleteProject: vi.fn(),
    deleteCompletedTasks: vi.fn(),
    enqueuePendingDeletes: vi.fn(),
    unlinkProjectTasks: vi.fn(),
  },
};

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => mockAdapter,
}));

import { taskMutations } from "@/lib/mutations/task";
import { projectMutations } from "@/lib/mutations/project";

function makeBoundCal(id: string, projectId: string): ExternalCalendar {
  return {
    id,
    user_id: "user-1",
    provider: "caldav",
    name: "Tasks",
    color: "#4B6CB7",
    server_url: null,
    calendar_url: `https://dav.example.com/${id}/`,
    principal_url: null,
    username: null,
    oauth_provider_token_id: null,
    remote_calendar_id: `https://dav.example.com/${id}/`,
    connection_id: "conn-1",
    component_type: "vtodo",
    linked_project_id: projectId,
    sync_token: null,
    last_sync_at: null,
    sync_status: "success",
    sync_error: null,
    sync_enabled: true,
    sync_direction: "bidirectional",
    is_premium_provider: false,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: "proj-a",
    parent_id: null,
    content: "Buy milk",
    description: null,
    priority: 4,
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
    remote_calendar_id: "cal-a",
    remote_id: "https://dav.example.com/cal-a/uid-1.ics",
    etag: '"etag-1"',
    ics_uid: "uid-1",
    sync_state: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("CalDAV task & project mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdapter.calendar.listExternalCalendars.mockResolvedValue([
      makeBoundCal("cal-a", "proj-a"),
      makeBoundCal("cal-b", "proj-b"),
    ]);
    mockAdapter.tasks.createTasks.mockImplementation(async (rows) => rows);
    mockAdapter.tasks.updateTask.mockImplementation(async (id, updates) => ({
      ...makeTask({ id }),
      ...updates,
    }));
  });

  it("marks new top-level task in a bound Project as pending_create and notifies sync", async () => {
    await taskMutations.create({
      content: "Synced task",
      project_id: "proj-a",
    });

    expect(mockAdapter.tasks.createTasks).toHaveBeenCalledWith([
      expect.objectContaining({
        project_id: "proj-a",
        remote_calendar_id: "cal-a",
        sync_state: "pending_create",
        ics_uid: expect.any(String),
      }),
    ]);
    expect(mockNotifyLocalEdit).toHaveBeenCalledTimes(1);
  });

  it("does not mark Steps (parent_id set) in a bound Project for CalDAV sync", async () => {
    await taskMutations.create({
      content: "Step 1",
      project_id: "proj-a",
      parent_id: "task-1",
    });

    const row = mockAdapter.tasks.createTasks.mock.calls[0][0][0];
    expect(row.sync_state).toBeUndefined();
    expect(row.remote_calendar_id).toBeUndefined();
    expect(mockNotifyLocalEdit).not.toHaveBeenCalled();
  });

  it("transitions synced task on update and preserves pending_create & readonly_recurring", async () => {
    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ sync_state: null }),
    );
    await taskMutations.update({ id: "task-1", content: "Updated" });
    expect(mockAdapter.tasks.updateTask).toHaveBeenLastCalledWith(
      "task-1",
      expect.objectContaining({
        content: "Updated",
        sync_state: "pending_update",
      }),
    );

    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ sync_state: "pending_create", remote_id: null }),
    );
    await taskMutations.update({ id: "task-1", content: "Updated again" });
    expect(mockAdapter.tasks.updateTask).toHaveBeenLastCalledWith(
      "task-1",
      expect.objectContaining({
        sync_state: "pending_create",
      }),
    );

    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ sync_state: "readonly_recurring" }),
    );
    await taskMutations.update({ id: "task-1", content: "Ignored" });
    expect(mockAdapter.tasks.updateTask).toHaveBeenLastCalledWith(
      "task-1",
      expect.objectContaining({
        sync_state: "readonly_recurring",
      }),
    );

    expect(mockNotifyLocalEdit).toHaveBeenCalledTimes(2);
  });

  it("handles cross-Project move from bound A to unbound B by enqueuing tombstone and clearing sync fields", async () => {
    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ project_id: "proj-a", remote_calendar_id: "cal-a" }),
    );

    await taskMutations.update({ id: "task-1", project_id: "proj-unbound" });

    expect(mockAdapter.tasks.enqueuePendingDeletes).toHaveBeenCalledWith([
      {
        remote_calendar_id: "cal-a",
        remote_id: "https://dav.example.com/cal-a/uid-1.ics",
        etag: '"etag-1"',
      },
    ]);
    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledWith(
      "task-1",
      expect.objectContaining({
        project_id: "proj-unbound",
        remote_calendar_id: null,
        remote_id: null,
        etag: null,
        ics_uid: null,
        sync_state: null,
      }),
    );
    expect(mockNotifyLocalEdit).toHaveBeenCalledTimes(1);
  });

  it("handles cross-Project move from bound A to bound B by enqueuing tombstone for A and pending_create for B", async () => {
    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ project_id: "proj-a", remote_calendar_id: "cal-a" }),
    );

    await taskMutations.update({ id: "task-1", project_id: "proj-b" });

    expect(mockAdapter.tasks.enqueuePendingDeletes).toHaveBeenCalledWith([
      {
        remote_calendar_id: "cal-a",
        remote_id: "https://dav.example.com/cal-a/uid-1.ics",
        etag: '"etag-1"',
      },
    ]);
    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledWith(
      "task-1",
      expect.objectContaining({
        project_id: "proj-b",
        remote_calendar_id: "cal-b",
        remote_id: null,
        etag: null,
        ics_uid: expect.any(String),
        sync_state: "pending_create",
      }),
    );
    expect(mockNotifyLocalEdit).toHaveBeenCalledTimes(1);
  });

  it("enqueues tombstone when deleting a synced task with remote_id, skips when pending_create", async () => {
    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ sync_state: null }),
    );
    await taskMutations.delete("task-1");
    expect(mockAdapter.tasks.enqueuePendingDeletes).toHaveBeenCalledWith([
      {
        remote_calendar_id: "cal-a",
        remote_id: "https://dav.example.com/cal-a/uid-1.ics",
        etag: '"etag-1"',
      },
    ]);
    expect(mockAdapter.tasks.deleteTask).toHaveBeenCalledWith("task-1");
    expect(mockNotifyLocalEdit).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    mockAdapter.tasks.getTask.mockResolvedValueOnce(
      makeTask({ sync_state: "pending_create", remote_id: null }),
    );
    await taskMutations.delete("task-1");
    expect(mockAdapter.tasks.enqueuePendingDeletes).not.toHaveBeenCalled();
    expect(mockAdapter.tasks.deleteTask).toHaveBeenCalledWith("task-1");
  });

  it("unlinks a bound project cleanly and deletes remote tasks when requested", async () => {
    await projectMutations.unlink("proj-a");
    expect(mockAdapter.tasks.unlinkProjectTasks).toHaveBeenCalledWith("proj-a");
    expect(mockAdapter.calendar.deleteExternalCalendar).toHaveBeenCalledWith(
      "cal-a",
    );

    vi.clearAllMocks();
    mockAdapter.calendar.listExternalCalendars.mockResolvedValue([
      makeBoundCal("cal-a", "proj-a"),
    ]);
    mockAdapter.tasks.listTasksByRemoteCalendar.mockResolvedValue([
      makeTask({ id: "t-1", remote_id: "r-1", etag: '"e1"' }),
      makeTask({ id: "t-2", remote_id: null, sync_state: "pending_create" }),
    ]);

    await projectMutations.deleteWithRemoteTasks("proj-a");
    expect(mockAdapter.tasks.enqueuePendingDeletes).toHaveBeenCalledWith([
      { remote_calendar_id: "cal-a", remote_id: "r-1", etag: '"e1"' },
    ]);
    expect(mockAdapter.tasks.deleteTasksForProject).toHaveBeenCalledWith(
      "proj-a",
    );
    expect(mockAdapter.tasks.deleteProject).toHaveBeenCalledWith("proj-a");
    expect(mockNotifyLocalEdit).toHaveBeenCalledTimes(1);
  });
});
