import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { DayCutDialog } from "@/components/tasks/DayCutDialog";
import { buildDayCutUpdate } from "@/lib/utils/day-cut";
import { notify } from "@/lib/notify";
import type { Project, Task } from "@/lib/types/task";

const { mockUpdateTaskMutate, mockDeleteTaskMutate, mockBatchUpdateMutate } =
  vi.hoisted(() => ({
    mockUpdateTaskMutate: vi.fn(),
    mockDeleteTaskMutate: vi.fn(),
    mockBatchUpdateMutate: vi.fn(),
  }));

let mockTasksData: Task[] = [];
const mockProjectsData: Project[] = [
  {
    id: "proj-1",
    name: "Engineering",
    color: "#00ff00",
    view_style: "list",
    is_inbox: false,
    is_archived: false,
    user_id: "user-1",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: mockTasksData }),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: mockProjectsData }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useUpdateTask: () => ({ mutate: mockUpdateTaskMutate }),
  useDeleteTask: () => ({ mutate: mockDeleteTaskMutate }),
  useBatchUpdateTasks: () => ({ mutate: mockBatchUpdateMutate }),
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: "task-1",
    content: "Sample lingering task",
    description: null,
    project_id: null,
    priority: 4,
    is_completed: false,
    completed_at: null,
    due_date: null,
    do_date: null,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    is_evening: false,
    day_order: 0,
    user_id: "user-1",
    parent_id: null,
    ...overrides,
  };
}

