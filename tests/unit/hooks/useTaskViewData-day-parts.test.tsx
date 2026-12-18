import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, renderHook } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import type { Task } from "@/lib/types/task";
import { getBoardColumns, useTaskViewData } from "@/lib/hooks/useTaskViewData";
import { TaskListView } from "@/components/tasks/TaskListView";
import { getTaskUpdatesForGroup } from "@/lib/utils/task-dnd";

vi.mock("@/components/tasks/SortableListTaskCard", () => ({
  default: ({ task }: { task: Task }) => (
    <div data-testid={`task-card-${task.id}`}>{task.content}</div>
  ),
}));

vi.mock("@/components/tasks/TaskItem", () => ({
  TaskItem: ({ task }: { task: Task }) => (
    <div data-testid={`task-item-${task.id}`}>{task.content}</div>
  ),
}));

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: `Task ${overrides.id}`,
    description: null,
    priority: 4,
    due_date: null,
    do_date: "2026-12-17",
    is_evening: false,
    day_part: null,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-12-17T08:00:00.000Z",
    updated_at: "2026-12-17T08:00:00.000Z",
    ...overrides,
  };
}

describe("Today Day Parts (useTaskViewData, TaskListView, task-dnd)", () => {
  it("keeps day_part = null in active and buckets morning, afternoon, and evening (including legacy is_evening)", () => {
    const tasks: Task[] = [
      makeTask({ id: "t-main", day_part: null }),
      makeTask({ id: "t-morning", day_part: "morning" }),
      makeTask({ id: "t-afternoon", day_part: "afternoon" }),
      makeTask({ id: "t-evening", day_part: "evening", is_evening: true }),
      makeTask({ id: "t-legacy", day_part: undefined, is_evening: true }),
    ];

    const { result } = renderHook(() =>
      useTaskViewData({ tasks, sortBy: "custom", groupBy: "none" }),
    );

    expect(result.current.active.map((t) => t.id)).toEqual(["t-main"]);
    expect(result.current.morning?.map((t) => t.id)).toEqual(["t-morning"]);
    expect(result.current.afternoon?.map((t) => t.id)).toEqual(["t-afternoon"]);
    expect(result.current.evening.map((t) => t.id)).toEqual([
      "t-evening",
      "t-legacy",
    ]);
  });

  it("renders zero Day Part sections when all Day Parts are empty and DnD is idle", () => {
    const mainTask = makeTask({ id: "t-main", content: "Main task" });
    const presentation = {
      active: [mainTask],
      morning: [],
      afternoon: [],
      evening: [],
      completed: [],
      groups: null,
    };

    render(
      <DndContext>
        <TaskListView
          processedTasks={presentation}
          activeTasks={presentation.active}
          morningTasks={presentation.morning}
          afternoonTasks={presentation.afternoon}
          eveningTasks={presentation.evening}
          groupTasks={null}
          handleTaskClick={() => {}}
          keyboardSelectedId={null}
          projectsMap={new Map()}
          isDesktop
          triggerHaptic={() => {}}
          setActiveTaskId={() => {}}
        />
      </DndContext>,
    );

    expect(screen.getByText("Main task")).toBeTruthy();
    expect(screen.queryByText("Morning")).toBeNull();
    expect(screen.queryByText("Afternoon")).toBeNull();
    expect(screen.queryByText("Evening")).toBeNull();
    expect(screen.queryByText("This Evening")).toBeNull();
  });

  it("renders only non-empty Day Part sections when idle, and shows all Day Part drop targets when dragging", () => {
    const mainTask = makeTask({ id: "t-main", content: "Main task" });
    const morningTask = makeTask({
      id: "t-morning",
      content: "Morning task",
      day_part: "morning",
    });
    const presentation = {
      active: [mainTask],
      morning: [morningTask],
      afternoon: [],
      evening: [],
      completed: [],
      groups: null,
    };

    const { rerender } = render(
      <DndContext>
        <TaskListView
          processedTasks={presentation}
          activeTasks={presentation.active}
          morningTasks={presentation.morning}
          afternoonTasks={presentation.afternoon}
          eveningTasks={presentation.evening}
          groupTasks={null}
          handleTaskClick={() => {}}
          keyboardSelectedId={null}
          projectsMap={new Map()}
          isDesktop
          isDndActive={false}
          triggerHaptic={() => {}}
          setActiveTaskId={() => {}}
        />
      </DndContext>,
    );

    expect(screen.getByText("Morning")).toBeTruthy();
    expect(screen.queryByText("Afternoon")).toBeNull();
    expect(screen.queryByText("Evening")).toBeNull();

    rerender(
      <DndContext>
        <TaskListView
          processedTasks={presentation}
          activeTasks={presentation.active}
          morningTasks={presentation.morning}
          afternoonTasks={presentation.afternoon}
          eveningTasks={presentation.evening}
          groupTasks={null}
          handleTaskClick={() => {}}
          keyboardSelectedId={null}
          projectsMap={new Map()}
          isDesktop
          isDndActive
          triggerHaptic={() => {}}
          setActiveTaskId={() => {}}
        />
      </DndContext>,
    );

    expect(screen.getByText("Morning")).toBeTruthy();
    expect(screen.getByText("Afternoon")).toBeTruthy();
    expect(screen.getByText("Evening")).toBeTruthy();
  });

  it("maps Day Part drop containers to synchronized day_part and is_evening updates", () => {
    const projects = new Map();
    expect(getTaskUpdatesForGroup("Morning", projects, "none")).toEqual({
      day_part: "morning",
      is_evening: false,
    });
    expect(getTaskUpdatesForGroup("Afternoon", projects, "none")).toEqual({
      day_part: "afternoon",
      is_evening: false,
    });
    expect(getTaskUpdatesForGroup("Evening", projects, "none")).toEqual({
      day_part: "evening",
      is_evening: true,
    });
    expect(getTaskUpdatesForGroup("active-section", projects, "none")).toEqual({
      day_part: null,
      is_evening: false,
    });
  });

  it("includes non-empty Morning and Afternoon columns in ungrouped getBoardColumns", () => {
    const columns = getBoardColumns({
      active: [makeTask({ id: "t-main" })],
      morning: [makeTask({ id: "t-morning", day_part: "morning" })],
      afternoon: [],
      evening: [],
      completed: [],
      groups: null,
    });

    expect(columns.map((c) => c.title)).toEqual([
      "Tasks",
      "Morning",
      "This Evening",
    ]);
    expect(columns[1].tasks.map((t) => t.id)).toEqual(["t-morning"]);
  });
});
