import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockStore } from "@/lib/mock/mock-store";
import { taskMutations } from "@/lib/mutations/task";
import { habitMutations } from "@/lib/mutations/habit";
import { useReorderTasks } from "@/lib/hooks/useTaskMutations";

describe("guest reorder batching", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("kanso_guest_mode", "true");
    mockStore.clearData();
  });

  it("taskMutations.reorder persists all day_order updates with a single localStorage write", async () => {
    const t1 = mockStore.addTask({
      content: "Task 1",
      day_order: 0,
      priority: 4,
      is_completed: false,
      is_evening: false,
      due_date: null,
      do_date: null,
      project_id: null,
      parent_id: null,
      description: null,
      recurrence: null,
      recurring_series_id: null,
      google_event_id: null,
      google_etag: null,
      completed_at: null,
    });
    const t2 = mockStore.addTask({
      content: "Task 2",
      day_order: 1,
      priority: 4,
      is_completed: false,
      is_evening: false,
      due_date: null,
      do_date: null,
      project_id: null,
      parent_id: null,
      description: null,
      recurrence: null,
      recurring_series_id: null,
      google_event_id: null,
      google_etag: null,
      completed_at: null,
    });
    const t3 = mockStore.addTask({
      content: "Task 3",
      day_order: 2,
      priority: 4,
      is_completed: false,
      is_evening: false,
      due_date: null,
      do_date: null,
      project_id: null,
      parent_id: null,
      description: null,
      recurrence: null,
      recurring_series_id: null,
      google_event_id: null,
      google_etag: null,
      completed_at: null,
    });

    const setItemSpy = vi.spyOn(localStorage, "setItem");
    setItemSpy.mockClear();

    await taskMutations.reorder([
      { id: t1.id, day_order: 2 },
      { id: t2.id, day_order: 0 },
      { id: t3.id, day_order: 1 },
    ]);

    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(mockStore.getTask(t1.id)?.day_order).toBe(2);
    expect(mockStore.getTask(t2.id)?.day_order).toBe(0);
    expect(mockStore.getTask(t3.id)?.day_order).toBe(1);

    setItemSpy.mockRestore();
  });

  it("habitMutations.reorder persists all sort_order updates with a single localStorage write", async () => {
    const h1 = mockStore.addHabit({
      name: "Habit 1",
      description: null,
      color: "#000000",
      icon: "star",
      archived_at: null,
      start_date: null,
    });
    const h2 = mockStore.addHabit({
      name: "Habit 2",
      description: null,
      color: "#000000",
      icon: "star",
      archived_at: null,
      start_date: null,
    });
    const h3 = mockStore.addHabit({
      name: "Habit 3",
      description: null,
      color: "#000000",
      icon: "star",
      archived_at: null,
      start_date: null,
    });

    const setItemSpy = vi.spyOn(localStorage, "setItem");
    setItemSpy.mockClear();

    await habitMutations.reorder([
      { id: h1.id, sort_order: 2 },
      { id: h2.id, sort_order: 0 },
      { id: h3.id, sort_order: 1 },
    ]);

    expect(setItemSpy).toHaveBeenCalledTimes(1);
    const habits = mockStore.getHabits();
    expect(habits.find((h) => h.id === h1.id)?.sort_order).toBe(2);
    expect(habits.find((h) => h.id === h2.id)?.sort_order).toBe(0);
    expect(habits.find((h) => h.id === h3.id)?.sort_order).toBe(1);

    setItemSpy.mockRestore();
  });

  it("useReorderTasks only invalidates order-dependent queries on settle", async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        children,
      );

    const { result } = renderHook(() => useReorderTasks(), { wrapper });
    result.current.mutate([]);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const invalidatedKeys = invalidateSpy.mock.calls.map(
      (call) => (call[0] as { queryKey?: unknown[] })?.queryKey?.[0],
    );
    expect(invalidatedKeys).toEqual(["tasks", "subtasks"]);
  });
});
