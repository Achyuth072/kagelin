import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ListTaskCard } from "@/components/tasks/ListTaskCard";
import type { Task } from "@/lib/types/task";

vi.mock("@/lib/store/uiStore", () => ({
  useUiStore: (
    selector: (s: { density: "comfortable" | "compact" }) => unknown,
  ) => selector({ density: "comfortable" }),
}));

const sampleTask: Task = {
  id: "task-mobile-1",
  user_id: "u1",
  project_id: null,
  parent_id: null,
  content: "Mobile long press task",
  description: null,
  priority: 4,
  due_date: null,
  do_date: null,
  is_evening: false,
  is_completed: false,
  completed_at: null,
  day_order: 0,
  recurrence: null,
  recurring_series_id: null,
  google_event_id: null,
  google_etag: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  subtasks: [],
};

describe("ListTaskCard mobile drag handle & long-press multi-select", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a visible drag handle on mobile and keeps drag listeners off the row body", () => {
    const onDragPointerDown = vi.fn();
    render(
      <ListTaskCard
        task={sampleTask}
        isDesktop={false}
        isExpanded={false}
        toggleExpand={vi.fn()}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
        onDeleteRequest={vi.fn()}
        project={undefined}
        dragListeners={{ onPointerDown: onDragPointerDown }}
        onLongPressSelect={vi.fn()}
      />,
    );

    const handle = screen.getByTestId("task-drag-handle");
    expect(handle).toBeTruthy();
    expect(handle.className).not.toContain("opacity-0");

    fireEvent.pointerDown(screen.getByTestId("task-list-row"), {
      button: 0,
      clientX: 40,
      clientY: 20,
    });
    expect(onDragPointerDown).not.toHaveBeenCalled();

    fireEvent.pointerDown(handle, { button: 0, clientX: 10, clientY: 10 });
    expect(onDragPointerDown).toHaveBeenCalledTimes(1);
  });

  it("triggers onLongPressSelect after 450ms hold and suppresses follow-up click", () => {
    const onLongPressSelect = vi.fn();
    const triggerHaptic = vi.fn();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <ListTaskCard
          task={sampleTask}
          isDesktop={false}
          isExpanded={false}
          toggleExpand={vi.fn()}
          handleComplete={vi.fn()}
          handlePlayFocus={vi.fn()}
          onDeleteRequest={vi.fn()}
          project={undefined}
          dragListeners={{ onPointerDown: vi.fn() }}
          onLongPressSelect={onLongPressSelect}
          triggerHaptic={triggerHaptic}
        />
      </div>,
    );

    const row = screen.getByTestId("task-list-row");
    fireEvent.pointerDown(row, { button: 0, clientX: 50, clientY: 50 });

    act(() => {
      vi.advanceTimersByTime(449);
    });
    expect(onLongPressSelect).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onLongPressSelect).toHaveBeenCalledWith("task-mobile-1");
    expect(triggerHaptic).toHaveBeenCalledWith("toggle");

    fireEvent.pointerUp(row);
    fireEvent.click(row);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("cancels long-press if pointer moves past tolerance or touches drag handle", () => {
    const onLongPressSelect = vi.fn();
    render(
      <ListTaskCard
        task={sampleTask}
        isDesktop={false}
        isExpanded={false}
        toggleExpand={vi.fn()}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
        onDeleteRequest={vi.fn()}
        project={undefined}
        dragListeners={{ onPointerDown: vi.fn() }}
        onLongPressSelect={onLongPressSelect}
      />,
    );

    const row = screen.getByTestId("task-list-row");
    fireEvent.pointerDown(row, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(row, { clientX: 50, clientY: 65 });

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(onLongPressSelect).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByTestId("task-drag-handle"), {
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(onLongPressSelect).not.toHaveBeenCalled();
  });
});
