import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { TaskListView } from "@/components/tasks/TaskListView";
import type { Task, Project } from "@/lib/types/task";
import type { ProcessedTasks, TaskGroup } from "@/lib/hooks/useTaskViewData";

vi.mock("@dnd-kit/core", () => ({
  useDroppable: () => ({ setNodeRef: vi.fn() }),
}));

vi.mock("@dnd-kit/sortable", () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  verticalListSortingStrategy: {},
}));

vi.mock("react-virtuoso", async () => {
  const actual =
    await vi.importActual<typeof import("react-virtuoso")>("react-virtuoso");
  return {
    ...actual,
    GroupedVirtuoso: () => <div data-testid="grouped-virtuoso" />,
  };
});

vi.mock("@/components/tasks/SortableListTaskCard", () => ({
  default: ({ task }: { task: Task }) => (
    <div data-testid={`task-card-${task.id}`}>{task.content}</div>
  ),
}));

vi.mock("@/components/tasks/TaskItem", () => ({
  TaskItem: ({ task }: { task: Task }) => (
    <div data-testid={`completed-task-${task.id}`}>{task.content}</div>
  ),
}));

function makeTask(id: string, content: string, isCompleted = false): Task {
  return {
    id,
    user_id: "user-1",
    content,
    description: null,
    is_completed: isCompleted,
    completed_at: isCompleted ? "2026-11-28T12:00:00Z" : null,
    priority: 4,
    project_id: null,
    day_order: 0,
    created_at: "2026-11-28T09:00:00Z",
    updated_at: "2026-11-28T12:00:00Z",
    due_date: null,
    do_date: null,
    is_evening: false,
    parent_id: null,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
  };
}

describe("LeaveWhenDone calm closure empty state", () => {
  const baseProps = {
    processedTasks: {
      active: [],
      evening: [],
      completed: [makeTask("c-1", "First completed task", true)],
      groups: null,
    } as ProcessedTasks,
    activeTasks: [] as Task[],
    eveningTasks: [] as Task[],
    groupTasks: null as TaskGroup[] | null,
    handleTaskClick: vi.fn(),
    keyboardSelectedId: null as string | null,
    isDndActive: false,
    projectsMap: new Map<string, Project>(),
    isDesktop: true,
    triggerHaptic: vi.fn(),
    setActiveTaskId: vi.fn(),
  };

  it("renders 'All clear for now.' when active.length === 0 and completed.length > 0", () => {
    const { container } = render(<TaskListView {...baseProps} />);

    expect(
      screen.getByRole("heading", { level: 3, name: "All clear for now." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 task finished · Leave when you're done\./),
    ).toBeInTheDocument();

    // Verify zero habit or streak terminology
    expect(container.textContent).not.toMatch(/habit|streak/i);
  });

  it("pluralizes finished task count and preserves zero habit/streak copy", () => {
    const multiCompleted = [
      makeTask("c-1", "Done 1", true),
      makeTask("c-2", "Done 2", true),
      makeTask("c-3", "Done 3", true),
    ];

    const { container } = render(
      <TaskListView
        {...baseProps}
        processedTasks={{
          active: [],
          evening: [],
          completed: multiCompleted,
          groups: null,
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 3, name: "All clear for now." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/3 tasks finished · Leave when you're done\./),
    ).toBeInTheDocument();

    expect(container.textContent).not.toMatch(/habit|streak/i);
  });

  it("does not render 'All clear for now.' when active.length > 0", () => {
    const activeTask = makeTask("a-1", "Pending task", false);
    const completedTask = makeTask("c-1", "Finished task", true);

    render(
      <TaskListView
        {...baseProps}
        activeTasks={[activeTask]}
        processedTasks={{
          active: [activeTask],
          evening: [],
          completed: [completedTask],
          groups: null,
        }}
      />,
    );

    expect(screen.queryByText("All clear for now.")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Leave when you're done/),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("task-card-a-1")).toBeInTheDocument();
  });

  it("does not render 'All clear for now.' when both active and completed are empty", () => {
    render(
      <TaskListView
        {...baseProps}
        activeTasks={[]}
        processedTasks={{
          active: [],
          evening: [],
          completed: [],
          groups: null,
        }}
      />,
    );

    expect(screen.queryByText("All clear for now.")).not.toBeInTheDocument();
  });

  it("invokes onAddTask and triggerHaptic when 'Add another task' is clicked", () => {
    const onAddTask = vi.fn();
    const triggerHaptic = vi.fn();

    render(
      <TaskListView
        {...baseProps}
        onAddTask={onAddTask}
        triggerHaptic={triggerHaptic}
      />,
    );

    const addBtn = screen.getByRole("button", { name: "Add another task" });
    expect(addBtn).toBeInTheDocument();

    fireEvent.click(addBtn);

    expect(triggerHaptic).toHaveBeenCalledWith("toggle");
    expect(onAddTask).toHaveBeenCalledTimes(1);
  });
});
