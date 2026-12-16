import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordNotFoundError, VersionConflictError } from "@/lib/data/errors";
import { CONTENT_KEY_UNAVAILABLE_CODE } from "@/lib/supabase/wrapClient";
import {
  conflictCopyStore,
  type ConflictCopy,
} from "@/lib/sync/conflict-copies";
import {
  applyConflictCopy,
  buildConflictFieldDiffs,
  formatConflictTextForClipboard,
  resolveServerRecord,
} from "@/lib/sync/conflict-resolution";

const {
  idbStore,
  mockAdapter,
  mockTaskMutations,
  mockHabitMutations,
  mockProjectMutations,
  mockCalendarEventMutations,
} = vi.hoisted(() => ({
  idbStore: new Map<string, unknown>(),
  mockAdapter: {
    tasks: {
      getTask: vi.fn(),
      getProject: vi.fn(),
    },
    habits: {
      listHabits: vi.fn(),
    },
    calendar: {
      getEvent: vi.fn(),
    },
  },
  mockTaskMutations: {
    update: vi.fn(),
    toggle: vi.fn(),
  },
  mockHabitMutations: {
    update: vi.fn(),
  },
  mockProjectMutations: {
    update: vi.fn(),
    archive: vi.fn(),
  },
  mockCalendarEventMutations: {
    update: vi.fn(),
  },
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn((key: string) => Promise.resolve(idbStore.get(key))),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => mockAdapter,
}));

vi.mock("@/lib/mutations/task", () => ({
  taskMutations: mockTaskMutations,
}));
vi.mock("@/lib/mutations/habit", () => ({
  habitMutations: mockHabitMutations,
}));
vi.mock("@/lib/mutations/project", () => ({
  projectMutations: mockProjectMutations,
}));
vi.mock("@/lib/mutations/calendar-event", () => ({
  calendarEventMutations: mockCalendarEventMutations,
}));

