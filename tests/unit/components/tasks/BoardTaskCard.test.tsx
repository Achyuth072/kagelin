import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { BoardTaskCard } from "@/components/tasks/BoardTaskCard";
import type { Task } from "@/lib/types/task";
import React from "react";

describe("BoardTaskCard", () => {
  const baseTask: Task = {
    id: "board-task-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Kanban Item",
    description: null,
    priority: 1,
    due_date: "2026-12-01",
    do_date: null,
    is_evening: false,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    subtasks: [],
  };

  it("renders priority glyph and padded 44px checkbox bounds", () => {
    const handleComplete = vi.fn();
    render(
      <BoardTaskCard
        task={baseTask}
        project={{ color: "#3b82f6", name: "Work" }}
        handleComplete={handleComplete}
        handlePlayFocus={vi.fn()}
      />,
    );

    // 44px tap area via h-11 w-11 -m-3.5 on TaskCheckbox
    const checkbox = screen.getByRole("checkbox");
    expect(checkbox.className).toContain("h-11");
    expect(checkbox.className).toContain("w-11");
    expect(checkbox.className).toContain("-m-3.5");

    // Stepped priority glyph for P1
    const glyph = screen.getByRole("img", { name: "Priority P1" });
    expect(glyph).toBeInTheDocument();
    expect(screen.getByText("P1")).toBeInTheDocument();

    // Project chip
    expect(screen.getByText("Work")).toBeInTheDocument();

    // Checkbox toggle & WCAG 1.4.11 contrast border
    const visualBox = checkbox.querySelector("span");
    expect(visualBox?.className).toContain("border-muted-foreground");
    expect(visualBox?.className).toContain("border-2");
    expect(visualBox?.className).toContain("w-[18px]");
    expect(visualBox?.className).toContain("h-[18px]");
    fireEvent.click(checkbox);
    expect(handleComplete).toHaveBeenCalled();
  });

  it("renders planned do_date chip with CalendarClock and accessible high-contrast emphasis", () => {
    const plannedTask: Task = {
      ...baseTask,
      do_date: new Date().toISOString().split("T")[0],
    };
    render(
      <BoardTaskCard
        task={plannedTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
      />,
    );

    const plannedChip = screen.getByText("Planned Today").parentElement;
    expect(plannedChip).toBeInTheDocument();
    expect(plannedChip).toHaveClass("text-foreground", "font-semibold");
  });

  it("renders overdue due_date chip with high-contrast emphasis", () => {
    const overdueTask: Task = {
      ...baseTask,
      due_date: "2020-01-01",
    };
    render(
      <BoardTaskCard
        task={overdueTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
      />,
    );

    const dueChip = screen.getByText("Jan 1").parentElement;
    expect(dueChip).toHaveClass(
      "text-warning-surface-foreground",
      "font-semibold",
    );
  });

  it("renders expired do_date with operational replanning styling and prompt without overdue breach badge", () => {
    const replanTask: Task = {
      ...baseTask,
      do_date: "2020-01-15",
      due_date: null,
      is_completed: false,
    };
    render(
      <BoardTaskCard
        task={replanTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
      />,
    );

    const replanChip = screen.getByText("Planned for Jan 15").parentElement;
    expect(replanChip).toBeInTheDocument();
    expect(replanChip).toHaveAttribute("title", "Needs rescheduling");
    expect(replanChip).toHaveClass("border-dashed");
    expect(replanChip).not.toHaveClass("font-semibold", "bg-secondary/70");
  });

  it("clearly disambiguates expired do_date and expired due_date on board card", () => {
    const dualTask: Task = {
      ...baseTask,
      do_date: "2020-01-10",
      due_date: "2020-01-15",
      is_completed: false,
    };
    render(
      <BoardTaskCard
        task={dualTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
      />,
    );

    const replanChip = screen.getByText("Planned for Jan 10").parentElement;
    expect(replanChip).toBeInTheDocument();
    expect(replanChip).toHaveAttribute("title", "Needs rescheduling");
    expect(replanChip).toHaveClass("border-dashed");
    expect(replanChip).not.toHaveClass("font-semibold", "bg-secondary/70");

    const dueChip = screen.getByText("Jan 15").parentElement;
    expect(dueChip).toBeInTheDocument();
    expect(dueChip).toHaveClass(
      "text-warning-surface-foreground",
      "font-semibold",
    );
    expect(dueChip).not.toHaveClass("border-dashed");
  });

  it("renders pre-allocated zero-jump action cluster with play and delete buttons", () => {
    const handleDelete = vi.fn();
    const handleFocus = vi.fn();

    render(
      <BoardTaskCard
        task={baseTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={handleFocus}
        onDeleteRequest={handleDelete}
      />,
    );

    const actionCluster = screen.getByTestId("board-hover-actions");
    expect(actionCluster).toHaveClass("w-14", "justify-end");

    const deleteBtn = screen.getByRole("button", { name: "Delete task" });
    fireEvent.click(deleteBtn);
    expect(handleDelete).toHaveBeenCalled();

    const focusBtn = screen.getByRole("button", { name: "Start focus timer" });
    fireEvent.click(focusBtn);
    expect(handleFocus).toHaveBeenCalled();
  });

  it("renders 16x16 squircle checkbox with brand fill and custom checkmark when completed", () => {
    const completedTask: Task = {
      ...baseTask,
      is_completed: true,
    };
    render(
      <BoardTaskCard
        task={completedTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
      />,
    );

    const checkbox = screen.getByRole("checkbox");
    expect(checkbox).toHaveAttribute("aria-checked", "true");
    const squircle = checkbox.querySelector("span");
    expect(squircle).toHaveClass(
      "w-[18px]",
      "h-[18px]",
      "rounded-[5px]",
      "border-2",
      "bg-brand",
      "border-brand",
      "text-brand-foreground",
    );
  });

  it("renders crisp matte indicator with data-vim-focused and aria-current when isKeyboardSelected is true", () => {
    const { container } = render(
      <BoardTaskCard
        task={baseTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
        isKeyboardSelected={true}
      />,
    );

    const card = container.firstElementChild;
    expect(card).toHaveAttribute("data-vim-focused", "true");
    expect(card).toHaveAttribute("aria-current", "true");
    expect(card?.className).toContain("ring-1");
    expect(card?.className).toContain("ring-inset");
    expect(card?.className).toContain("ring-brand-text");
    expect(card?.className).toContain("bg-accent");
  });

  it("renders crisp matte indicator and aria-current without data-vim-focused when isInspected is true", () => {
    const { container } = render(
      <BoardTaskCard
        task={baseTask}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
        isInspected={true}
      />,
    );

    const card = container.firstElementChild;
    expect(card).not.toHaveAttribute("data-vim-focused");
    expect(card).toHaveAttribute("aria-current", "true");
    expect(card).not.toHaveAttribute("aria-selected", "true");
    expect(card?.className).toContain("ring-1");
    expect(card?.className).toContain("ring-inset");
    expect(card?.className).toContain("ring-brand-text");
    expect(card?.className).toContain("bg-accent");
  });

  it("falls back to legacy task content URL for the one-click link chip and stops propagation", () => {
    const onCardClick = vi.fn();
    const task: Task = {
      ...baseTask,
      description: null,
      content: "Review https://linear.app/issue/KAG-42",
    };

    render(
      <BoardTaskCard
        task={task}
        project={undefined}
        handleComplete={vi.fn()}
        handlePlayFocus={vi.fn()}
        onClick={onCardClick}
      />,
    );

    const link = screen.getByTestId("task-link-chip");
    expect(link).toHaveAttribute("href", "https://linear.app/issue/KAG-42");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("linear.app");

    fireEvent.click(link);
    expect(onCardClick).not.toHaveBeenCalled();
  });
});
