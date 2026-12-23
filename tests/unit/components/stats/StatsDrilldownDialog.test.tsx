import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { MetricCard } from "@/components/stats/MetricCard";
import { StatsBarList } from "@/components/stats/StatsBarList";
import { ProjectBreakdownCard } from "@/components/stats/breakdowns/ProjectBreakdownCard";
import { PriorityBreakdownCard } from "@/components/stats/breakdowns/PriorityBreakdownCard";
import { TimeOfDayHeatmap } from "@/components/stats/TimeOfDayHeatmap";
import { StatsDrilldownDialog } from "@/components/stats/StatsDrilldownDialog";
import type { Task, Project } from "@/lib/types/task";
import type { Habit } from "@/lib/types/habit";
import type { FocusLog } from "@/lib/types/focus";

const mockTasks: Task[] = [
  {
    id: "t1",
    user_id: "u1",
    project_id: "p1",
    parent_id: null,
    content: "Ship stats drilldown",
    description: null,
    is_completed: true,
    completed_at: new Date().toISOString(),
    priority: 1,
    due_date: null,
    do_date: null,
    is_evening: false,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockLogs: FocusLog[] = [
  {
    id: "l1",
    user_id: "u1",
    task_id: "t1",
    habit_id: null,
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + 1800 * 1000).toISOString(),
    duration_seconds: 1800,
    created_at: new Date().toISOString(),
  },
  {
    id: "l2",
    user_id: "u1",
    task_id: null,
    habit_id: "h1",
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + 900 * 1000).toISOString(),
    duration_seconds: 900,
    created_at: new Date().toISOString(),
  },
  {
    id: "l3",
    user_id: "u1",
    task_id: null,
    habit_id: null,
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + 600 * 1000).toISOString(),
    duration_seconds: 600,
    created_at: new Date().toISOString(),
  },
];

