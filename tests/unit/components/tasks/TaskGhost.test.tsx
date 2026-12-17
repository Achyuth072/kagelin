import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { TaskGhost } from "@/components/tasks/TaskGhost";
import { useUiStore } from "@/lib/store/uiStore";
import type { Task } from "@/lib/types/task";

describe("TaskGhost", () => {
  const baseTask: Task = {
    id: "task-1",
    content: "Implement list ghost parity",
    project_id: "p1",
    priority: 1,
    is_completed: false,
    due_date: "2024-01-01",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_evening: true,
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
    subtasks: [
      {
        id: "s1",
        is_completed: true,
      },
      {
        id: "s2",
        is_completed: false,
      },
    ],
  };

  const project = { color: "#3b82f6", name: "Work" };

  beforeEach(() => {
    useUiStore.setState({ density: "comfortable" });
  });

  it("renders list view with subtask progress badge, overdue indicator, and matching ListTaskCard primitives", () => {
    const { container } = render(
      <TaskGhost
        task={baseTask}
        isDesktop={true}
        project={project}
        viewMode="list"
      />,
    );

    // Subtasks badge should be rendered
    expect(screen.getByText("1/2")).toBeInTheDocument();

    // Priority flag
    expect(screen.getByText("P1")).toBeInTheDocument();

    // Evening badge
    expect(screen.getByText("Evening")).toBeInTheDocument();

    // Due date (2024-01-01 is in the past, so overdue DueDateChip styling should be present)
    const dateText = screen.getByText("Due Jan 1");
    expect(dateText).toBeInTheDocument();
    expect(dateText.parentElement?.className).toContain("font-semibold");

    // Uses ListTaskCard title sizing
    const title = screen.getByText("Implement list ghost parity");
    expect(title.closest("p")?.className).toContain("text-[14px]");

    // Read-only checkbox is disabled
    expect(screen.getByRole("checkbox")).toBeDisabled();

    // Project inline dot exists without a left accent stripe
    const projectDot = container.querySelector(
      'span[style*="background-color"]',
    );
    expect(projectDot).toBeInTheDocument();
    expect(projectDot?.className).toContain("rounded");
    expect(
      container.querySelector('div[style*="background-color"]'),
    ).not.toBeInTheDocument();
  });

  it("respects uiStore density and renders deferred ink and RecurringCalDavBadge", () => {
    useUiStore.setState({ density: "compact" });
    const deferredRecurringTask: Task = {
      ...baseTask,
      do_date: "2099-01-10",
      due_date: null,
      is_evening: false,
      sync_state: "readonly_recurring",
    };

    const { container } = render(
      <TaskGhost
        task={deferredRecurringTask}
        isDesktop={true}
        project={project}
        viewMode="list"
      />,
    );

    const row = container.querySelector('[data-testid="task-list-row"]');
    expect(row?.className).toContain("py-2");
    expect(row).toHaveAttribute("data-temporal-prominence", "deferred");
    expect(screen.getByText("Recurring CalDAV")).toBeInTheDocument();
  });

  it("renders board view with board card layout and step progress badge", () => {
    render(
      <TaskGhost
        task={baseTask}
        isDesktop={true}
        project={project}
        viewMode="board"
      />,
    );

    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText("P1")).toBeInTheDocument();
  });

  it("does not render metadata row when task has no metadata attributes", () => {
    const minimalTask: Task = {
      ...baseTask,
      due_date: null,
      priority: 4,
      is_evening: false,
      subtasks: [],
    };

    render(
      <TaskGhost
        task={minimalTask}
        isDesktop={true}
        project={project}
        viewMode="list"
      />,
    );

    expect(screen.queryByText("P4")).not.toBeInTheDocument();
    expect(screen.queryByText("Evening")).not.toBeInTheDocument();
    expect(screen.queryByText("1/2")).not.toBeInTheDocument();
  });

  it("renders expired do_date with replanning indicator and prompts rescheduling in ghost overlay", () => {
    const replanTask: Task = {
      ...baseTask,
      due_date: null,
      do_date: "2020-01-10",
      is_completed: false,
    };

    render(
      <TaskGhost
        task={replanTask}
        isDesktop={true}
        project={project}
        viewMode="list"
      />,
    );

    const replanChip = screen.getByText("Planned for Jan 10");
    expect(replanChip).toBeInTheDocument();
    expect(replanChip.parentElement).toHaveAttribute(
      "title",
      "Needs rescheduling",
    );
    expect(replanChip.parentElement?.className).toContain("border-dashed");
    expect(replanChip.parentElement?.className).not.toContain("font-bold");
  });

  it("disambiguates expired do_date and overdue due_date in board ghost overlay", () => {
    const dualTask: Task = {
      ...baseTask,
      due_date: "2020-01-15",
      do_date: "2020-01-10",
      is_completed: false,
    };

    render(
      <TaskGhost
        task={dualTask}
        isDesktop={true}
        project={project}
        viewMode="board"
      />,
    );

    const replanChip = screen.getByText("Planned for Jan 10");
    expect(replanChip).toBeInTheDocument();
    expect(replanChip.parentElement).toHaveAttribute(
      "title",
      "Needs rescheduling",
    );
    expect(replanChip.parentElement?.className).toContain("border-dashed");

    const dueChip = screen.getByText("Jan 15");
    expect(dueChip).toBeInTheDocument();
    expect(dueChip.parentElement?.className).toContain("font-semibold");
  });
});
