import { render, screen } from "@testing-library/react";
import { BoardTaskCard } from "@/components/tasks/BoardTaskCard";
import { describe, it, expect } from "vitest";
import type { Task } from "@/lib/types/task";

describe("BoardTaskCard Visuals", () => {
  const mockTask: Task = {
    id: "1",
    content: "Test Task",
    project_id: "inbox",
    priority: 1,
    is_completed: false,
    due_date: "2024-01-01",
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

  const mockProject = { color: "#ff0000", name: "Inbox" };

  it("should have 'group' class on the container for hover functionality", () => {
    const { container } = render(
      <BoardTaskCard
        task={mockTask}
        project={mockProject}
        handleComplete={() => {}}
        handlePlayFocus={() => {}}
      />,
    );

    const card = container.firstChild as HTMLElement;
    expect(card.className).toContain("group");
  });

  it("should have metadata elements that are always visible", () => {
    render(
      <BoardTaskCard
        task={mockTask}
        project={mockProject}
        handleComplete={() => {}}
        handlePlayFocus={() => {}}
      />,
    );

    // Check for always-visible metadata (Calendar and Flag icons)
    expect(screen.getByText("Jan 1")).toBeTruthy();
    expect(screen.getByText("P1")).toBeTruthy();

    // Verify footer doesn't fade anymore (metadata row is now part of the content stack)
    const dateText = screen.getByText("Jan 1");
    const metadataRow = dateText.parentElement;
    expect(metadataRow?.className).not.toContain("group-hover/card:opacity-0");
  });

  it("should display inline project color dot without a left accent bar when project is provided", () => {
    const { container } = render(
      <BoardTaskCard
        task={mockTask}
        project={mockProject}
        handleComplete={() => {}}
        handlePlayFocus={() => {}}
      />,
    );

    const projectSwatch = container.querySelector(
      'span[style*="background-color: rgb(255, 0, 0)"]',
    );
    expect(projectSwatch).toBeTruthy();
    expect(projectSwatch?.className).toContain("rounded-[2px]");
    expect(
      container.querySelector('div[style*="background-color: rgb(255, 0, 0)"]'),
    ).toBeNull();
  });
});
