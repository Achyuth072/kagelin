import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Task } from "@/lib/types/task";
import React from "react";
import {
  useBatchUpdateTasks,
  useBatchDeleteTasks,
} from "@/lib/hooks/useTaskMutations";
import { mockStore } from "@/lib/mock/mock-store";
import { taskMutations } from "@/lib/mutations/task";

const mockAuth = vi.hoisted(() => ({
  isGuestMode: false,
  user: { id: "test-user" },
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => mockAuth,
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/telemetry/client", () => ({
  trackTelemetry: vi.fn(),
}));

vi.mock("@/lib/notify", () => {
  const fn = vi.fn();
  return { notify: Object.assign(fn, { error: vi.fn() }) };
});

vi.mock("@/lib/utils/mutation-error", () => ({
  handleMutationError: vi.fn(),
}));

const makeTask = (id: string, extra: Partial<Task> = {}): Task =>
  ({
    id,
    content: `Task ${id}`,
    description: null,
    user_id: "test-user",
    project_id: null,
    parent_id: null,
    priority: 4,
    due_date: null,
    do_date: null,
    is_evening: false,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    ...extra,
  }) as Task;

const createWrapper = (queryClient: QueryClient) => {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    );
  };
};

describe("useBatchTaskMutations", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    mockAuth.isGuestMode = false;
  });

  describe("Guest mode operations", () => {
    beforeEach(() => {
      mockAuth.isGuestMode = true;
      localStorage.setItem("kanso_guest_mode", "true");
    });

    it("performs synchronous batch updates in guest mode via mockStore", async () => {
      const task1 = mockStore.addTask({ content: "Guest Task 1", priority: 4 });
      const task2 = mockStore.addTask({ content: "Guest Task 2", priority: 4 });

      const initialTasks = [
        makeTask(task1.id, { priority: 4 }),
        makeTask(task2.id, { priority: 4 }),
      ];
      queryClient.setQueryData(["tasks"], initialTasks);

      const { result } = renderHook(() => useBatchUpdateTasks(), {
        wrapper: createWrapper(queryClient),
      });

      await act(async () => {
        await result.current.mutateAsync({
          ids: [task1.id, task2.id],
          updates: {
            priority: 1,
            do_date: "2026-11-29",
          },
        });
      });

      // Verify mockStore was updated
      const updated1 = mockStore.getTask(task1.id);
      const updated2 = mockStore.getTask(task2.id);
      expect(updated1?.priority).toBe(1);
      expect(updated1?.do_date).toBe("2026-11-29");
      expect(updated2?.priority).toBe(1);
      expect(updated2?.do_date).toBe("2026-11-29");

      // Verify query cache
      const cached = queryClient.getQueryData<Task[]>(["tasks"]);
      expect(cached?.find((t) => t.id === task1.id)?.priority).toBe(1);
      expect(cached?.find((t) => t.id === task2.id)?.priority).toBe(1);

      // Clean up mockStore
      mockStore.deleteTasks([task1.id, task2.id]);
    });

    it("performs batch deletion in guest mode via mockStore", async () => {
      const task1 = mockStore.addTask({ content: "To Delete 1" });
      const task2 = mockStore.addTask({ content: "To Delete 2" });

      const initialTasks = [makeTask(task1.id), makeTask(task2.id)];
      queryClient.setQueryData(["tasks"], initialTasks);

      const { result } = renderHook(() => useBatchDeleteTasks(), {
        wrapper: createWrapper(queryClient),
      });

      await act(async () => {
        await result.current.mutateAsync([task1.id, task2.id]);
      });

      // Verify mockStore deleted them
      expect(mockStore.getTask(task1.id)).toBeNull();
      expect(mockStore.getTask(task2.id)).toBeNull();

      // Verify query cache
      const cached = queryClient.getQueryData<Task[]>(["tasks"]);
      expect(cached?.some((t) => t.id === task1.id)).toBe(false);
      expect(cached?.some((t) => t.id === task2.id)).toBe(false);
    });
  });

  describe("Optimistic updates and rollback safety", () => {
    beforeEach(() => {
      mockAuth.isGuestMode = false;
      localStorage.removeItem("kanso_guest_mode");
    });

    it("applies optimistic update immediately and rolls back cache when batch update fails", async () => {
      const taskA = makeTask("task-a", { priority: 4, do_date: null });
      const taskB = makeTask("task-b", { priority: 4, do_date: null });
      const subtaskC = makeTask("subtask-c", {
        parent_id: "task-a",
        is_completed: false,
      });

      queryClient.setQueryData(["tasks"], [taskA, taskB]);
      queryClient.setQueryData(["subtasks", "task-a"], [subtaskC]);
      queryClient.setQueryData(["task", "task-a"], taskA);

      // Spy on taskMutations.batchUpdate to simulate failure
      const batchUpdateSpy = vi
        .spyOn(taskMutations, "batchUpdate")
        .mockRejectedValue(new Error("Supabase batch update network failure"));

      const { result } = renderHook(() => useBatchUpdateTasks(), {
        wrapper: createWrapper(queryClient),
      });

      let mutationError: Error | null = null;
      await act(async () => {
        try {
          await result.current.mutateAsync({
            ids: ["task-a", "subtask-c"],
            updates: {
              priority: 1,
              do_date: "2026-11-29",
              is_completed: true,
            },
          });
        } catch (err) {
          mutationError = err as Error;
        }
      });

      expect(mutationError).toBeDefined();
      expect(batchUpdateSpy).toHaveBeenCalledTimes(1);

      // Verify rollback restored the original state
      await waitFor(() => {
        const tasks = queryClient.getQueryData<Task[]>(["tasks"]);
        expect(tasks?.find((t) => t.id === "task-a")?.priority).toBe(4);
        expect(tasks?.find((t) => t.id === "task-a")?.do_date).toBeNull();

        const subtasks = queryClient.getQueryData<Task[]>([
          "subtasks",
          "task-a",
        ]);
        expect(subtasks?.find((t) => t.id === "subtask-c")?.is_completed).toBe(
          false,
        );

        const singleTask = queryClient.getQueryData<Task | null>([
          "task",
          "task-a",
        ]);
        expect(singleTask?.priority).toBe(4);
      });

      batchUpdateSpy.mockRestore();
    });

    it("applies optimistic deletion immediately and rolls back cache when batch delete fails", async () => {
      const taskA = makeTask("task-a");
      const taskB = makeTask("task-b");
      const taskC = makeTask("task-c");

      queryClient.setQueryData(["tasks"], [taskA, taskB, taskC]);
      queryClient.setQueryData(["task", "task-a"], taskA);

      // Spy on taskMutations.deleteMany to simulate failure
      const deleteManySpy = vi
        .spyOn(taskMutations, "deleteMany")
        .mockRejectedValue(new Error("Supabase delete failed"));

      const { result } = renderHook(() => useBatchDeleteTasks(), {
        wrapper: createWrapper(queryClient),
      });

      let mutationError: Error | null = null;
      await act(async () => {
        try {
          await result.current.mutateAsync(["task-a", "task-b"]);
        } catch (err) {
          mutationError = err as Error;
        }
      });

      expect(mutationError).toBeDefined();
      expect(deleteManySpy).toHaveBeenCalledTimes(1);

      // Verify rollback restored all deleted tasks in the cache
      await waitFor(() => {
        const tasks = queryClient.getQueryData<Task[]>(["tasks"]);
        expect(tasks?.map((t) => t.id)).toEqual(["task-a", "task-b", "task-c"]);

        const singleTask = queryClient.getQueryData<Task | null>([
          "task",
          "task-a",
        ]);
        expect(singleTask?.id).toBe("task-a");
      });

      deleteManySpy.mockRestore();
    });
  });
});
