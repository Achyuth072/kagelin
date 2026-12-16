import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, act, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import { dehydrate, hydrate } from "@tanstack/query-core";
import QueryProvider from "@/components/QueryProvider";
import { RecordNotFoundError, VersionConflictError } from "@/lib/data/errors";
import { createAppMutationCache } from "@/lib/query-mutation-cache";
import {
  useCreateTask,
  useToggleTask,
  useUpdateTask,
} from "@/lib/hooks/useTaskMutations";
import {
  useCreateProject,
  useUpdateProject,
  useArchiveProject,
} from "@/lib/hooks/useProjectMutations";
import { useUpdateHabit } from "@/lib/hooks/useHabitMutations";
import { useUpdateCalendarEvent } from "@/lib/hooks/useCalendarEventMutations";
import { taskMutations } from "@/lib/mutations/task";
import { mockStore } from "@/lib/mock/mock-store";
import { notify } from "@/lib/notify";
import type { Task, Project } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";
import type { CalendarEvent } from "@/lib/types/calendar-event";

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockAdapter, mockNotifyWarning, mockNotifyError } = vi.hoisted(() => ({
  mockAdapter: {
    auth: {
      getUserId: vi.fn().mockResolvedValue("user-1"),
      getSession: vi.fn().mockResolvedValue({ user: { id: "user-1" } }),
    },
    tasks: {
      getTask: vi.fn(),
      getMaxDayOrder: vi.fn().mockResolvedValue(0),
      createTasks: vi.fn(),
      createTask: vi.fn(),
      updateTask: vi.fn(),
      createProject: vi.fn(),
      updateProject: vi.fn(),
      enqueuePendingDeletes: vi.fn().mockResolvedValue(undefined),
      findOpenRecurringDuplicates: vi.fn().mockResolvedValue([]),
    },
    habits: {
      updateHabit: vi.fn(),
    },
    calendar: {
      listExternalCalendars: vi.fn().mockResolvedValue([]),
      getEvent: vi.fn().mockResolvedValue(null),
      updateEvent: vi.fn(),
    },
  },
  mockNotifyWarning: vi.fn(),
  mockNotifyError: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => mockAdapter,
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: false, user: { id: "user-1" } }),
}));

vi.mock("@/lib/notify", () => ({
  notify: Object.assign(vi.fn(), {
    warning: mockNotifyWarning,
    error: mockNotifyError,
    success: vi.fn(),
    info: vi.fn(),
  }),
}));

vi.mock("@/lib/telemetry/client", () => ({
  trackTelemetry: vi.fn(),
}));

vi.mock("@/lib/telemetry/store", () => ({
  markFirstAction: vi.fn(),
}));

vi.mock("@/lib/sync/sync-scheduler", () => ({
  notifyLocalEdit: vi.fn(),
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn().mockResolvedValue(undefined),
  set: vi.fn().mockResolvedValue(undefined),
  del: vi.fn().mockResolvedValue(undefined),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function createTestQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    mutationCache: createAppMutationCache(() => client),
    defaultOptions: {
      queries: {
        retry: false,
        networkMode: "offlineFirst",
      },
      mutations: {
        networkMode: "online",
        retry: (failureCount, error) =>
          failureCount < 1 &&
          !(error instanceof VersionConflictError) &&
          !(error instanceof RecordNotFoundError),
      },
    },
  });

  client.setMutationDefaults(["createTask"], {
    mutationFn: taskMutations.create,
    scope: { id: "tasks" },
  });
  client.setMutationDefaults(["updateTask"], {
    mutationFn: taskMutations.update,
    scope: { id: "tasks" },
  });
  client.setMutationDefaults(["toggleTask"], {
    mutationFn: taskMutations.toggle,
    scope: { id: "tasks" },
  });
  return client;
}

function makeWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Initial task",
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
    reminder_days: 127,
    google_event_id: null,
    google_etag: null,
    version: 1,
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:00Z",
    ...overrides,
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "proj-1",
    user_id: "user-1",
    name: "Initial project",
    color: "#4B6CB7",
    view_style: "list",
    is_inbox: false,
    is_archived: false,
    version: 1,
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:00Z",
    ...overrides,
  };
}

describe("offline concurrency queue & MutationCache", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    onlineManager.setOnline(false);
    queryClient = createTestQueryClient();
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("rebases expectedVersion across chained offline edits (update -> update -> toggle)", async () => {
    const initial = makeTask({ id: "task-1", version: 1, content: "v1" });
    queryClient.setQueryData<Task[]>(["tasks", {}], [initial]);

    mockAdapter.tasks.getTask.mockResolvedValue(initial);
    mockAdapter.tasks.updateTask
      .mockResolvedValueOnce({ ...initial, content: "v2", version: 2 })
      .mockResolvedValueOnce({ ...initial, content: "v3", version: 3 })
      .mockResolvedValueOnce({
        ...initial,
        content: "v3",
        is_completed: true,
        version: 4,
      });

    const wrapper = makeWrapper(queryClient);
    const { result: updateHook } = renderHook(() => useUpdateTask(), {
      wrapper,
    });
    const { result: toggleHook } = renderHook(() => useToggleTask(), {
      wrapper,
    });

    await act(async () => {
      updateHook.current.mutate({ id: "task-1", content: "v2" });
    });
    await act(async () => {
      updateHook.current.mutate({ id: "task-1", content: "v3" });
    });
    await act(async () => {
      toggleHook.current.mutate({ id: "task-1", is_completed: true });
    });

    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0);
    });

    expect(mockAdapter.tasks.updateTask).toHaveBeenNthCalledWith(
      1,
      "task-1",
      expect.objectContaining({ content: "v2" }),
      { expectedVersion: 1 },
    );
    expect(mockAdapter.tasks.updateTask).toHaveBeenNthCalledWith(
      2,
      "task-1",
      expect.objectContaining({ content: "v3" }),
      { expectedVersion: 2 },
    );
    expect(mockAdapter.tasks.updateTask).toHaveBeenNthCalledWith(
      3,
      "task-1",
      expect.objectContaining({ is_completed: true }),
      { expectedVersion: 3 },
    );

    const cached = queryClient.getQueryData<Task[]>(["tasks", {}]);
    expect(cached?.[0]?.version).toBe(4);
  });

  it("replays offline create -> edit cleanly against version 1", async () => {
    queryClient.setQueryData<Task[]>(["tasks", {}], []);

    mockAdapter.tasks.createTasks.mockImplementation(async (rows) => [
      {
        ...makeTask({ id: rows[0].id, content: rows[0].content, version: 1 }),
      },
    ]);
    mockAdapter.tasks.getTask.mockImplementation(async (id) =>
      makeTask({ id, content: "Created offline", version: 1 }),
    );
    mockAdapter.tasks.updateTask.mockImplementation(async (id, updates) =>
      makeTask({ id, content: String(updates.content), version: 2 }),
    );

    const wrapper = makeWrapper(queryClient);
    const { result: createHook } = renderHook(() => useCreateTask(), {
      wrapper,
    });
    const { result: updateHook } = renderHook(() => useUpdateTask(), {
      wrapper,
    });

    await act(async () => {
      createHook.current.mutate({ content: "Created offline" });
    });
    const createdId =
      queryClient.getQueryData<Task[]>(["tasks", {}])?.[0]?.id ?? "";
    expect(createdId).toBeTruthy();

    await act(async () => {
      updateHook.current.mutate({ id: createdId, content: "Edited offline" });
    });

    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0);
    });

    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledWith(
      createdId,
      expect.objectContaining({ content: "Edited offline" }),
      { expectedVersion: 1 },
    );
  });

  it("does not rebase queued offline edit past remote modifications when a retried create returns version > 1", async () => {
    queryClient.setQueryData<Task[]>(["tasks", {}], []);

    // Simulate a retried create whose original write landed and was then edited on another device (version 3)
    mockAdapter.tasks.createTasks.mockImplementation(async (rows) => [
      {
        ...makeTask({
          id: rows[0].id,
          content: "Edited on another device",
          version: 3,
        }),
      },
    ]);
    mockAdapter.tasks.getTask.mockImplementation(async (id) =>
      makeTask({ id, content: "Edited on another device", version: 3 }),
    );
    mockAdapter.tasks.updateTask.mockImplementation(
      async (id, _updates, options) => {
        if (options?.expectedVersion !== 3) {
          throw new VersionConflictError({
            entityType: "task",
            entityId: id,
            expectedVersion: options?.expectedVersion ?? 0,
            actualVersion: 3,
          });
        }
        return makeTask({ id, content: "Clobbered", version: 4 });
      },
    );

    const wrapper = makeWrapper(queryClient);
    const { result: createHook } = renderHook(() => useCreateTask(), {
      wrapper,
    });
    const { result: updateHook } = renderHook(() => useUpdateTask(), {
      wrapper,
    });

    await act(async () => {
      createHook.current.mutate({ content: "Created offline" });
    });
    const createdId =
      queryClient.getQueryData<Task[]>(["tasks", {}])?.[0]?.id ?? "";

    await act(async () => {
      updateHook.current.mutate({
        id: createdId,
        content: "Stale offline edit",
      });
    });

    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0);
    });

    // Queued edit must keep expectedVersion: 1 and hit 412 instead of rebasing to 3
    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledWith(
      createdId,
      expect.objectContaining({ content: "Stale offline edit" }),
      { expectedVersion: 1 },
    );
    expect(mockNotifyWarning).toHaveBeenCalledWith(
      "Updated on another device — showing the latest version",
      expect.any(Object),
    );
  });

  it("handles 412 VersionConflictError in-session: skips retry, rolls back, invalidates, and deduplicates toast", async () => {
    const initial = makeTask({ id: "task-1", version: 1, content: "Original" });
    queryClient.setQueryData<Task[]>(["tasks", {}], [initial]);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    mockAdapter.tasks.getTask.mockResolvedValue(initial);
    mockAdapter.tasks.updateTask.mockRejectedValue(
      new VersionConflictError({
        entityType: "task",
        entityId: "task-1",
        expectedVersion: 1,
        actualVersion: 2,
      }),
    );

    const wrapper = makeWrapper(queryClient);
    const { result: updateHook } = renderHook(() => useUpdateTask(), {
      wrapper,
    });

    // Single edit fails with 412 -> skips retry, rolls back to "Original"
    await act(async () => {
      updateHook.current.mutate({ id: "task-1", content: "Edit A" });
    });

    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0);
    });

    // 1 attempt (retries skipped!)
    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledTimes(1);
    // In-session rollback restored original content
    expect(queryClient.getQueryData<Task[]>(["tasks", {}])?.[0]?.content).toBe(
      "Original",
    );
    // Cache invalidated
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tasks"] });
    // Single warning toast; no error toast from handleMutationError
    expect(mockNotifyWarning).toHaveBeenCalledTimes(1);
    expect(mockNotifyWarning).toHaveBeenCalledWith(
      "Updated on another device — showing the latest version",
      expect.objectContaining({ id: expect.stringContaining("task-1") }),
    );
    expect(mockNotifyError).not.toHaveBeenCalled();

    // Back-to-back failure for the same entity within dedupe window -> toast deduplicated
    await act(async () => {
      updateHook.current.mutate({ id: "task-1", content: "Edit B" });
    });
    await waitFor(() => {
      expect(mockAdapter.tasks.updateTask).toHaveBeenCalledTimes(2);
    });
    expect(mockNotifyWarning).toHaveBeenCalledTimes(1);
  });

  it("handles 412 VersionConflictError post-reload without mounted hook", async () => {
    const initial = makeTask({ id: "task-1", version: 1, content: "Original" });
    queryClient.setQueryData<Task[]>(["tasks", {}], [initial]);

    const wrapper = makeWrapper(queryClient);
    const { result: updateHook, unmount } = renderHook(() => useUpdateTask(), {
      wrapper,
    });

    await act(async () => {
      updateHook.current.mutate({ id: "task-1", content: "Offline edit" });
    });

    // Simulate page reload: dehydrate -> unmount -> fresh QueryClient + hydrate
    const dehydrated = dehydrate(queryClient);
    unmount();

    const freshClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(freshClient, "invalidateQueries");
    hydrate(freshClient, dehydrated);

    mockAdapter.tasks.getTask.mockResolvedValue(initial);
    mockAdapter.tasks.updateTask.mockRejectedValue(
      new VersionConflictError({
        entityType: "task",
        entityId: "task-1",
        expectedVersion: 1,
        actualVersion: 2,
      }),
    );

    await act(async () => {
      onlineManager.setOnline(true);
      await freshClient.resumePausedMutations();
    });

    await waitFor(() => {
      expect(freshClient.isMutating()).toBe(0);
    });

    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tasks"] });
    expect(mockNotifyWarning).toHaveBeenCalledTimes(1);
    expect(mockNotifyWarning).toHaveBeenCalledWith(
      "Updated on another device — showing the latest version",
      expect.anything(),
    );
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("handles 404 RecordNotFoundError and taskMutations.toggle missing row", async () => {
    const initial = makeTask({ id: "task-1", version: 1, is_completed: false });
    queryClient.setQueryData<Task[]>(["tasks", {}], [initial]);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    // Pre-flight getTask returns null -> toggle throws RecordNotFoundError
    mockAdapter.tasks.getTask.mockResolvedValueOnce(null);

    const wrapper = makeWrapper(queryClient);
    const { result: toggleHook } = renderHook(() => useToggleTask(), {
      wrapper,
    });

    await act(async () => {
      toggleHook.current.mutate({ id: "task-1", is_completed: true });
    });

    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });

    await waitFor(() => {
      expect(queryClient.isMutating()).toBe(0);
    });

    expect(mockAdapter.tasks.updateTask).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tasks"] });
    expect(mockNotifyWarning).toHaveBeenCalledTimes(1);
    expect(mockNotifyWarning).toHaveBeenCalledWith(
      "Item was deleted on another device",
      expect.anything(),
    );
    expect(mockNotifyError).not.toHaveBeenCalled();
  });

  it("reuses _clientId on createProject retry and registers projects scope in QueryProvider", async () => {
    onlineManager.setOnline(true);
    let clientRef: QueryClient | undefined;

    function Probe() {
      const createProject = useCreateProject();
      return (
        <button
          type="button"
          onClick={() =>
            createProject.mutate({ name: "My Project", color: "#4B6CB7" })
          }
        >
          Create
        </button>
      );
    }

    mockAdapter.tasks.createProject
      .mockRejectedValueOnce(new Error("Transient network error"))
      .mockImplementationOnce(async (row) =>
        makeProject({ id: row.id, name: row.name }),
      );

    const { getByRole } = render(
      <QueryProvider>
        <Probe />
      </QueryProvider>,
    );

    // Trigger createProject through QueryProvider (retry: 1)
    act(() => {
      getByRole("button", { name: "Create" }).click();
    });

    await waitFor(
      () => {
        expect(mockAdapter.tasks.createProject).toHaveBeenCalledTimes(2);
      },
      { timeout: 3000 },
    );

    const firstId = mockAdapter.tasks.createProject.mock.calls[0][0].id;
    const secondId = mockAdapter.tasks.createProject.mock.calls[1][0].id;
    expect(firstId).toBeTruthy();
    expect(secondId).toBe(firstId);

    // Also verify QueryProvider sets scope: { id: "projects" } on project mutations
    void clientRef;
    const qpClient = createTestQueryClient();
    qpClient.setQueryData<Project[]>(["projects", false], []);
    const wrapper = makeWrapper(qpClient);
    const { result: createProj } = renderHook(() => useCreateProject(), {
      wrapper,
    });
    const { result: updateProj } = renderHook(() => useUpdateProject(), {
      wrapper,
    });
    const { result: archiveProj } = renderHook(() => useArchiveProject(), {
      wrapper,
    });

    onlineManager.setOnline(false);
    await act(async () => {
      createProj.current.mutate({ name: "Scoped", color: "#4B6CB7" });
    });
    const projId =
      qpClient.getQueryData<Project[]>(["projects", false])?.[0]?.id ?? "";
    await act(async () => {
      updateProj.current.mutate({ id: projId, name: "Renamed" });
    });
    await act(async () => {
      archiveProj.current.mutate({ id: projId });
    });

    const pendingScopes = qpClient
      .getMutationCache()
      .findAll({ status: "pending" })
      .map((m) => m.options.scope?.id);
    expect(pendingScopes).toEqual(["projects", "projects", "projects"]);
  });

  it("omits expectedVersion for pre-v1.59 cached records with version: undefined", async () => {
    onlineManager.setOnline(true);

    const legacyTask = makeTask({ id: "t-old", version: undefined });
    const legacyHabit: HabitWithEntries = {
      id: "h-old",
      user_id: "user-1",
      name: "Old habit",
      description: null,
      color: "#4B6CB7",
      icon: null,
      created_at: "2026-12-16T00:00:00Z",
      updated_at: "2026-12-16T00:00:00Z",
      archived_at: null,
      start_date: "2026-12-16",
      sort_order: 0,
      entries: [],
    };
    const legacyProject = makeProject({ id: "p-old", version: undefined });
    const legacyEvent: CalendarEvent = {
      id: "e-old",
      user_id: "user-1",
      title: "Old event",
      description: null,
      location: null,
      start_time: "2026-12-16T10:00:00Z",
      end_time: "2026-12-16T11:00:00Z",
      all_day: false,
      color: "#4B6CB7",
      category: null,
      recurrence_rule: null,
      remote_id: null,
      remote_calendar_id: null,
      etag: null,
      ics_uid: null,
      sync_state: null,
      is_archived: false,
      metadata: {},
      created_at: "2026-12-16T00:00:00Z",
      updated_at: "2026-12-16T00:00:00Z",
    };

    queryClient.setQueryData<Task[]>(["tasks", {}], [legacyTask]);
    queryClient.setQueryData<HabitWithEntries[]>(
      ["habits", { includeArchived: false, isGuestMode: false }],
      [legacyHabit],
    );
    queryClient.setQueryData<Project[]>(["projects", false], [legacyProject]);
    queryClient.setQueryData<CalendarEvent[]>(
      ["calendar-events"],
      [legacyEvent],
    );

    mockAdapter.tasks.getTask.mockResolvedValue(legacyTask);
    mockAdapter.tasks.updateTask.mockResolvedValue({
      ...legacyTask,
      version: 1,
    });
    mockAdapter.habits.updateHabit.mockResolvedValue({
      ...legacyHabit,
      version: 1,
    });
    mockAdapter.tasks.updateProject.mockResolvedValue({
      ...legacyProject,
      version: 1,
    });
    mockAdapter.calendar.updateEvent.mockResolvedValue({
      ...legacyEvent,
      version: 1,
    });

    const wrapper = makeWrapper(queryClient);
    const { result: updateTask } = renderHook(() => useUpdateTask(), {
      wrapper,
    });
    const { result: updateHabit } = renderHook(() => useUpdateHabit(), {
      wrapper,
    });
    const { result: updateProject } = renderHook(() => useUpdateProject(), {
      wrapper,
    });
    const { result: updateEvent } = renderHook(() => useUpdateCalendarEvent(), {
      wrapper,
    });

    await act(async () => {
      await updateTask.current.mutateAsync({ id: "t-old", content: "New" });
      await updateHabit.current.mutateAsync({ id: "h-old", name: "New" });
      await updateProject.current.mutateAsync({ id: "p-old", name: "New" });
      await updateEvent.current.mutateAsync({ id: "e-old", title: "New" });
    });

    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledWith(
      "t-old",
      expect.objectContaining({ content: "New" }),
    );
    expect(mockAdapter.tasks.updateTask.mock.calls[0]).toHaveLength(2);
    expect(mockAdapter.habits.updateHabit).toHaveBeenCalledWith(
      "h-old",
      expect.objectContaining({ name: "New" }),
    );
    expect(mockAdapter.habits.updateHabit.mock.calls[0]).toHaveLength(2);
    expect(mockAdapter.tasks.updateProject).toHaveBeenCalledWith(
      "p-old",
      expect.objectContaining({ name: "New" }),
    );
    expect(mockAdapter.tasks.updateProject.mock.calls[0]).toHaveLength(2);
    expect(mockAdapter.calendar.updateEvent).toHaveBeenCalledWith(
      "e-old",
      expect.objectContaining({ title: "New" }),
    );
    expect(mockAdapter.calendar.updateEvent.mock.calls[0]).toHaveLength(2);
  });

  it("enqueues CalDAV tombstones only after taskMutations.update succeeds", async () => {
    const syncedTask = makeTask({
      id: "t-cal",
      project_id: "proj-1",
      remote_calendar_id: "cal-1",
      remote_id: "rem-1",
      etag: "etag-1",
      version: 1,
    });
    mockAdapter.tasks.getTask.mockResolvedValue(syncedTask);
    mockAdapter.tasks.updateTask.mockRejectedValueOnce(
      new VersionConflictError({
        entityType: "task",
        entityId: "t-cal",
        expectedVersion: 1,
        actualVersion: 2,
      }),
    );

    await expect(
      taskMutations.update({
        id: "t-cal",
        project_id: "proj-2",
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(VersionConflictError);
    expect(mockAdapter.tasks.enqueuePendingDeletes).not.toHaveBeenCalled();

    mockAdapter.tasks.updateTask.mockResolvedValueOnce({
      ...syncedTask,
      project_id: "proj-2",
      version: 2,
    });
    await taskMutations.update({
      id: "t-cal",
      project_id: "proj-2",
      expectedVersion: 1,
    });
    expect(mockAdapter.tasks.enqueuePendingDeletes).toHaveBeenCalledTimes(1);
  });

  it("folds legacy recurring_series_id self-heal into primary toggle updateTask call", async () => {
    const recurringTask = makeTask({
      id: "t-rec",
      content: "Daily standup",
      recurrence: { freq: "DAILY", interval: 1 },
      recurring_series_id: null,
      version: 3,
    });
    mockAdapter.tasks.getTask.mockResolvedValue(recurringTask);
    mockAdapter.tasks.updateTask.mockResolvedValue({
      ...recurringTask,
      is_completed: true,
      recurring_series_id: "healed-series-id",
      version: 4,
    });

    const res = await taskMutations.toggle({
      id: "t-rec",
      is_completed: true,
      expectedVersion: 3,
    });

    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledTimes(1);
    expect(mockAdapter.tasks.updateTask).toHaveBeenCalledWith(
      "t-rec",
      expect.objectContaining({
        is_completed: true,
        recurring_series_id: expect.any(String),
      }),
      { expectedVersion: 3 },
    );
    expect(res.task.version).toBe(4);
  });

  it("stamps version 1 on mockStore creates and increments on local updates", () => {
    mockStore.clearData();
    const task = mockStore.addTask({ content: "Guest task" });
    expect(task.version).toBe(1);
    const updatedTask = mockStore.updateTask(task.id, { content: "Edited" });
    expect(updatedTask?.version).toBe(2);

    const project = mockStore.addProject({
      name: "Guest project",
      color: "#4B6CB7",
      view_style: "list",
      is_inbox: false,
      is_archived: false,
    });
    expect(project.version).toBe(1);
    const updatedProject = mockStore.updateProject(project.id, {
      name: "Edited",
    });
    expect(updatedProject?.version).toBe(2);
  });
});
