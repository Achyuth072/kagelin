import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import { dehydrate, hydrate } from "@tanstack/react-query";
import { createAppMutationCache } from "@/lib/query-mutation-cache";
import { VersionConflictError } from "@/lib/data/errors";
import { useCalendarStore } from "@/lib/calendar/store";
import {
  toCalendarEventUI,
  toPartialCalendarEventUI,
} from "@/lib/types/calendar-event";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { HabitWithEntries } from "@/lib/types/habit";
import type { Project, Task } from "@/lib/types/task";
import {
  capturePreviousFields,
  type RollbackDescriptor,
} from "@/lib/sync/mutation-rollback";
import { conflictCopyStore } from "@/lib/sync/conflict-copies";
import { useUpdateTask, useDeleteTask } from "@/lib/hooks/useTaskMutations";
import { useUpdateHabit } from "@/lib/hooks/useHabitMutations";
import { useUpdateCalendarEvent } from "@/lib/hooks/useCalendarEventMutations";
import { useArchiveProject } from "@/lib/hooks/useProjectMutations";
import { taskMutations } from "@/lib/mutations/task";
import { habitMutations } from "@/lib/mutations/habit";
import { projectMutations } from "@/lib/mutations/project";
import { calendarEventMutations } from "@/lib/mutations/calendar-event";

const { idbStore, mockNotifyWarning, mockNotifyError } = vi.hoisted(() => ({
  idbStore: new Map<string, unknown>(),
  mockNotifyWarning: vi.fn(),
  mockNotifyError: vi.fn(),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: false, user: { id: "user-1" } }),
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => idbStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

vi.mock("@/lib/notify", () => ({
  notify: Object.assign(vi.fn(), {
    warning: mockNotifyWarning,
    error: mockNotifyError,
    success: vi.fn(),
    info: vi.fn(),
  }),
}));

vi.mock("@/lib/sync/sync-scheduler", () => ({
  notifyLocalEdit: vi.fn(),
}));

function makeTestClient(
  handlers: Record<string, (vars: unknown) => Promise<unknown>> = {},
): QueryClient {
  const client: QueryClient = new QueryClient({
    mutationCache: createAppMutationCache(() => client),
    defaultOptions: {
      queries: { retry: false, networkMode: "offlineFirst" },
      mutations: {
        networkMode: "online",
        retry: false,
      },
    },
  });

  const keys = [
    "createTask",
    "createTasks",
    "toggleTask",
    "updateTask",
    "deleteTask",
    "reorderTasks",
    "clearCompletedTasks",
    "createHabit",
    "updateHabit",
    "deleteHabit",
    "markHabitComplete",
    "createCalendarEvent",
    "updateCalendarEvent",
    "deleteCalendarEvent",
    "createProject",
    "updateProject",
    "archiveProject",
  ];

  for (const key of keys) {
    client.setMutationDefaults([key], {
      mutationFn:
        handlers[key] ??
        (async () => {
          throw new Error(`${key} rejected`);
        }),
    });
  }

  return client;
}

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "evt-1",
    user_id: "user-1",
    title: "Standup",
    description: "Daily sync",
    location: null,
    start_time: "2026-12-16T09:00:00.000Z",
    end_time: "2026-12-16T09:30:00.000Z",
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
    reminder_minutes: 10,
    metadata: {},
    version: 1,
    created_at: "2026-12-16T08:00:00.000Z",
    updated_at: "2026-12-16T08:00:00.000Z",
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Buy milk",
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
    created_at: "2026-12-16T08:00:00.000Z",
    updated_at: "2026-12-16T08:00:00.000Z",
    subtasks: [],
    ...overrides,
  };
}

