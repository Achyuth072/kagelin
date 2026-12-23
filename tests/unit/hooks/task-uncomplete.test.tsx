import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import type { Task } from "@/lib/types/task";
import { createAppMutationCache } from "@/lib/query-mutation-cache";
import { useToggleTask, useUpdateTask } from "@/lib/hooks/useTaskMutations";
import { taskMutations } from "@/lib/mutations/task";
import { mockStore } from "@/lib/mock/mock-store";
import { VersionConflictError } from "@/lib/data/errors";
import { getDataAdapter } from "@/lib/data";

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    isGuestMode: false,
    loading: false,
  }),
}));

vi.mock("@/lib/data", () => ({
  getDataAdapter: vi.fn(),
}));

vi.mock("@/lib/notify", () => ({
  notify: Object.assign(vi.fn(), {
    info: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
  }),
}));

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: `Task ${id}`,
    description: null,
    priority: 4,
    due_date: null,
    do_date: null,
    is_evening: false,
    day_part: null,
    is_completed: true,
    completed_at: "2026-12-17T10:00:00.000Z",
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    reminder_days: 127,
    google_event_id: null,
    google_etag: null,
    version: 1,
    created_at: "2026-12-16T10:00:00.000Z",
    updated_at: "2026-12-17T10:00:00.000Z",
    ...overrides,
  };
}

function createTestClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    mutationCache: createAppMutationCache(() => client),
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return client;
}

describe("Task uncomplete paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.removeItem("kanso_guest_mode");
    mockStore.clearData();
  });

  it("useToggleTask picks the highest cached version across query slices so a stale inactive slice cannot cause a 412 rollback", async () => {
    const queryClient = createTestClient();
    const serverTask = makeTask("t-stale", {
      is_completed: true,
      completed_at: "2026-12-18T09:00:00.000Z",
      version: 2,
    });

    // Earlier inactive slice still has stale version 1; active slice has fresh version 2.
    const staleSliceKey = [
      "tasks",
      {
        projectId: "all",
        showCompleted: false,
        filter: undefined,
        isGuestMode: false,
      },
    ];
    const freshSliceKey = [
      "tasks",
      {
        projectId: undefined,
        showCompleted: true,
        filter: undefined,
        isGuestMode: false,
      },
    ];
    queryClient.setQueryData(staleSliceKey, [
      makeTask("t-stale", {
        is_completed: false,
        completed_at: null,
        version: 1,
      }),
    ]);
    queryClient.setQueryData(freshSliceKey, [serverTask]);

    const updateTask = vi.fn(
      async (
        id: string,
        updates: Record<string, unknown>,
        options?: { expectedVersion?: number },
      ) => {
        if (options?.expectedVersion !== 2) {
          throw new VersionConflictError({
            entityType: "task",
            entityId: id,
            expectedVersion: options?.expectedVersion ?? 0,
            actualVersion: 2,
          });
        }
        return {
          ...serverTask,
          ...updates,
          version: 3,
        };
      },
    );

    vi.mocked(getDataAdapter).mockReturnValue({
      tasks: {
        getTask: vi.fn().mockResolvedValue(serverTask),
        updateTask,
      },
    } as unknown as ReturnType<typeof getDataAdapter>);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useToggleTask(), { wrapper });

    await act(async () => {
      result.current.mutate({ id: "t-stale", is_completed: false });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(updateTask).toHaveBeenCalledWith(
      "t-stale",
      expect.objectContaining({
        is_completed: false,
        completed_at: null,
      }),
      { expectedVersion: 2 },
    );
    const updated = queryClient.getQueryData<Task[]>(freshSliceKey)?.[0];
    expect(updated?.is_completed).toBe(false);
    expect(updated?.completed_at).toBeNull();
    expect(updated?.do_date).toBeNull();
  });

  it("useUpdateTask clears completed_at when uncompleting via is_completed: false", async () => {
    const queryClient = createTestClient();
    const serverTask = makeTask("t-update-uncomplete", {
      is_completed: true,
      completed_at: "2026-12-17T10:00:00.000Z",
      version: 2,
    });

    const sliceKey = [
      "tasks",
      {
        projectId: undefined,
        showCompleted: true,
        filter: undefined,
        isGuestMode: false,
      },
    ];
    queryClient.setQueryData(sliceKey, [serverTask]);

    const updateTask = vi.fn(
      async (_id: string, updates: Record<string, unknown>) => ({
        ...serverTask,
        ...updates,
        version: 3,
      }),
    );

    vi.mocked(getDataAdapter).mockReturnValue({
      tasks: {
        getTask: vi.fn().mockResolvedValue(serverTask),
        updateTask,
      },
    } as unknown as ReturnType<typeof getDataAdapter>);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    await act(async () => {
      result.current.mutate({ id: "t-update-uncomplete", is_completed: false });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(updateTask).toHaveBeenCalledWith(
      "t-update-uncomplete",
      expect.objectContaining({
        is_completed: false,
        completed_at: null,
      }),
      { expectedVersion: 2 },
    );
    const updated = queryClient.getQueryData<Task[]>(sliceKey)?.[0];
    expect(updated?.is_completed).toBe(false);
    expect(updated?.completed_at).toBeNull();
    expect(updated?.do_date).toBeNull();
  });

  it("taskMutations.update clears completed_at in guest mode (mockStore) when uncompleting", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    mockStore.addTask({
      id: "guest-uncomplete-1",
      content: "Guest completed task",
      is_completed: true,
      completed_at: "2026-12-17T10:00:00.000Z",
      do_date: null,
      due_date: null,
    });

    const updated = await taskMutations.update({
      id: "guest-uncomplete-1",
      is_completed: false,
    });

    expect(updated.is_completed).toBe(false);
    expect(updated.completed_at).toBeNull();
    expect(updated.do_date).toBeNull();
  });
});
