import { describe, it, expect } from "vitest";
import { formatTodayAsMarkdown } from "@/lib/utils/today-markdown";
import type { Task } from "@/lib/types/task";

function createTask(partial: Partial<Task>): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Task title",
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
    created_at: "2026-11-20T10:00:00.000Z",
    updated_at: "2026-11-20T10:00:00.000Z",
    ...partial,
  };
}

describe("formatTodayAsMarkdown", () => {
  const refDate = new Date("2026-11-28T12:00:00");

  it("outputs empty message when no tasks exist", () => {
    const md = formatTodayAsMarkdown([], refDate);
    expect(md).toBe("# Today — Sat, Nov 28\n\n_No tasks scheduled._");
  });

  it("outputs empty message when tasks are for future dates only", () => {
    const futureTask = createTask({
      content: "Future task",
      do_date: "2026-11-29T10:00:00",
    });
    const md = formatTodayAsMarkdown([futureTask], refDate);
    expect(md).toBe("# Today — Sat, Nov 28\n\n_No tasks scheduled._");
  });

  it("formats active tasks scheduled for today under ## Focus with priority and time", () => {
    const task = createTask({
      content: "Task title",
      priority: 1,
      do_date: "2026-11-28T15:00:00",
    });

    const md = formatTodayAsMarkdown([task], refDate);
    expect(md).toBe(
      "# Today — Sat, Nov 28\n\n## Focus\n- [ ] Task title (P1 · 3:00 PM)",
    );
  });

  it("formats active task with priority only (P2) under ## Focus", () => {
    const task = createTask({
      content: "Design review",
      priority: 2,
      do_date: "2026-11-28",
    });

    const md = formatTodayAsMarkdown([task], refDate);
    expect(md).toBe(
      "# Today — Sat, Nov 28\n\n## Focus\n- [ ] Design review (P2)",
    );
  });

  it("formats active task with time only when priority is P4 (default)", () => {
    const task = createTask({
      content: "Call dentist",
      priority: 4,
      due_date: "2026-11-28T14:30:00",
    });

    const md = formatTodayAsMarkdown([task], refDate);
    expect(md).toBe(
      "# Today — Sat, Nov 28\n\n## Focus\n- [ ] Call dentist (2:30 PM)",
    );
  });

  it("formats active task without priority or time plainly", () => {
    const task = createTask({
      content: "Water plants",
      priority: 4,
      do_date: "2026-11-28",
    });

    const md = formatTodayAsMarkdown([task], refDate);
    expect(md).toBe("# Today — Sat, Nov 28\n\n## Focus\n- [ ] Water plants");
  });

  it("formats overdue tasks under ## Overdue", () => {
    const overdueTask = createTask({
      content: "Submit tax forms",
      priority: 1,
      due_date: "2026-11-25T17:00:00",
    });

    const md = formatTodayAsMarkdown([overdueTask], refDate);
    expect(md).toBe(
      "# Today — Sat, Nov 28\n\n## Overdue\n- [ ] Submit tax forms (P1 · 5:00 PM)",
    );
  });

  it("formats completed tasks under ## Completed and ignores tasks completed on past days", () => {
    const completedToday = createTask({
      content: "Finished task",
      is_completed: true,
      completed_at: "2026-11-28T09:15:00",
    });
    const completedYesterday = createTask({
      content: "Yesterday task",
      is_completed: true,
      completed_at: "2026-11-27T18:00:00",
    });

    const md = formatTodayAsMarkdown(
      [completedToday, completedYesterday],
      refDate,
    );
    expect(md).toBe(
      "# Today — Sat, Nov 28\n\n## Completed\n- [x] Finished task",
    );
  });

  it("formats mixed day with Focus, Overdue, and Completed sections in clean order", () => {
    const activeTask = createTask({
      content: "Task title",
      priority: 1,
      do_date: "2026-11-28T15:00:00",
    });
    const overdueTask = createTask({
      content: "Missed deadline",
      priority: 2,
      due_date: "2026-11-27T12:00:00",
    });
    const completedTask = createTask({
      content: "Finished task",
      is_completed: true,
      completed_at: "2026-11-28T10:00:00",
    });

    const md = formatTodayAsMarkdown(
      [activeTask, overdueTask, completedTask],
      refDate,
    );

    const expected = [
      "# Today — Sat, Nov 28",
      "",
      "## Focus",
      "- [ ] Task title (P1 · 3:00 PM)",
      "",
      "## Overdue",
      "- [ ] Missed deadline (P2 · 12:00 PM)",
      "",
      "## Completed",
      "- [x] Finished task",
    ].join("\n");

    expect(md).toBe(expected);
  });

  it("omits empty sections cleanly", () => {
    const activeTask = createTask({
      content: "Only focus task",
      priority: 3,
      do_date: "2026-11-28",
    });

    const md = formatTodayAsMarkdown([activeTask], refDate);
    expect(md).not.toContain("## Overdue");
    expect(md).not.toContain("## Completed");
    expect(md).toBe(
      "# Today — Sat, Nov 28\n\n## Focus\n- [ ] Only focus task (P3)",
    );
  });

  it("uses current date when now argument is omitted", () => {
    const md = formatTodayAsMarkdown([]);
    expect(md).toMatch(
      /^# Today — [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}\n\n_No tasks scheduled\._$/,
    );
  });
});