describe("DayCutDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("steps through lingering tasks using keyboard shortcuts T, M, S, and X", () => {
    mockTasksData = [
      makeTask({
        id: "t1",
        content: "First lingering task",
        do_date: "2026-01-01",
      }),
      makeTask({
        id: "t2",
        content: "Second lingering task",
        do_date: "2026-01-02",
      }),
      makeTask({
        id: "t3",
        content: "Third lingering task",
        do_date: "2026-01-03",
      }),
      makeTask({
        id: "t4",
        content: "Fourth lingering task",
        do_date: "2026-01-04",
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    // Lingering task 1: Press 'T' -> Today
    expect(screen.getByText("DAY CUT · 4 REMAINING")).toBeInTheDocument();
    expect(screen.getByText("First lingering task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "t" });

    expect(mockUpdateTaskMutate).toHaveBeenLastCalledWith({
      id: "t1",
      ...buildDayCutUpdate("today"),
    });

    // Lingering task 2: Press 'M' -> Tomorrow
    expect(screen.getByText("DAY CUT · 3 REMAINING")).toBeInTheDocument();
    expect(screen.getByText("Second lingering task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "m" });

    expect(mockUpdateTaskMutate).toHaveBeenLastCalledWith({
      id: "t2",
      ...buildDayCutUpdate("tomorrow"),
    });

    // Lingering task 3: Press 'S' -> Someday
    expect(screen.getByText("DAY CUT · 2 REMAINING")).toBeInTheDocument();
    expect(screen.getByText("Third lingering task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "s" });

    expect(mockUpdateTaskMutate).toHaveBeenLastCalledWith({
      id: "t3",
      ...buildDayCutUpdate("someday"),
    });

    // Lingering task 4: Press 'X' -> Drop
    expect(screen.getByText("DAY CUT · 1 REMAINING")).toBeInTheDocument();
    expect(screen.getByText("Fourth lingering task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "x" });

    expect(mockDeleteTaskMutate).toHaveBeenLastCalledWith("t4");

    // All tasks resolved -> "Yesterday is closed." summary state
    expect(screen.getByText("Yesterday is closed.")).toBeInTheDocument();
    expect(
      screen.getByText("1 today · 1 tomorrow · 1 someday · 1 dropped"),
    ).toBeInTheDocument();
    expect(screen.getByText("DAY CUT · COMPLETE")).toBeInTheDocument();

    // Assert zero habit or streak terminology anywhere in the rendered dialog
    expect(document.body.textContent).not.toMatch(/habit|streak/i);
  });

  it("steps through lingering tasks using button clicks", () => {
    mockTasksData = [
      makeTask({
        id: "t1",
        content: "Button lingering task 1",
        do_date: "2026-01-01",
      }),
      makeTask({
        id: "t2",
        content: "Button lingering task 2",
        do_date: "2026-01-02",
      }),
      makeTask({
        id: "t3",
        content: "Button lingering task 3",
        do_date: "2026-01-03",
      }),
      makeTask({
        id: "t4",
        content: "Button lingering task 4",
        do_date: "2026-01-04",
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    // Step 1: Click Today
    fireEvent.click(screen.getByRole("button", { name: /^Today/i }));
    expect(mockUpdateTaskMutate).toHaveBeenCalledWith({
      id: "t1",
      ...buildDayCutUpdate("today"),
    });

    // Step 2: Click Tomorrow
    fireEvent.click(screen.getByRole("button", { name: /^Tomorrow/i }));
    expect(mockUpdateTaskMutate).toHaveBeenCalledWith({
      id: "t2",
      ...buildDayCutUpdate("tomorrow"),
    });

    // Step 3: Click Someday
    fireEvent.click(screen.getByRole("button", { name: /^Someday/i }));
    expect(mockUpdateTaskMutate).toHaveBeenCalledWith({
      id: "t3",
      ...buildDayCutUpdate("someday"),
    });

    // Step 4: Click Drop
    fireEvent.click(screen.getByRole("button", { name: /^Drop/i }));
    expect(mockDeleteTaskMutate).toHaveBeenCalledWith("t4");

    // Reached summary state
    expect(screen.getByText("Yesterday is closed.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/habit|streak/i);
  });

  it("handles 'Move remaining to Today' batch action", () => {
    mockTasksData = [
      makeTask({
        id: "t1",
        content: "Batch task 1",
        do_date: "2026-01-01",
      }),
      makeTask({
        id: "t2",
        content: "Batch task 2",
        do_date: "2026-01-02",
      }),
      makeTask({
        id: "t3",
        content: "Batch task 3",
        do_date: "2026-01-03",
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText("DAY CUT · 3 REMAINING")).toBeInTheDocument();

    const batchButton = screen.getByRole("button", {
      name: "Move remaining (3) to Today",
    });
    fireEvent.click(batchButton);

    expect(mockBatchUpdateMutate).toHaveBeenCalledWith({
      ids: ["t1", "t2", "t3"],
      updates: buildDayCutUpdate("today"),
    });
    expect(notify.success).toHaveBeenCalledWith(
      "Moved 3 remaining tasks to today",
    );

    // Transitions to completed state with summary
    expect(screen.getByText("Yesterday is closed.")).toBeInTheDocument();
    expect(screen.getByText("3 today")).toBeInTheDocument();

    // Assert zero habit or streak terminology
    expect(document.body.textContent).not.toMatch(/habit|streak/i);
  });

  it("displays 'Nothing lingering.' when opened with no overdue tasks and contains zero habit/streak mentions", () => {
    mockTasksData = [];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText("Nothing lingering.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();

    // Assert zero habit/streak text
    expect(document.body.textContent).not.toMatch(/habit|streak/i);
  });

  it("closes dialog when Done is clicked or Enter is pressed in summary state", () => {
    mockTasksData = [];
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <DayCutDialog open={true} onOpenChange={onOpenChange} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    rerender(<DayCutDialog open={true} onOpenChange={onOpenChange} />);

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("stops propagation of T, M, S, X so underlying document hotkey listeners do not fire while open, and restores them on close", () => {
    mockTasksData = [
      makeTask({ id: "t1", content: "Task 1", do_date: "2026-01-01" }),
      makeTask({ id: "t2", content: "Task 2", do_date: "2026-01-02" }),
      makeTask({ id: "t3", content: "Task 3", do_date: "2026-01-03" }),
      makeTask({ id: "t4", content: "Task 4", do_date: "2026-01-04" }),
    ];

    const docKeyDown = vi.fn();
    document.addEventListener("keydown", docKeyDown);

    try {
      const { rerender } = render(
        <DayCutDialog open={true} onOpenChange={vi.fn()} />,
      );

      for (const key of ["t", "m", "s", "x"]) {
        fireEvent.keyDown(document, { key });
      }

      expect(docKeyDown).not.toHaveBeenCalled();
      expect(mockUpdateTaskMutate).toHaveBeenCalledTimes(3);
      expect(mockDeleteTaskMutate).toHaveBeenCalledTimes(1);

      rerender(<DayCutDialog open={false} onOpenChange={vi.fn()} />);

      fireEvent.keyDown(document, { key: "t" });
      expect(docKeyDown).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("keydown", docKeyDown);
    }
  });
});