function makeCopy(overrides: Partial<ConflictCopy> = {}): ConflictCopy {
  return {
    key: "task:t-1",
    entityType: "task",
    entityId: "t-1",
    displayTitle: "Buy milk",
    losingPatch: { content: "Buy oat milk", priority: 1 },
    includesToggle: false,
    expectedVersion: 1,
    actualVersion: 2,
    detectedAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

describe("conflict-resolution", () => {
  let queryClient: QueryClient;

  beforeEach(async () => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await conflictCopyStore.clear();
  });

  describe("resolveServerRecord", () => {
    it("reads from TanStack Query cache first without calling DataAdapter", async () => {
      queryClient.setQueryData(
        ["tasks"],
        [{ id: "t-1", content: "Server milk", priority: 4, version: 5 }],
      );

      const result = await resolveServerRecord(queryClient, makeCopy());

      expect(result).toEqual({
        status: "found",
        record: { id: "t-1", content: "Server milk", priority: 4, version: 5 },
        version: 5,
        title: "Server milk",
      });
      expect(mockAdapter.tasks.getTask).not.toHaveBeenCalled();
    });

    it("falls back to on-demand DataAdapter fetch for uncached task, habit (including archived), project, and event", async () => {
      mockAdapter.tasks.getTask.mockResolvedValueOnce({
        id: "t-1",
        content: "Fetched task",
        version: 3,
      });
      const taskRes = await resolveServerRecord(queryClient, makeCopy());
      expect(taskRes.status).toBe("found");
      expect(mockAdapter.tasks.getTask).toHaveBeenCalledWith("t-1");

      mockAdapter.habits.listHabits.mockResolvedValueOnce([
        { id: "h-1", name: "Meditate", archived_at: "2026-01-01", version: 4 },
      ]);
      const habitRes = await resolveServerRecord(
        queryClient,
        makeCopy({
          key: "habit:h-1",
          entityType: "habit",
          entityId: "h-1",
          losingPatch: { name: "Meditate 10m" },
        }),
      );
      expect(habitRes.status).toBe("found");
      expect(mockAdapter.habits.listHabits).toHaveBeenCalledWith({
        includeArchived: true,
      });

      mockAdapter.tasks.getProject.mockResolvedValueOnce({
        id: "p-1",
        name: "Work",
        version: 2,
      });
      const projRes = await resolveServerRecord(
        queryClient,
        makeCopy({
          key: "project:p-1",
          entityType: "project",
          entityId: "p-1",
          losingPatch: { name: "Work 2" },
        }),
      );
      expect(projRes.status).toBe("found");
      expect(mockAdapter.tasks.getProject).toHaveBeenCalledWith("p-1");

      mockAdapter.calendar.getEvent.mockResolvedValueOnce({
        id: "e-1",
        title: "Standup",
        is_archived: false,
        version: 6,
      });
      const eventRes = await resolveServerRecord(
        queryClient,
        makeCopy({
          key: "event:e-1",
          entityType: "event",
          entityId: "e-1",
          losingPatch: { title: "Daily Standup" },
        }),
      );
      expect(eventRes.status).toBe("found");
      expect(mockAdapter.calendar.getEvent).toHaveBeenCalledWith("e-1");
    });

    it("treats missing rows and soft-deleted local CalendarEvents as deleted unless unarchiving", async () => {
      mockAdapter.tasks.getTask.mockResolvedValueOnce(null);
      const missingRes = await resolveServerRecord(queryClient, makeCopy());
      expect(missingRes).toEqual({ status: "deleted" });

      mockAdapter.calendar.getEvent.mockResolvedValueOnce({
        id: "e-1",
        title: "Old",
        is_archived: true,
        version: 3,
      });
      const archivedEventRes = await resolveServerRecord(
        queryClient,
        makeCopy({
          key: "event:e-1",
          entityType: "event",
          entityId: "e-1",
          losingPatch: { title: "Edited" },
        }),
      );
      expect(archivedEventRes).toEqual({ status: "deleted" });

      mockAdapter.calendar.getEvent.mockResolvedValueOnce({
        id: "e-1",
        title: "Old",
        is_archived: true,
        version: 3,
      });
      const unarchiveEventRes = await resolveServerRecord(
        queryClient,
        makeCopy({
          key: "event:e-1",
          entityType: "event",
          entityId: "e-1",
          losingPatch: { is_archived: false },
        }),
      );
      expect(unarchiveEventRes.status).toBe("found");
    });

    it("returns error status when on-demand fetch throws", async () => {
      mockAdapter.tasks.getTask.mockRejectedValueOnce(
        new Error("Network error"),
      );
      const res = await resolveServerRecord(queryClient, makeCopy());
      expect(res.status).toBe("error");
      if (res.status === "error") {
        expect(res.message).toBe("Network error");
      }
    });
  });

  describe("buildConflictFieldDiffs & formatConflictTextForClipboard", () => {
    it("renders only fields in losingPatch and displays Can't be read for unreadable server fields", () => {
      const copy = makeCopy({
        losingPatch: { content: "My task", description: "My notes" },
      });
      const serverRow = {
        id: "t-1",
        content: null,
        description: "Server notes",
        priority: 2,
        unreadable: ["content"],
      };

      const diffs = buildConflictFieldDiffs(copy, serverRow);
      expect(diffs).toHaveLength(2);
      expect(diffs[0]).toMatchObject({
        field: "content",
        label: "Task",
        serverValue: "Can't be read",
        yoursValue: "My task",
        isTextField: true,
      });
      expect(diffs[1]).toMatchObject({
        field: "description",
        label: "Description",
        serverValue: "Server notes",
        yoursValue: "My notes",
        isTextField: true,
      });
    });

    it("copies losing text fields when present, or all changed fields otherwise", () => {
      const textCopy = makeCopy({
        losingPatch: { content: "Write docs", priority: 1 },
      });
      expect(formatConflictTextForClipboard(textCopy)).toBe("Write docs");

      const nonTextCopy = makeCopy({
        losingPatch: { priority: 1, is_completed: true },
      });
      expect(formatConflictTextForClipboard(nonTextCopy)).toBe(
        "Priority: P1\nCompleted: Completed",
      );
    });
  });

  describe("applyConflictCopy", () => {
    it("replays single update, removes conflict copy, and invalidates queries", async () => {
      const copy = makeCopy();
      await conflictCopyStore.record({
        entityType: copy.entityType,
        entityId: copy.entityId,
        displayTitle: copy.displayTitle,
        losingPatch: copy.losingPatch,
        expectedVersion: copy.expectedVersion,
        actualVersion: copy.actualVersion,
      });
      mockTaskMutations.update.mockResolvedValueOnce({ id: "t-1", version: 3 });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

      const res = await applyConflictCopy(queryClient, copy, 2);

      expect(res).toEqual({ status: "applied" });
      expect(mockTaskMutations.update).toHaveBeenCalledWith({
        id: "t-1",
        content: "Buy oat milk",
        priority: 1,
        expectedVersion: 2,
      });
      expect(conflictCopyStore.getSnapshot()).toHaveLength(0);
      expect(invalidateSpy).toHaveBeenCalled();
    });

    it("chains updateTask -> toggleTask and narrows conflict copy immediately after step 1 if step 2 fails", async () => {
      await conflictCopyStore.record({
        entityType: "task",
        entityId: "t-1",
        displayTitle: "Recurring",
        losingPatch: {
          content: "Updated content",
          is_completed: true,
          completed_at: "2026-01-01T00:00:00.000Z",
        },
        includesToggle: true,
        expectedVersion: 1,
        actualVersion: 2,
      });
      const copy = conflictCopyStore.getSnapshot()[0];

      mockTaskMutations.update.mockResolvedValueOnce({ id: "t-1", version: 3 });
      mockTaskMutations.toggle.mockRejectedValueOnce(
        new Error("Recurring generation failed"),
      );

      const res = await applyConflictCopy(queryClient, copy, 2);

      expect(res).toEqual({
        status: "error",
        message: "Recurring generation failed",
      });
      expect(mockTaskMutations.update).toHaveBeenCalledWith({
        id: "t-1",
        content: "Updated content",
        expectedVersion: 2,
      });
      expect(mockTaskMutations.toggle).toHaveBeenCalledWith({
        id: "t-1",
        is_completed: true,
        expectedVersion: 3,
      });
      // Narrowed immediately to { is_completed: true } at version 3!
      const remaining = conflictCopyStore.getSnapshot();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].losingPatch).toEqual({ is_completed: true });
      expect(remaining[0].includesToggle).toBe(true);
      expect(remaining[0].actualVersion).toBe(3);
    });

    it("updates actualVersion on secondary 412 and keeps conflict copy intact", async () => {
      await conflictCopyStore.record({
        entityType: "task",
        entityId: "t-1",
        displayTitle: "Task",
        losingPatch: { content: "Mine" },
        expectedVersion: 1,
        actualVersion: 2,
      });
      const copy = conflictCopyStore.getSnapshot()[0];

      mockTaskMutations.update.mockRejectedValueOnce(
        new VersionConflictError({
          entityType: "task",
          entityId: "t-1",
          expectedVersion: 2,
          actualVersion: 4,
        }),
      );
      mockAdapter.tasks.getTask.mockResolvedValueOnce({
        id: "t-1",
        content: "Latest server",
        version: 4,
      });

      const res = await applyConflictCopy(queryClient, copy, 2);

      expect(res).toEqual({ status: "conflict", actualVersion: 4 });
      const remaining = conflictCopyStore.getSnapshot();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].actualVersion).toBe(4);
    });

    it("returns deleted on 404 and content_key_unavailable on ContentKeyUnavailableError", async () => {
      const copy = makeCopy();
      mockTaskMutations.update.mockRejectedValueOnce(
        new RecordNotFoundError({ entityType: "task", entityId: "t-1" }),
      );
      const res404 = await applyConflictCopy(queryClient, copy, 2);
      expect(res404).toEqual({ status: "deleted" });

      mockTaskMutations.update.mockRejectedValueOnce(
        Object.assign(new Error("Locked"), {
          code: CONTENT_KEY_UNAVAILABLE_CODE,
        }),
      );
      const resLocked = await applyConflictCopy(queryClient, copy, 2);
      expect(resLocked).toEqual({ status: "content_key_unavailable" });
    });
  });

  describe("review fix regressions", () => {
    it("falls back to adapter fetch when cached record version lags behind actualVersion", async () => {
      queryClient.setQueryData(
        ["tasks", {}],
        [{ id: "t-1", content: "Stale cached title", version: 1 }],
      );
      mockAdapter.tasks.getTask.mockResolvedValueOnce({
        id: "t-1",
        content: "Fresh server title",
        version: 3,
      });

      const resolved = await resolveServerRecord(
        queryClient,
        makeCopy({ expectedVersion: 1, actualVersion: 3 }),
      );

      expect(mockAdapter.tasks.getTask).toHaveBeenCalledWith("t-1");
      expect(resolved).toEqual({
        status: "found",
        record: { id: "t-1", content: "Fresh server title", version: 3 },
        version: 3,
        title: "Fresh server title",
      });
    });

    it("formats date-only and ISO datetime fields into human-readable dates", () => {
      const copy = makeCopy({
        losingPatch: {
          due_date: "2026-06-15",
          start_time: "2026-06-15T14:30:00",
        },
      });
      const diffs = buildConflictFieldDiffs(copy, {
        id: "t-1",
        due_date: "2026-06-20",
        start_time: "2026-06-20T09:00:00",
      });

      expect(diffs).toEqual([
        {
          field: "due_date",
          label: "Due date",
          serverValue: "Jun 20, 2026",
          yoursValue: "Jun 15, 2026",
          isTextField: false,
        },
        {
          field: "start_time",
          label: "Start time",
          serverValue: "Jun 20, 2026, 9:00 AM",
          yoursValue: "Jun 15, 2026, 2:30 PM",
          isTextField: false,
        },
      ]);
    });
  });
});