function makeHabit(
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  return {
    id: "habit-1",
    user_id: "user-1",
    name: "Meditate",
    description: null,
    color: "#4B6CB7",
    icon: null,
    start_date: "2026-12-01",
    archived_at: null,
    sort_order: 0,
    habit_type: "boolean",
    frequency_count: null,
    frequency_days: null,
    frequency_period: null,
    target_type: null,
    target_value: null,
    unit: null,
    question: null,
    reminder_time: null,
    reminder_days: 127,
    source_uuid: null,
    version: 1,
    created_at: "2026-12-01T08:00:00.000Z",
    updated_at: "2026-12-01T08:00:00.000Z",
    entries: [],
    ...overrides,
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "proj-1",
    user_id: "user-1",
    name: "Work",
    color: "#4B6CB7",
    view_style: "list",
    is_inbox: false,
    is_archived: false,
    version: 1,
    created_at: "2026-12-01T08:00:00.000Z",
    updated_at: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}

function simulateReload(
  sourceClient: QueryClient,
  handlers: Record<string, (vars: unknown) => Promise<unknown>> = {},
): QueryClient {
  const dehydrated = JSON.parse(
    JSON.stringify(
      dehydrate(sourceClient, {
        shouldDehydrateMutation: () => true,
        shouldDehydrateQuery: () => true,
      }),
    ),
  );
  const reloadedClient = makeTestClient(handlers);
  hydrate(reloadedClient, dehydrated);
  return reloadedClient;
}

describe("persisted rollback & centralized MutationCache.onError", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCalendarStore.setState({ events: [] });
  });

  describe("toPartialCalendarEventUI", () => {
    it("maps snake_case CalendarEvent fields to camelCase/Date CalendarEventUI fields", () => {
      const mapped = toPartialCalendarEventUI({
        title: "Updated",
        start_time: "2026-12-16T10:00:00.000Z",
        end_time: "2026-12-16T11:00:00.000Z",
        all_day: true,
        is_archived: true,
        reminder_minutes: 30,
        unreadable: ["description"],
      });

      expect(mapped.title).toBe("Updated");
      expect(mapped.start).toEqual(new Date("2026-12-16T10:00:00.000Z"));
      expect(mapped.end).toEqual(new Date("2026-12-16T11:00:00.000Z"));
      expect(mapped.allDay).toBe(true);
      expect(mapped.isArchived).toBe(true);
      expect(mapped.reminderMinutes).toBe(30);
      expect(mapped.unreadable).toEqual(["description"]);
    });

    it("preserves explicit undefined optional fields so rollback clears optimistic values", () => {
      const mapped = toPartialCalendarEventUI({
        reminder_minutes: undefined,
        description: undefined,
        location: undefined,
        category: undefined,
        metadata: undefined,
      });

      expect("reminderMinutes" in mapped).toBe(true);
      expect(mapped.reminderMinutes).toBeUndefined();
      expect("description" in mapped).toBe(true);
      expect(mapped.description).toBeUndefined();
      expect("location" in mapped).toBe(true);
      expect("category" in mapped).toBe(true);
      expect("metadata" in mapped).toBe(true);
    });
  });

  describe("calendar event rollbacks post-reload", () => {
    it("reverts createCalendarEvent from query cache and useCalendarStore", async () => {
      const source = makeTestClient();
      const tempEvent = makeEvent({ id: "temp-evt-1", title: "Offline Event" });
      source.setQueryData(["calendar-events", false], [tempEvent]);
      useCalendarStore.setState({ events: [toCalendarEventUI(tempEvent)] });

      const rollback: RollbackDescriptor = {
        kind: "createCalendarEvent",
        clientId: "temp-evt-1",
      };
      const mutation = source.getMutationCache().build(
        source,
        { mutationKey: ["createCalendarEvent"] },
        {
          variables: { title: "Offline Event", _clientId: "temp-evt-1" },
          context: { rollback },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      expect(mutation.state.context).toEqual({ rollback });

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      expect(reloaded.getQueryData(["calendar-events", false])).toEqual([]);
      expect(useCalendarStore.getState().events).toEqual([]);
      expect(mockNotifyError).toHaveBeenCalledTimes(1);
    });

    it("reverts updateCalendarEvent fields, useCalendarStore parity, and unreadable marker", async () => {
      const source = makeTestClient();
      const edited = makeEvent({
        id: "evt-1",
        title: "New Title",
        start_time: "2026-12-16T12:00:00.000Z",
        all_day: true,
      });
      source.setQueryData(["calendar-events", false], [edited]);
      useCalendarStore.setState({ events: [toCalendarEventUI(edited)] });

      const rollback: RollbackDescriptor = {
        kind: "patchCalendarEvent",
        id: "evt-1",
        previousFields: {
          title: null,
          start_time: "2026-12-16T09:00:00.000Z",
          all_day: false,
          unreadable: ["title"],
        },
      };
      source.getMutationCache().build(
        source,
        { mutationKey: ["updateCalendarEvent"] },
        {
          variables: { id: "evt-1", title: "New Title" },
          context: { rollback },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const cached = reloaded.getQueryData<CalendarEvent[]>([
        "calendar-events",
        false,
      ]);
      expect(cached?.[0].title).toBeNull();
      expect(cached?.[0].start_time).toBe("2026-12-16T09:00:00.000Z");
      expect(cached?.[0].all_day).toBe(false);
      expect(cached?.[0].unreadable).toEqual(["title"]);

      const storeEvent = useCalendarStore.getState().events[0];
      expect(storeEvent.title).toBeNull();
      expect(storeEvent.start).toEqual(new Date("2026-12-16T09:00:00.000Z"));
      expect(storeEvent.allDay).toBe(false);
      expect(storeEvent.unreadable).toEqual(["title"]);
    });

    it("reverts deleteCalendarEvent into query cache and useCalendarStore", async () => {
      const source = makeTestClient();
      const deleted = makeEvent({ id: "evt-1", title: "Deleted Event" });
      source.setQueryData(["calendar-events", false], []);
      useCalendarStore.setState({ events: [] });

      const rollback: RollbackDescriptor = {
        kind: "deleteCalendarEvent",
        event: deleted,
      };
      source.getMutationCache().build(
        source,
        { mutationKey: ["deleteCalendarEvent"] },
        {
          variables: "evt-1",
          context: { rollback },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const cached = reloaded.getQueryData<CalendarEvent[]>([
        "calendar-events",
        false,
      ]);
      expect(cached).toHaveLength(1);
      expect(cached?.[0].id).toBe("evt-1");
      expect(useCalendarStore.getState().events).toHaveLength(1);
      expect(useCalendarStore.getState().events[0].id).toBe("evt-1");
    });
  });

  describe("task rollbacks post-reload", () => {
    it("reverts createTask and createTasks including parent subtasks summary", async () => {
      const source = makeTestClient();
      const parent = makeTask({
        id: "parent-1",
        subtasks: [
          { id: "temp-sub-1", is_completed: false },
          { id: "temp-sub-2", is_completed: false },
        ],
      });
      const sub1 = makeTask({ id: "temp-sub-1", parent_id: "parent-1" });
      const sub2 = makeTask({ id: "temp-sub-2", parent_id: "parent-1" });
      const top = makeTask({ id: "temp-top-1" });

      source.setQueryData(["tasks", { projectId: "all" }], [parent, top]);
      source.setQueryData(["subtasks", "parent-1"], [sub1, sub2]);

      source.getMutationCache().build(
        source,
        { mutationKey: ["createTask"] },
        {
          variables: { content: "Top" },
          context: {
            rollback: {
              kind: "createTask",
              clientId: "temp-top-1",
              parentId: null,
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["createTasks"] },
        {
          variables: [{ content: "S1" }, { content: "S2" }],
          context: {
            rollback: {
              kind: "createTasks",
              items: [
                { clientId: "temp-sub-1", parentId: "parent-1" },
                { clientId: "temp-sub-2", parentId: "parent-1" },
              ],
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const tasks = reloaded.getQueryData<Task[]>([
        "tasks",
        { projectId: "all" },
      ]);
      expect(tasks).toHaveLength(1);
      expect(tasks?.[0].id).toBe("parent-1");
      expect(tasks?.[0].subtasks).toEqual([]);
      expect(reloaded.getQueryData(["subtasks", "parent-1"])).toEqual([]);
      // Both failed with similar error message -> deduplicated to 1 toast
      expect(mockNotifyError).toHaveBeenCalledTimes(1);
    });

    it("reverts toggleTask and updateTask including parent subtasks summary and unreadable marker", async () => {
      const source = makeTestClient();
      const parent = makeTask({
        id: "parent-1",
        subtasks: [{ id: "sub-1", is_completed: true }],
      });
      const sub = makeTask({
        id: "sub-1",
        parent_id: "parent-1",
        content: "Edited content",
        is_completed: true,
        completed_at: "2026-12-16T10:00:00.000Z",
      });
      source.setQueryData(["tasks", { projectId: "all" }], [parent]);
      source.setQueryData(["subtasks", "parent-1"], [sub]);
      source.setQueryData(["task", "sub-1"], sub);

      source.getMutationCache().build(
        source,
        { mutationKey: ["toggleTask"] },
        {
          variables: { id: "sub-1", is_completed: true },
          context: {
            rollback: {
              kind: "patchTask",
              id: "sub-1",
              parentId: "parent-1",
              previousFields: { is_completed: false, completed_at: null },
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["updateTask"] },
        {
          variables: { id: "sub-1", content: "Edited content" },
          context: {
            rollback: {
              kind: "patchTask",
              id: "sub-1",
              parentId: "parent-1",
              previousFields: { content: null, unreadable: ["content"] },
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const tasks = reloaded.getQueryData<Task[]>([
        "tasks",
        { projectId: "all" },
      ]);
      expect(tasks?.[0].subtasks).toEqual([
        { id: "sub-1", is_completed: false },
      ]);
      const subtasks = reloaded.getQueryData<Task[]>(["subtasks", "parent-1"]);
      expect(subtasks?.[0].is_completed).toBe(false);
      expect(subtasks?.[0].completed_at).toBeNull();
      expect(subtasks?.[0].content).toBeNull();
      expect(subtasks?.[0].unreadable).toEqual(["content"]);

      const single = reloaded.getQueryData<Task>(["task", "sub-1"]);
      expect(single?.content).toBeNull();
      expect(single?.unreadable).toEqual(["content"]);
    });

    it("reverts deleteTask respecting slice predicates and restoring parent subtasks summary + child subtasks", async () => {
      const source = makeTestClient();
      const parent = makeTask({ id: "parent-1", subtasks: [] });
      const deletedChild = makeTask({
        id: "child-1",
        parent_id: "parent-1",
        is_completed: true,
      });
      const deletedTop = makeTask({
        id: "top-1",
        project_id: "proj-a",
        priority: 1,
      });
      const grandchild = makeTask({ id: "grand-1", parent_id: "top-1" });

      source.setQueryData(["tasks", { projectId: "proj-a" }], [parent]);
      source.setQueryData(["tasks", { projectId: "proj-b" }], []);
      source.setQueryData(["subtasks", "parent-1"], []);
      source.setQueryData(["subtasks", "top-1"], []);

      source.getMutationCache().build(
        source,
        { mutationKey: ["deleteTask"] },
        {
          variables: "child-1",
          context: {
            rollback: {
              kind: "deleteTask",
              task: deletedChild,
              subtasks: [],
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["deleteTask"] },
        {
          variables: "top-1",
          context: {
            rollback: {
              kind: "deleteTask",
              task: deletedTop,
              subtasks: [grandchild],
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const projATasks = reloaded.getQueryData<Task[]>([
        "tasks",
        { projectId: "proj-a" },
      ]);
      expect(projATasks?.map((t) => t.id)).toEqual(["top-1", "parent-1"]);
      expect(projATasks?.[1].subtasks).toEqual([
        { id: "child-1", is_completed: true },
      ]);
      // Must NOT insert into non-matching slice
      expect(
        reloaded.getQueryData<Task[]>(["tasks", { projectId: "proj-b" }]),
      ).toEqual([]);
      expect(
        reloaded
          .getQueryData<Task[]>(["subtasks", "parent-1"])
          ?.map((t) => t.id),
      ).toEqual(["child-1"]);
      expect(
        reloaded.getQueryData<Task[]>(["subtasks", "top-1"])?.map((t) => t.id),
      ).toEqual(["grand-1"]);
    });

    it("reverts reorderTasks and re-sorts subtasks by (day_order, created_at)", async () => {
      const source = makeTestClient();
      const s1 = makeTask({
        id: "s1",
        parent_id: "p1",
        day_order: 2,
        created_at: "2026-12-16T08:00:00.000Z",
      });
      const s2 = makeTask({
        id: "s2",
        parent_id: "p1",
        day_order: 1,
        created_at: "2026-12-16T08:01:00.000Z",
      });
      source.setQueryData(["tasks", { projectId: "all" }], [s2, s1]);
      source.setQueryData(["subtasks", "p1"], [s2, s1]);

      source.getMutationCache().build(
        source,
        { mutationKey: ["reorderTasks"] },
        {
          variables: [
            { id: "s1", day_order: 2 },
            { id: "s2", day_order: 1 },
          ],
          context: {
            rollback: {
              kind: "reorderTasks",
              previousOrders: [
                { id: "s1", day_order: 0 },
                { id: "s2", day_order: 1 },
              ],
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const subtasks = reloaded.getQueryData<Task[]>(["subtasks", "p1"]);
      expect(subtasks?.map((t) => t.id)).toEqual(["s1", "s2"]);
      expect(subtasks?.map((t) => t.day_order)).toEqual([0, 1]);
    });

    it("reverts clearCompletedTasks into matching slices only", async () => {
      const source = makeTestClient();
      const doneInbox = makeTask({
        id: "done-inbox",
        project_id: null,
        is_completed: true,
        completed_at: "2026-12-15T10:00:00.000Z",
      });
      const doneWork = makeTask({
        id: "done-work",
        project_id: "work",
        is_completed: true,
        completed_at: "2026-12-15T10:00:00.000Z",
      });
      source.setQueryData(
        ["tasks", { projectId: "inbox", showCompleted: true }],
        [],
      );
      source.setQueryData(
        ["tasks", { projectId: "inbox", showCompleted: false }],
        [],
      );

      source.getMutationCache().build(
        source,
        { mutationKey: ["clearCompletedTasks"] },
        {
          variables: undefined,
          context: {
            rollback: {
              kind: "clearCompletedTasks",
              removedTasks: [doneInbox, doneWork],
            } satisfies RollbackDescriptor,
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      expect(
        reloaded
          .getQueryData<Task[]>([
            "tasks",
            { projectId: "inbox", showCompleted: true },
          ])
          ?.map((t) => t.id),
      ).toEqual(["done-inbox"]);
      expect(
        reloaded.getQueryData<Task[]>([
          "tasks",
          { projectId: "inbox", showCompleted: false },
        ]),
      ).toEqual([]);
    });
  });

  describe("habit & project rollbacks post-reload", () => {
    it("reverts createHabit, updateHabit, deleteHabit (respecting includeArchived), and markHabitComplete", async () => {
      const source = makeTestClient();
      const tempHabit = makeHabit({ id: "temp-h1", name: "Temp" });
      const editedHabit = makeHabit({
        id: "h1",
        name: "New Name",
        entries: [
          {
            id: "e1",
            habit_id: "h1",
            date: "2026-12-16",
            value: 1,
            created_at: "2026-12-16T08:00:00.000Z",
          },
        ],
      });
      const deletedArchived = makeHabit({
        id: "h-arch",
        archived_at: "2026-12-10T00:00:00.000Z",
        sort_order: 2,
      });

      source.setQueryData(
        ["habits", { includeArchived: false, isGuestMode: false }],
        [tempHabit, editedHabit],
      );
      source.setQueryData(
        ["habits", { includeArchived: true, isGuestMode: false }],
        [tempHabit, editedHabit],
      );

      source.getMutationCache().build(
        source,
        { mutationKey: ["createHabit"] },
        {
          variables: { name: "Temp" },
          context: {
            rollback: { kind: "createHabit", clientId: "temp-h1" },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["updateHabit"] },
        {
          variables: { id: "h1", name: "New Name" },
          context: {
            rollback: {
              kind: "patchHabit",
              id: "h1",
              previousFields: { name: "Old Name" },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["markHabitComplete"] },
        {
          variables: { habitId: "h1", date: "2026-12-16", value: 1 },
          context: {
            rollback: {
              kind: "markHabitComplete",
              habitId: "h1",
              date: "2026-12-16",
              previousEntry: null,
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["deleteHabit"] },
        {
          variables: "h-arch",
          context: {
            rollback: {
              kind: "deleteHabit",
              habit: deletedArchived,
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const active = reloaded.getQueryData<HabitWithEntries[]>([
        "habits",
        { includeArchived: false, isGuestMode: false },
      ]);
      expect(active?.map((h) => h.id)).toEqual(["h1"]);
      expect(active?.[0].name).toBe("Old Name");
      expect(active?.[0].entries).toEqual([]);

      const all = reloaded.getQueryData<HabitWithEntries[]>([
        "habits",
        { includeArchived: true, isGuestMode: false },
      ]);
      expect(all?.map((h) => h.id)).toEqual(["h1", "h-arch"]);
    });

    it("reverts createProject, updateProject, and archiveProject (into active slices only)", async () => {
      const source = makeTestClient();
      const tempProj = makeProject({ id: "temp-p1", name: "Temp" });
      const editedProj = makeProject({ id: "p1", name: "Renamed" });
      const archivedProj = makeProject({ id: "p2", name: "Archived" });

      source.setQueryData(["projects", false], [tempProj, editedProj]);
      source.setQueryData(["projects", "archived", false], []);

      source.getMutationCache().build(
        source,
        { mutationKey: ["createProject"] },
        {
          variables: { name: "Temp", color: "#000" },
          context: {
            rollback: { kind: "createProject", clientId: "temp-p1" },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["updateProject"] },
        {
          variables: { id: "p1", name: "Renamed" },
          context: {
            rollback: {
              kind: "patchProject",
              id: "p1",
              previousFields: { name: "Original" },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["archiveProject"] },
        {
          variables: { id: "p2" },
          context: {
            rollback: {
              kind: "archiveProject",
              project: archivedProj,
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        createTask: async () => {
          throw new TypeError("Failed to fetch");
        },
        createTasks: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      await reloaded.resumePausedMutations();

      const active = reloaded.getQueryData<Project[]>(["projects", false]);
      expect(active?.map((p) => p.id)).toEqual(["p1", "p2"]);
      expect(active?.[0].name).toBe("Original");
      expect(active?.[1].is_archived).toBe(false);
      expect(reloaded.getQueryData(["projects", "archived", false])).toEqual(
        [],
      );
    });
  });

  describe("sibling isolation, chained rebasing, and 412 coexistence", () => {
    it("isolates sibling mutations so a failing mutation does not clobber a succeeded sibling", async () => {
      const source = makeTestClient();
      const task = makeTask({
        id: "t1",
        content: "Updated Content",
        priority: 1,
      });
      source.setQueryData(["tasks", { projectId: "all" }], [task]);

      source.getMutationCache().build(
        source,
        { mutationKey: ["updateTask"] },
        {
          variables: { id: "t1", content: "Updated Content" },
          context: {
            rollback: {
              kind: "patchTask",
              id: "t1",
              parentId: null,
              previousFields: { content: "Original Content" },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["updateTask"] },
        {
          variables: { id: "t1", priority: 1 },
          context: {
            rollback: {
              kind: "patchTask",
              id: "t1",
              parentId: null,
              previousFields: { priority: 4 },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      let callCount = 0;
      const reloaded = simulateReload(source, {
        updateTask: async () => {
          callCount += 1;
          if (callCount === 1) {
            return {
              ...task,
              content: "Updated Content",
              priority: 4,
              version: 2,
            };
          }
          throw new Error("Priority rejected");
        },
      });
      await reloaded.resumePausedMutations();

      const finalTask = reloaded.getQueryData<Task[]>([
        "tasks",
        { projectId: "all" },
      ])?.[0];
      expect(finalTask?.content).toBe("Updated Content");
      expect(finalTask?.priority).toBe(4);
    });

    it("rebases overlapping previousFields across chained failing edits (A -> B -> C reverts to A)", async () => {
      const source = makeTestClient();
      const task = makeTask({ id: "t1", content: "C" });
      source.setQueryData(["tasks", { projectId: "all" }], [task]);

      source.getMutationCache().build(
        source,
        { mutationKey: ["updateTask"] },
        {
          variables: { id: "t1", content: "B" },
          context: {
            rollback: {
              kind: "patchTask",
              id: "t1",
              parentId: null,
              previousFields: { content: "A" },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );
      source.getMutationCache().build(
        source,
        { mutationKey: ["updateTask"] },
        {
          variables: { id: "t1", content: "C" },
          context: {
            rollback: {
              kind: "patchTask",
              id: "t1",
              parentId: null,
              previousFields: { content: "B" },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        updateTask: async () => {
          throw new Error("Server rejected");
        },
      });
      await reloaded.resumePausedMutations();

      const finalTask = reloaded.getQueryData<Task[]>([
        "tasks",
        { projectId: "all" },
      ])?.[0];
      expect(finalTask?.content).toBe("A");
    });

    it("records Conflict copy AND immediately reverts optimistic edit on 412 VersionConflictError", async () => {
      await conflictCopyStore.clear();
      const source = makeTestClient();
      const task = makeTask({ id: "t1", content: "Offline Edit" });
      source.setQueryData(["tasks", { projectId: "all" }], [task]);

      source.getMutationCache().build(
        source,
        { mutationKey: ["updateTask"] },
        {
          variables: { id: "t1", content: "Offline Edit", expectedVersion: 1 },
          context: {
            rollback: {
              kind: "patchTask",
              id: "t1",
              parentId: null,
              previousFields: { content: "Original Title" },
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
          isPaused: true,
          status: "pending",
        },
      );

      const reloaded = simulateReload(source, {
        updateTask: async () => {
          throw new VersionConflictError({
            entityType: "task",
            entityId: "t1",
            expectedVersion: 1,
            actualVersion: 2,
          });
        },
      });
      await reloaded.resumePausedMutations();

      const finalTask = reloaded.getQueryData<Task[]>([
        "tasks",
        { projectId: "all" },
      ])?.[0];
      expect(finalTask?.content).toBe("Original Title");
      await vi.waitFor(() => {
        expect(conflictCopyStore.getSnapshot()).toHaveLength(1);
      });
      expect(conflictCopyStore.getSnapshot()[0].losingPatch).toEqual({
        content: "Offline Edit",
      });
      expect(mockNotifyWarning).toHaveBeenCalledTimes(1);
    });
  });

  describe("hook context compactness & centralized error delegation", () => {
    it("stores compact RollbackDescriptor without snapshot arrays and rolls back via MutationCache.onError", async () => {
      const updateTaskSpy = vi
        .spyOn(taskMutations, "update")
        .mockRejectedValue(new Error("Task update failed"));
      const deleteTaskSpy = vi
        .spyOn(taskMutations, "delete")
        .mockRejectedValue(new Error("Task delete failed"));
      const updateHabitSpy = vi
        .spyOn(habitMutations, "update")
        .mockRejectedValue(new Error("Habit update failed"));
      const updateEventSpy = vi
        .spyOn(calendarEventMutations, "update")
        .mockRejectedValue(new Error("Event update failed"));
      const archiveProjectSpy = vi
        .spyOn(projectMutations, "archive")
        .mockRejectedValue(new Error("Project archive failed"));

      onlineManager.setOnline(true);
      const client = makeTestClient();
      const task = makeTask({ id: "t1", content: "Original" });
      const habit = makeHabit({ id: "h1", name: "Original Habit" });
      const event = makeEvent({ id: "e1", title: "Original Event" });
      const project = makeProject({ id: "p1", name: "Original Project" });

      client.setQueryData(["tasks", { projectId: "all" }], [task]);
      client.setQueryData(
        ["habits", { includeArchived: false, isGuestMode: false }],
        [habit],
      );
      client.setQueryData(["calendar-events", false], [event]);
      useCalendarStore.setState({ events: [toCalendarEventUI(event)] });
      client.setQueryData(["projects", false], [project]);

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );

      const { result: taskHook } = renderHook(() => useUpdateTask(), {
        wrapper,
      });
      const { result: deleteTaskHook } = renderHook(() => useDeleteTask(), {
        wrapper,
      });
      const { result: habitHook } = renderHook(() => useUpdateHabit(), {
        wrapper,
      });
      const { result: eventHook } = renderHook(() => useUpdateCalendarEvent(), {
        wrapper,
      });
      const { result: projectHook } = renderHook(() => useArchiveProject(), {
        wrapper,
      });

      await act(async () => {
        await expect(
          taskHook.current.mutateAsync({ id: "t1", content: "Edited" }),
        ).rejects.toThrow("Task update failed");
        await expect(deleteTaskHook.current.mutateAsync("t1")).rejects.toThrow(
          "Task delete failed",
        );
        await expect(
          habitHook.current.mutateAsync({ id: "h1", name: "Edited Habit" }),
        ).rejects.toThrow("Habit update failed");
        await expect(
          eventHook.current.mutateAsync({ id: "e1", title: "Edited Event" }),
        ).rejects.toThrow("Event update failed");
        await expect(
          projectHook.current.mutateAsync({ id: "p1" }),
        ).rejects.toThrow("Project archive failed");
      });

      const mutations = client.getMutationCache().getAll();
      expect(mutations).toHaveLength(5);
      for (const m of mutations) {
        const ctx = m.state.context as Record<string, unknown>;
        expect(ctx.rollback).toBeDefined();
        expect(ctx).not.toHaveProperty("snapshot");
        expect(ctx).not.toHaveProperty("previousProjects");
        expect(ctx).not.toHaveProperty("previousHabits");
        expect(ctx).not.toHaveProperty("deletedTask");
      }

      expect(
        client.getQueryData<Task[]>(["tasks", { projectId: "all" }])?.[0]
          .content,
      ).toBe("Original");
      expect(
        client.getQueryData<HabitWithEntries[]>([
          "habits",
          { includeArchived: false, isGuestMode: false },
        ])?.[0].name,
      ).toBe("Original Habit");
      expect(
        client.getQueryData<CalendarEvent[]>(["calendar-events", false])?.[0]
          .title,
      ).toBe("Original Event");
      expect(useCalendarStore.getState().events[0].title).toBe(
        "Original Event",
      );
      expect(client.getQueryData<Project[]>(["projects", false])?.[0].id).toBe(
        "p1",
      );
      // Each of the 5 distinct errors emitted exactly 1 toast (no duplicate hook+cache toasts)
      expect(mockNotifyError).toHaveBeenCalledTimes(5);

      updateTaskSpy.mockRestore();
      deleteTaskSpy.mockRestore();
      updateHabitSpy.mockRestore();
      updateEventSpy.mockRestore();
      archiveProjectSpy.mockRestore();
    });

    it("reverts previously-undefined optional fields across JSON reload", async () => {
      const task = makeTask({ id: "t-opt", content: "Original" });
      delete task.reminder_days;

      const client1 = makeTestClient();
      const previousFields = capturePreviousFields(task, {
        reminder_days: 3,
      });
      client1.setQueryData(
        ["tasks", { projectId: "all" }],
        [{ ...task, reminder_days: 3 }],
      );

      client1.getMutationCache().build(
        client1,
        { mutationKey: ["updateTask"] },
        {
          status: "pending",
          isPaused: true,
          variables: { id: "t-opt", reminder_days: 3 },
          context: {
            rollback: {
              kind: "patchTask",
              id: "t-opt",
              parentId: null,
              previousFields,
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
        },
      );

      const dehydrated = JSON.parse(JSON.stringify(dehydrate(client1)));
      const client2 = makeTestClient({
        updateTask: async () => {
          throw new Error("Validation error");
        },
      });
      hydrate(client2, dehydrated);

      await client2.resumePausedMutations();

      const restored = client2.getQueryData<Task[]>([
        "tasks",
        { projectId: "all" },
      ])?.[0];
      expect(restored?.reminder_days).toBeUndefined();
      expect("reminder_days" in (restored ?? {})).toBe(false);
    });

    it("removes rolled-back subtask from cached parent detail ['task', parentId].subtasks", async () => {
      const parent = makeTask({
        id: "parent-1",
        content: "Parent",
        subtasks: [{ id: "temp-sub", is_completed: false }],
      });
      const subtask = makeTask({
        id: "temp-sub",
        parent_id: "parent-1",
        content: "New subtask",
      });

      const client1 = makeTestClient();
      client1.setQueryData(["tasks", { projectId: "all" }], [parent]);
      client1.setQueryData(["task", "parent-1"], parent);
      client1.setQueryData(["subtasks", "parent-1"], [subtask]);

      client1.getMutationCache().build(
        client1,
        { mutationKey: ["createTask"] },
        {
          status: "pending",
          isPaused: true,
          variables: { content: "New subtask", parent_id: "parent-1" },
          context: {
            rollback: {
              kind: "createTask",
              clientId: "temp-sub",
              parentId: "parent-1",
            },
          },
          data: undefined,
          error: null,
          failureCount: 0,
          failureReason: null,
          submittedAt: Date.now(),
        },
      );

      const dehydrated = JSON.parse(JSON.stringify(dehydrate(client1)));
      const client2 = makeTestClient({
        createTask: async () => {
          throw new Error("Server error");
        },
      });
      hydrate(client2, dehydrated);

      await client2.resumePausedMutations();

      expect(
        client2.getQueryData<Task>(["task", "parent-1"])?.subtasks,
      ).toEqual([]);
    });
  });
});
