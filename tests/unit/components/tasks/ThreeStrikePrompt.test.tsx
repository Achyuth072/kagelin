import React from "react";
import {
  act,
  render,
  renderHook,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThreeStrikePrompt } from "@/components/tasks/ThreeStrikePrompt";
import { useUiStore } from "@/lib/store/uiStore";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { useUpdateTask } from "@/lib/hooks/useTaskMutations";
import { taskMutations } from "@/lib/mutations/task";
import { mockStore } from "@/lib/mock/mock-store";
import type { Task } from "@/lib/types/task";

const { mockCreateMutate, mockUpdateMutate, mockDeleteMutate } = vi.hoisted(
  () => ({
    mockCreateMutate: vi.fn(),
    mockUpdateMutate: vi.fn(),
    mockDeleteMutate: vi.fn(),
  }),
);

let mockTasksData: Task[] = [];

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: mockTasksData }),
}));

vi.mock("@/lib/hooks/useTaskMutations", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/hooks/useTaskMutations")>();
  return {
    ...actual,
    useCreateTask: () => ({ mutate: mockCreateMutate, isPending: false }),
    useDeleteTask: () => ({ mutate: mockDeleteMutate, isPending: false }),
  };
});

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: "proj-1",
    parent_id: null,
    content: "Write Q4 strategy memo",
    description: null,
    priority: 2,
    due_date: "2026-12-30",
    do_date: "2026-12-20",
    is_evening: true,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    postpone_count: 3,
    original_do_date: "2026-12-10",
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

function ModalOpenObserver() {
  const isOpen = useIsAnyModalOpen();
  return <span data-testid="modal-open-flag">{String(isOpen)}</span>;
}