const mockProjects: Project[] = [
  {
    id: "p1",
    user_id: "u1",
    name: "Kagelin",
    color: "#3b82f6",
    view_style: "list",
    is_inbox: false,
    is_archived: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockHabits: Habit[] = [
  {
    id: "h1",
    user_id: "u1",
    name: "Deep reading",
    description: null,
    color: "#22c55e",
    icon: null,
    habit_type: "boolean",
    target_type: null,
    target_value: null,
    unit: null,
    archived_at: null,
    start_date: null,
    sort_order: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockUseTasks = vi.fn((_opts?: unknown) => ({
  data: mockTasks,
  isLoading: false,
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: (opts: unknown) => mockUseTasks(opts),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: true }),
}));

vi.mock("@/lib/mock/mock-store", () => ({
  mockStore: {
    getFocusLogs: () => mockLogs,
  },
}));

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatTime: (date: Date) =>
      `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
  }),
}));

vi.mock("@/lib/hooks/useIsMobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/lib/hooks/useCurrentTime", () => ({
  useCurrentTime: () => new Date(),
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

describe("Stats drill-down interactions", () => {
  beforeEach(() => {
    mockUseTasks.mockClear();
  });

  it("renders MetricCard as a button only when onClick is provided", () => {
    const onClick = vi.fn();

    const { rerender } = render(<MetricCard title="Streak" value="12d" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    rerender(
      <MetricCard
        title="Tasks"
        value="38"
        onClick={onClick}
        ariaLabel="Inspect completed tasks"
      />,
    );
    const btn = screen.getByRole("button", { name: "Inspect completed tasks" });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders StatsBarList rows as buttons when onItemClick is provided", () => {
    const onItemClick = vi.fn();

    render(
      <StatsBarList
        items={[
          {
            key: "p1",
            label: "Kagelin",
            displayValue: "5",
            color: "#3b82f6",
            ratio: 1,
          },
        ]}
        onItemClick={onItemClick}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "View tasks for Kagelin (5)" }),
    );
    expect(onItemClick).toHaveBeenCalledWith(
      expect.objectContaining({ key: "p1", label: "Kagelin" }),
    );
  });

  it("passes excluded top project ids when clicking Other in ProjectBreakdownCard", () => {
    const onSelectProject = vi.fn();

    const data = Array.from({ length: 9 }, (_, i) => ({
      projectId: `p${i + 1}`,
      count: 10 - i,
    }));
    const projects: Project[] = data.map((d, i) => ({
      ...mockProjects[0],
      id: d.projectId,
      name: `Project ${i + 1}`,
    }));

    render(
      <ProjectBreakdownCard
        data={data}
        projects={projects}
        onSelectProject={onSelectProject}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /View tasks for Other/i }),
    );
    expect(onSelectProject).toHaveBeenCalledWith({
      kind: "other",
      excludedProjectIds: ["p1", "p2", "p3", "p4", "p5", "p6", "p7"],
    });
  });

  it("fires onSelectPriority when clicking a PriorityBreakdownCard bar", () => {
    const onSelectPriority = vi.fn();

    render(
      <PriorityBreakdownCard
        data={[
          { priority: 1, count: 4 },
          { priority: 2, count: 2 },
        ]}
        onSelectPriority={onSelectPriority}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /View tasks for P1/i }));
    expect(onSelectPriority).toHaveBeenCalledWith(1);
  });

  it("only calls onSelectCell for populated TimeOfDayHeatmap cells", () => {
    const onSelectCell = vi.fn();
    const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
    matrix[0][9] = 45; // Mon 9:00 AM

    render(<TimeOfDayHeatmap matrix={matrix} onSelectCell={onSelectCell} />);

    // Empty cell
    fireEvent.click(
      screen.getByRole("button", { name: /Mon 10:00 AM: 0m focus/i }),
    );
    expect(onSelectCell).not.toHaveBeenCalled();

    // Populated cell
    fireEvent.click(
      screen.getByRole("button", { name: /Mon 9:00 AM: 45m focus/i }),
    );
    expect(onSelectCell).toHaveBeenCalledWith(0, 9, 45);
  });

  it("does not query completed tasks while StatsDrilldownDialog is closed", () => {
    renderWithQuery(
      <StatsDrilldownDialog
        target={null}
        onOpenChange={vi.fn()}
        projects={mockProjects}
        habits={mockHabits}
        onSelectTask={vi.fn()}
      />,
    );
    expect(mockUseTasks).not.toHaveBeenCalled();
  });

  it("opens task sheet callback when clicking a completed task row in StatsDrilldownDialog", () => {
    const onSelectTask = vi.fn();

    renderWithQuery(
      <StatsDrilldownDialog
        target={{
          kind: "completed-tasks",
          title: "Completed tasks",
          period: "7d",
        }}
        onOpenChange={vi.fn()}
        projects={mockProjects}
        habits={mockHabits}
        onSelectTask={onSelectTask}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Ship stats drilldown/i }),
    );
    expect(onSelectTask).toHaveBeenCalledWith(mockTasks[0]);
  });

  it("resolves linked task/habit titles and falls back to Focus session", async () => {
    renderWithQuery(
      <StatsDrilldownDialog
        target={{
          kind: "focus-sessions",
          title: "Focus sessions",
          period: "7d",
        }}
        onOpenChange={vi.fn()}
        projects={mockProjects}
        habits={mockHabits}
        onSelectTask={vi.fn()}
      />,
    );

    expect(await screen.findByText("Ship stats drilldown")).toBeInTheDocument();
    expect(screen.getByText("Deep reading")).toBeInTheDocument();
    expect(screen.getByText("Focus session")).toBeInTheDocument();
    expect(screen.getByText("30m")).toBeInTheDocument();
    expect(screen.getByText("15m")).toBeInTheDocument();
    expect(screen.getByText("10m")).toBeInTheDocument();
  });

  it("shows Tasks and Focus sessions tabs for activity-day targets", async () => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    renderWithQuery(
      <StatsDrilldownDialog
        target={{
          kind: "activity-day",
          title: "Today",
          date: todayKey,
        }}
        onOpenChange={vi.fn()}
        projects={mockProjects}
        habits={mockHabits}
        onSelectTask={vi.fn()}
      />,
    );

    expect(screen.getByRole("tab", { name: /Tasks/i })).toBeInTheDocument();
    const sessionsTab = screen.getByRole("tab", { name: /Focus sessions/i });
    expect(sessionsTab).toBeInTheDocument();

    fireEvent.mouseDown(sessionsTab, { button: 0 });
    fireEvent.click(sessionsTab);
    expect(await screen.findByText("Deep reading")).toBeInTheDocument();
  });
});
