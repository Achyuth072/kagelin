import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Task } from "@/lib/types/task";
import { useUiStore } from "@/lib/store/uiStore";
import { TaskItem } from "@/components/tasks/TaskItem";

const mockUpdateMutate = vi.fn();
const mockDeleteMutate = vi.fn();
const mockToggleMutate = vi.fn();
const mockNotify = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useDeleteTask: () => ({ mutate: mockDeleteMutate }),
  useToggleTask: () => ({ mutate: mockToggleMutate }),
  useUpdateTask: () => ({ mutate: mockUpdateMutate }),
}));

vi.mock("@/lib/notify", () => ({
  notify: (...args: unknown[]) => mockNotify(...args),
}));

vi.mock("@/components/tasks/SwipeableTaskContent", () => ({
  SwipeableTaskContent: ({
    children,
    onSwipeLeft,
    swipeLeftAction = "delete",
  }: {
    children: React.ReactNode;
    onSwipeLeft: () => void;
    swipeLeftAction?: string;
  }) => (
    <div data-testid="swipe-container" data-swipe-left-action={swipeLeftAction}>
      <button type="button" onClick={onSwipeLeft}>
        Trigger Swipe Left
      </button>
      {children}
    </div>
  ),
}));

const baseTask: Task = {
  id: "task-1",
  content: "Review weekly plan",
  project_id: "inbox",
  priority: 2,
  is_completed: false,
  due_date: "2026-12-05",
  do_date: "2026-11-29",
  is_evening: false,
  created_at: "2026-11-01T00:00:00.000Z",
  updated_at: "2026-11-01T00:00:00.000Z",
  day_order: 0,
  user_id: "user-1",
  parent_id: null,
  description: null,
  completed_at: null,
  recurrence: null,
  recurring_series_id: null,
  google_event_id: null,
  google_etag: null,
};

describe("TaskItem mobile swipe-left actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState({
      mobileSwipeLeftAction: "delete",
      timeFormat: "12h",
    });
  });

  it("opens the delete confirmation dialog when mobileSwipeLeftAction is 'delete'", () => {
    render(<TaskItem task={baseTask} isDesktop={false} />);

    expect(
      screen
        .getByTestId("swipe-container")
        .getAttribute("data-swipe-left-action"),
    ).toBe("delete");

    fireEvent.click(screen.getByText("Trigger Swipe Left"));

    expect(screen.getByText("Delete Task")).toBeTruthy();
    expect(mockUpdateMutate).not.toHaveBeenCalled();
  });

  it("defers to tomorrow with Undo toast restoring prior do_date and is_evening without touching due_date", () => {
    useUiStore.setState({ mobileSwipeLeftAction: "defer_tomorrow" });
    const eveningTask: Task = {
      ...baseTask,
      do_date: "2026-11-29",
      is_evening: true,
      postpone_count: 1,
      original_do_date: "2026-11-28",
    };

    render(<TaskItem task={eveningTask} isDesktop={false} />);

    expect(
      screen
        .getByTestId("swipe-container")
        .getAttribute("data-swipe-left-action"),
    ).toBe("defer_tomorrow");

    fireEvent.click(screen.getByText("Trigger Swipe Left"));

    expect(mockUpdateMutate).toHaveBeenCalledTimes(1);
    const patch = mockUpdateMutate.mock.calls[0][0] as Record<string, unknown>;
    expect(patch.id).toBe("task-1");
    expect(patch.is_evening).toBe(false);
    expect("due_date" in patch).toBe(false);

    expect(mockNotify).toHaveBeenCalledWith(
      "Deferred to Tomorrow",
      expect.objectContaining({
        action: expect.objectContaining({ label: "Undo" }),
      }),
    );

    const undoAction = (
      mockNotify.mock.calls[0][1] as { action: { onClick: () => void } }
    ).action.onClick;
    undoAction();

    expect(mockUpdateMutate).toHaveBeenCalledTimes(2);
    expect(mockUpdateMutate).toHaveBeenLastCalledWith({
      id: "task-1",
      do_date: "2026-11-29",
      day_part: "evening",
      is_evening: true,
      postpone_count: 1,
      original_do_date: "2026-11-28",
    });
  });

  it("defers to evening date-only with day_part and Undo toast restoring prior state", () => {
    useUiStore.setState({
      mobileSwipeLeftAction: "defer_evening",
    });

    render(<TaskItem task={baseTask} isDesktop={false} />);

    expect(
      screen
        .getByTestId("swipe-container")
        .getAttribute("data-swipe-left-action"),
    ).toBe("defer_evening");

    fireEvent.click(screen.getByText("Trigger Swipe Left"));

    expect(mockUpdateMutate).toHaveBeenCalledTimes(1);
    const patch = mockUpdateMutate.mock.calls[0][0] as Record<string, unknown>;
    expect(patch.id).toBe("task-1");
    expect(patch.day_part).toBe("evening");
    expect(patch.is_evening).toBe(true);
    expect(patch.do_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect("due_date" in patch).toBe(false);

    expect(mockNotify).toHaveBeenCalledWith(
      "Deferred to Evening",
      expect.objectContaining({
        action: expect.objectContaining({ label: "Undo" }),
      }),
    );

    const undoAction = (
      mockNotify.mock.calls[0][1] as { action: { onClick: () => void } }
    ).action.onClick;
    undoAction();

    expect(mockUpdateMutate).toHaveBeenLastCalledWith({
      id: "task-1",
      do_date: "2026-11-29",
      day_part: null,
      is_evening: false,
      postpone_count: 0,
      original_do_date: null,
    });
  });
});