describe("ThreeStrikePrompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("kanso_guest_mode", "true");
    mockStore.clearData();
    mockTasksData = [makeTask()];
    useUiStore.setState({
      dayCutOpen: false,
      threeStrikePrompt: null,
      activeDialogCount: 0,
      openDialogIds: {},
    });
  });

  it("renders calm reflective copy, isolates modal hotkeys, and handles Break it down, Move anyway, Someday, and Drop", () => {
    useUiStore.setState({
      threeStrikePrompt: {
        taskId: "task-1",
        postponeCount: 3,
        originalDoDate: "2026-12-10",
      },
    });

    const queryClient = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ModalOpenObserver />
        <ThreeStrikePrompt />
      </QueryClientProvider>,
    );

    expect(
      screen.getByText("Moved 3 times since Dec 10. What helps most?"),
    ).toBeInTheDocument();
    expect(screen.getByText("Write Q4 strategy memo")).toBeInTheDocument();
    expect(screen.getByTestId("modal-open-flag")).toHaveTextContent("true");

    // 1. Inline Break it down creates a concrete Step with parent_id and closes prompt
    const stepInput = screen.getByLabelText("First step");
    fireEvent.change(stepInput, {
      target: { value: "Outline 3 bullet points" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Break it down" }));

    expect(mockCreateMutate).toHaveBeenCalledWith({
      content: "Outline 3 bullet points",
      project_id: "proj-1",
      parent_id: "task-1",
      priority: 4,
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    // 2. Move anyway closes without modifying or deleting the task
    act(() => {
      useUiStore.setState({
        threeStrikePrompt: {
          taskId: "task-1",
          postponeCount: 6,
          originalDoDate: null,
        },
      });
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <ModalOpenObserver />
        <ThreeStrikePrompt />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText("Moved 6 times. What helps most?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move anyway" }));
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();
    expect(mockDeleteMutate).not.toHaveBeenCalled();

    // 3. Drop deletes cleanly and closes
    act(() => {
      useUiStore.setState({
        threeStrikePrompt: {
          taskId: "task-1",
          postponeCount: 9,
          originalDoDate: "2026-12-10",
        },
      });
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <ModalOpenObserver />
        <ThreeStrikePrompt />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Drop" }));
    expect(mockDeleteMutate).toHaveBeenCalledWith("task-1");
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();
  });

  it("Someday clears only do_date (preserving due_date)", async () => {
    const [created] = mockStore.addTasks([
      {
        content: "Tax filing",
        do_date: "2026-12-20",
        due_date: "2026-12-31",
        is_evening: true,
        postpone_count: 3,
        original_do_date: "2026-12-10",
      },
    ]);
    mockTasksData = [created];

    const updateSpy = vi
      .spyOn(taskMutations, "update")
      .mockImplementation(async (updates) => {
        mockUpdateMutate(updates);
        return { ...created, ...updates } as Task;
      });

    useUiStore.setState({
      threeStrikePrompt: {
        taskId: created.id,
        postponeCount: 3,
        originalDoDate: "2026-12-10",
      },
    });

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <ThreeStrikePrompt />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Someday" }));

    await waitFor(() => {
      expect(mockUpdateMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          id: created.id,
          do_date: null,
          is_evening: false,
        }),
      );
    });
    expect(mockUpdateMutate.mock.calls[0][0]).not.toHaveProperty("due_date");
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();
    updateSpy.mockRestore();
  });

  it("opens 3-Strike prompt only on multiples of 3 (3, 6) and suppresses when dayCutOpen is true", async () => {
    const [created] = mockStore.addTasks([
      {
        content: "Recurring postponement test",
        do_date: "2026-12-10",
        postpone_count: 0,
        original_do_date: null,
      },
    ]);

    const queryClient = new QueryClient();
    queryClient.setQueryData(["tasks"], [created]);

    const { result } = renderHook(() => useUpdateTask(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    });

    const triggerMove = (nextDate: string) => {
      act(() => {
        result.current.mutate({
          id: created.id,
          do_date: nextDate,
        });
      });
    };

    // Move #1 -> count 1: no prompt
    triggerMove("2026-12-11");
    await waitFor(() => {
      expect(
        queryClient.getQueryData<Task[]>(["tasks"])?.[0].postpone_count,
      ).toBe(1);
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    // Move #2 -> count 2: no prompt
    triggerMove("2026-12-12");
    await waitFor(() => {
      expect(
        queryClient.getQueryData<Task[]>(["tasks"])?.[0].postpone_count,
      ).toBe(2);
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    // Move #3 -> count 3: opens 3-Strike prompt
    triggerMove("2026-12-13");
    await waitFor(() => {
      expect(useUiStore.getState().threeStrikePrompt).toEqual({
        taskId: created.id,
        postponeCount: 3,
        originalDoDate: "2026-12-10",
      });
    });
    useUiStore.getState().closeThreeStrikePrompt();

    // Move #4 -> count 4: no prompt
    triggerMove("2026-12-14");
    await waitFor(() => {
      expect(
        queryClient.getQueryData<Task[]>(["tasks"])?.[0].postpone_count,
      ).toBe(4);
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    // Move #5 -> count 5: no prompt
    triggerMove("2026-12-15");
    await waitFor(() => {
      expect(
        queryClient.getQueryData<Task[]>(["tasks"])?.[0].postpone_count,
      ).toBe(5);
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    // Move #6 with dayCutOpen=true -> suppressed
    useUiStore.setState({ dayCutOpen: true });
    triggerMove("2026-12-16");
    await waitFor(() => {
      expect(
        queryClient.getQueryData<Task[]>(["tasks"])?.[0].postpone_count,
      ).toBe(6);
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    // Move #9 with dayCutOpen=false -> opens 3-Strike prompt
    useUiStore.setState({ dayCutOpen: false });
    triggerMove("2026-12-17");
    triggerMove("2026-12-18");
    await waitFor(() => {
      expect(
        queryClient.getQueryData<Task[]>(["tasks"])?.[0].postpone_count,
      ).toBe(8);
    });
    expect(useUiStore.getState().threeStrikePrompt).toBeNull();

    triggerMove("2026-12-19");
    await waitFor(() => {
      expect(useUiStore.getState().threeStrikePrompt).toEqual({
        taskId: created.id,
        postponeCount: 9,
        originalDoDate: "2026-12-10",
      });
    });
  });
});
