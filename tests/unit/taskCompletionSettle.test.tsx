import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { TaskItem } from "@/components/tasks/TaskItem";
import type { Task } from "@/lib/types/task";

const toggleMutate = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useToggleTask: () => ({ mutate: toggleMutate }),
  useUpdateTask: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({ formatTime: () => "6:00 PM" }),
}));

const mockTask: Task = {
  id: "task-settle-1",
  content: "Finish ink-check settle",
  project_id: "inbox",
  priority: 1,
  is_completed: false,
  due_date: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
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
};

describe("TaskItem 220ms completion settle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    toggleMutate.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows completed ink state immediately and waits 220ms before mutating", () => {
    render(<TaskItem task={mockTask} isDesktop={true} />);

    const checkbox = screen.getByRole("checkbox", {
      name: /Toggle complete Finish ink-check settle/i,
    });
    expect(checkbox.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(checkbox);

    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    const titleSpan = screen.getByText("Finish ink-check settle");
    expect(titleSpan.className).toContain("task-ink-completed-text");
    expect(titleSpan.getAttribute("data-animate")).toBe("true");
    expect(toggleMutate).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(219);
    });
    expect(toggleMutate).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(toggleMutate).toHaveBeenCalledTimes(1);
    expect(toggleMutate).toHaveBeenCalledWith(
      { id: mockTask.id, is_completed: true },
      expect.any(Object),
    );
  });

  it("cancels pending completion if unchecked during the 220ms settle window", () => {
    render(<TaskItem task={mockTask} isDesktop={true} />);

    const checkbox = screen.getByRole("checkbox", {
      name: /Toggle complete Finish ink-check settle/i,
    });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");

    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("false");

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(toggleMutate).not.toHaveBeenCalled();
  });

  it("flushes pending completion on unmount so check-offs are not lost", () => {
    const { unmount } = render(<TaskItem task={mockTask} isDesktop={true} />);

    const checkbox = screen.getByRole("checkbox", {
      name: /Toggle complete Finish ink-check settle/i,
    });
    fireEvent.click(checkbox);
    expect(toggleMutate).not.toHaveBeenCalled();

    unmount();
    expect(toggleMutate).toHaveBeenCalledTimes(1);
    expect(toggleMutate).toHaveBeenCalledWith({
      id: mockTask.id,
      is_completed: true,
    });
  });
});
