import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { BatchTriageBar } from "@/components/tasks/BatchTriageBar";
import { buildDayCutUpdate } from "@/lib/utils/day-cut";
import { notify } from "@/lib/notify";
import type { Project } from "@/lib/types/task";

const { mockBatchUpdateMutate, mockBatchDeleteMutate } = vi.hoisted(() => ({
  mockBatchUpdateMutate: vi.fn(),
  mockBatchDeleteMutate: vi.fn(),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useBatchUpdateTasks: () => ({ mutate: mockBatchUpdateMutate }),
  useBatchDeleteTasks: () => ({ mutate: mockBatchDeleteMutate }),
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

describe("BatchTriageBar", () => {
  const mockProjects: Project[] = [
    {
      id: "proj-1",
      name: "Work",
      color: "#ff0000",
      view_style: "list",
      is_inbox: false,
      is_archived: false,
      user_id: "u1",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: "proj-2",
      name: "Archived Project",
      color: "#888888",
      view_style: "list",
      is_inbox: false,
      is_archived: true,
      user_id: "u1",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders nothing when selection is empty", () => {
    const { container } = render(
      <BatchTriageBar
        selectedIds={new Set()}
        projects={mockProjects}
        onClear={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("displays the selection count accurately", () => {
    const { rerender } = render(
      <BatchTriageBar
        selectedIds={new Set(["t1"])}
        projects={mockProjects}
        onClear={vi.fn()}
      />,
    );
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    rerender(
      <BatchTriageBar
        selectedIds={new Set(["t1", "t2", "t3"])}
        projects={mockProjects}
        onClear={vi.fn()}
      />,
    );
    expect(screen.getByText("3 selected")).toBeInTheDocument();
  });

  it("fires batch update for Today and clears selection", () => {
    const onClear = vi.fn();
    render(
      <BatchTriageBar
        selectedIds={new Set(["t1", "t2"])}
        projects={mockProjects}
        onClear={onClear}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Today/i }));

    expect(mockBatchUpdateMutate).toHaveBeenCalledWith({
      ids: ["t1", "t2"],
      updates: buildDayCutUpdate("today"),
    });
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(notify.success).toHaveBeenCalledWith("Scheduled 2 tasks for today");
  });

  it("fires batch update for Tomorrow and clears selection", () => {
    const onClear = vi.fn();
    render(
      <BatchTriageBar
        selectedIds={new Set(["t1"])}
        projects={mockProjects}
        onClear={onClear}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Tomorrow/i }));

    expect(mockBatchUpdateMutate).toHaveBeenCalledWith({
      ids: ["t1"],
      updates: buildDayCutUpdate("tomorrow"),
    });
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(notify.success).toHaveBeenCalledWith(
      "Scheduled 1 task for tomorrow",
    );
  });

  it("fires batch update for Done and clears selection", () => {
    const onClear = vi.fn();
    render(
      <BatchTriageBar
        selectedIds={new Set(["t1", "t2"])}
        projects={mockProjects}
        onClear={onClear}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Done/i }));

    expect(mockBatchUpdateMutate).toHaveBeenCalledWith({
      ids: ["t1", "t2"],
      updates: { is_completed: true },
    });
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(notify.success).toHaveBeenCalledWith("Completed 2 tasks");
  });

  it("fires batch delete and clears selection", () => {
    const onClear = vi.fn();
    render(
      <BatchTriageBar
        selectedIds={new Set(["t1", "t2"])}
        projects={mockProjects}
        onClear={onClear}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Delete/i }));

    expect(mockBatchDeleteMutate).toHaveBeenCalledWith(["t1", "t2"]);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(notify.success).toHaveBeenCalledWith("Deleted 2 tasks");
  });

  it("clears selection when the clear button is clicked", () => {
    const onClear = vi.fn();
    render(
      <BatchTriageBar
        selectedIds={new Set(["t1"])}
        projects={mockProjects}
        onClear={onClear}
      />,
    );

    const clearButton = screen.getByRole("button", {
      name: /clear selection/i,
    });
    fireEvent.click(clearButton);

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("clears selection when Escape key is pressed", () => {
    const onClear = vi.fn();
    render(
      <BatchTriageBar
        selectedIds={new Set(["t1"])}
        projects={mockProjects}
        onClear={onClear}
      />,
    );

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
