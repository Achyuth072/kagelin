import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import TaskList from "@/components/tasks/TaskList";
import type { Task } from "@/lib/types/task";

const mockTasks: Task[] = [
  {
    id: "task-1",
    content: "First task",
    project_id: "inbox",
    priority: 1,
    is_completed: false,
    due_date: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    is_evening: false,
    day_order: 0,
    user_id: "user1",
    parent_id: null,
    description: null,
    do_date: null,
    completed_at: null,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
  },
  {
    id: "task-2",
    content: "Second task",
    project_id: "inbox",
    priority: 1,
    is_completed: false,
    due_date: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    is_evening: false,
    day_order: 1,
    user_id: "user1",
    parent_id: null,
    description: null,
    do_date: null,
    completed_at: null,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
  },
];

let isDockedWideMock = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => isDockedWideMock,
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: mockTasks, isLoading: false }),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useReorderTasks: () => ({ mutate: vi.fn() }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useToggleTask: () => ({ mutate: vi.fn() }),
  useDuplicateTask: () => ({ mutate: vi.fn() }),
  useUpdateTask: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useIsAnyModalOpen", () => ({
  useIsAnyModalOpen: () => false,
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/components/TimerProvider", () => ({
  useTimer: () => ({ start: vi.fn() }),
  useTimerActions: () => ({ stop: vi.fn() }),
}));

vi.mock("@/components/providers/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: vi.fn() }),
}));

vi.mock("@/components/tasks/TaskDetailPanel", () => ({
  TaskDetailPanel: ({ task }: { task: Task | null }) =>
    task ? (
      <div data-testid="mock-task-detail-panel">{task.content}</div>
    ) : null,
}));

vi.mock("@/components/tasks/TaskSheet", () => ({
  default: () => null,
}));

vi.mock("@/components/tasks/CompletedTasksSheet", () => ({
  CompletedTasksSheet: () => null,
}));

vi.mock("@/components/tasks/TasksDayContextRail", () => ({
  TasksDayContextRail: () => null,
}));

describe("TaskList live j/k sync with xl+ docked TaskDetailPanel", () => {
  beforeEach(() => {
    isDockedWideMock = true;
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
  });

  function renderTaskList() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <TaskList />
      </QueryClientProvider>,
    );
  }

  it("live-updates the open xl+ docked inspector when stepping with j and k", () => {
    renderTaskList();

    fireEvent.click(screen.getByText("First task"));
    expect(screen.getByTestId("mock-task-detail-panel").textContent).toBe(
      "First task",
    );

    fireEvent.keyDown(document, { key: "j", code: "KeyJ" });
    expect(screen.getByTestId("mock-task-detail-panel").textContent).toBe(
      "Second task",
    );

    fireEvent.keyDown(document, { key: "k", code: "KeyK" });
    expect(screen.getByTestId("mock-task-detail-panel").textContent).toBe(
      "First task",
    );
  });

  it("does not open the inspector on j/k when it is closed", () => {
    renderTaskList();

    expect(screen.queryByTestId("mock-task-detail-panel")).toBeNull();
    fireEvent.keyDown(document, { key: "j", code: "KeyJ" });
    expect(screen.queryByTestId("mock-task-detail-panel")).toBeNull();
  });
});
