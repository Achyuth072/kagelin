import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TasksDayContextRail } from "@/components/tasks/TasksDayContextRail";
import type { Task } from "@/lib/types/task";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import { ENTRY_VALUE_DONE, type HabitWithEntries } from "@/lib/types/habit";
import { useTimerStore } from "@/lib/store/timerStore";
import { useUiStore } from "@/lib/store/uiStore";
import { format } from "date-fns";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

const mockEvents: CalendarEvent[] = [];
vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useDedicatedCalendarEventsQuery: () => ({ data: mockEvents }),
}));

let mockFocusSeconds = 0;
vi.mock("@/lib/hooks/useTodayFocusSessions", () => ({
  useTodayFocusTotalSeconds: () => ({ data: mockFocusSeconds }),
}));

let mockHabits: HabitWithEntries[] = [];
const mockMarkHabitComplete = vi.fn();

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: mockHabits }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useMarkHabitComplete: () => ({ mutate: mockMarkHabitComplete }),
}));

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatTime: (d: Date) => format(d, "HH:mm"),
  }),
}));

const mockCreateTaskMutate = vi.fn();
vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTask: () => ({ mutate: mockCreateTaskMutate }),
}));

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Sample task",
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
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    subtasks: [],
    ...overrides,
  };
}

describe("TasksDayContextRail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.length = 0;
    mockFocusSeconds = 0;
    mockHabits = [];
  });

  it("displays overdue (do_date || due_date), today, and completed counts with warning emphasis", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tasks: Task[] = [
      makeTask({ id: "1", due_date: "2020-01-10" }),
      makeTask({ id: "1b", do_date: "2020-01-10" }),
      makeTask({ id: "1c", due_date: "2020-01-10", do_date: "2099-01-10" }),
      makeTask({ id: "2", do_date: todayStr }),
      makeTask({ id: "3", due_date: todayStr }),
      makeTask({ id: "4", is_completed: true, due_date: "2020-01-10" }),
    ];

    render(<TasksDayContextRail tasks={tasks} completedCount={3} />);

    const overdue = screen.getByTestId("context-rail-overdue-count");
    expect(overdue).toHaveTextContent("2");
    expect(overdue).toHaveClass("text-warning-surface-foreground");

    expect(screen.getByTestId("context-rail-today-count")).toHaveTextContent(
      "2",
    );
    expect(screen.getByTestId("context-rail-done-count")).toHaveTextContent(
      "3",
    );
  });

  it("renders today's upcoming schedule events and empty state fallback", () => {
    const { rerender } = render(
      <TasksDayContextRail tasks={[]} completedCount={0} />,
    );
    expect(screen.getByText("No upcoming events today.")).toBeInTheDocument();

    const futureToday = new Date();
    futureToday.setHours(23, 0, 0, 0);
    const futureEnd = new Date();
    futureEnd.setHours(23, 45, 0, 0);

    mockEvents.push({
      id: "ev-1",
      user_id: "u1",
      title: "Architecture Sync",
      description: null,
      location: null,
      start_time: futureToday.toISOString(),
      end_time: futureEnd.toISOString(),
      all_day: false,
      color: "#4B6CB7",
      category: null,
      recurrence_rule: null,
      remote_id: null,
      remote_calendar_id: null,
      etag: null,
      ics_uid: null,
      sync_state: null,
      is_archived: false,
      metadata: null,
      created_at: futureToday.toISOString(),
      updated_at: futureToday.toISOString(),
    });

    rerender(<TasksDayContextRail tasks={[]} completedCount={0} />);
    expect(screen.getByText("Architecture Sync")).toBeInTheDocument();
  });

  it("displays today's focus time total and launches focus on click", () => {
    mockFocusSeconds = 4500; // 1h 15m
    const requestFocusStartSpy = vi.spyOn(
      useTimerStore.getState(),
      "requestFocusStart",
    );

    render(<TasksDayContextRail tasks={[]} completedCount={0} />);

    expect(screen.getByTestId("context-rail-focus-sessions")).toHaveTextContent(
      "1h 15m today",
    );

    fireEvent.click(
      screen.getByRole("button", { name: /start focus session/i }),
    );
    expect(requestFocusStartSpy).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/focus");
  });

  it("renders collapsible Habits Today module with 1-tap boolean toggle and measurable quick increment", () => {
    const todayKey = format(new Date(), "yyyy-MM-dd");
    mockHabits = [
      {
        id: "h-bool",
        user_id: "user-1",
        name: "Journal",
        description: null,
        color: "#4B6CB7",
        icon: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        archived_at: null,
        start_date: "2026-01-01",
        sort_order: 0,
        habit_type: "boolean",
        frequency_count: 1,
        frequency_days: 1,
        frequency_period: "day",
        entries: [],
      },
      {
        id: "h-meas",
        user_id: "user-1",
        name: "Water",
        description: null,
        color: "#2E8B57",
        icon: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        archived_at: null,
        start_date: "2026-01-01",
        sort_order: 1,
        habit_type: "measurable",
        frequency_count: 1,
        frequency_days: 1,
        frequency_period: "day",
        target_type: "at_least",
        target_value: 8,
        unit: "glasses",
        entries: [
          {
            id: "e-w",
            habit_id: "h-meas",
            date: todayKey,
            value: 3,
            created_at: new Date().toISOString(),
          },
        ],
      },
    ];

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <TasksDayContextRail tasks={[]} completedCount={0} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("habits-today-count")).toHaveTextContent("0/2");
    expect(screen.getByText("Journal")).toBeInTheDocument();
    expect(screen.getByText("3/8 glasses")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Complete Journal" }));
    expect(mockMarkHabitComplete).toHaveBeenCalledWith({
      habitId: "h-bool",
      date: todayKey,
      value: ENTRY_VALUE_DONE,
    });

    fireEvent.click(screen.getByRole("button", { name: "Increment Water" }));
    expect(mockMarkHabitComplete).toHaveBeenCalledWith({
      habitId: "h-meas",
      date: todayKey,
      value: 4,
    });

    const toggleCollapse = screen.getByRole("button", {
      name: /Habits Today/i,
    });
    expect(toggleCollapse).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggleCollapse);
    expect(toggleCollapse).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("habits-today-list")).not.toBeInTheDocument();
  });

  it("shows Today Limit capacity signal in the summary card when active top-level Today tasks exceed todayLimit", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tasks: Task[] = [
      makeTask({ id: "1", do_date: todayStr }),
      makeTask({ id: "2", do_date: todayStr }),
      makeTask({ id: "3", do_date: todayStr }),
      makeTask({ id: "4", do_date: todayStr }),
      makeTask({ id: "5", do_date: todayStr }),
      makeTask({ id: "6", do_date: todayStr }),
      makeTask({ id: "step-1", parent_id: "1", do_date: todayStr }),
      makeTask({
        id: "win-1",
        do_date: todayStr,
        is_completed: true,
        completed_at: new Date().toISOString(),
      }),
    ];

    useUiStore.setState({ todayLimit: 5 });
    const { rerender } = render(
      <TasksDayContextRail tasks={tasks} completedCount={1} />,
    );
    expect(screen.getByTestId("context-rail-today-limit")).toHaveTextContent(
      "6 / 5 active",
    );

    useUiStore.setState({ todayLimit: 0 });
    rerender(<TasksDayContextRail tasks={tasks} completedCount={1} />);
    expect(
      screen.queryByTestId("context-rail-today-limit"),
    ).not.toBeInTheDocument();
  });

  it("captures a completed win for today via Log a Win popover", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <TasksDayContextRail tasks={[]} completedCount={0} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /log a win/i }));
    const input = screen.getByLabelText("Win description");
    fireEvent.change(input, { target: { value: "Fixed flaky build" } });
    fireEvent.click(screen.getByRole("button", { name: /^log$/i }));

    expect(mockCreateTaskMutate).toHaveBeenCalledTimes(1);
    const payload = mockCreateTaskMutate.mock.calls[0][0];
    expect(payload.content).toBe("Fixed flaky build");
    expect(payload.is_completed).toBe(true);
    expect(payload.do_date).toBe(todayStr);
    expect(payload.completed_at).toBeTruthy();
  });

  it("shows meeting capacity in Schedule card when enabled with timed meetings", () => {
    const today = new Date();
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      10,
      0,
      0,
    );
    const end = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      12,
      0,
      0,
    );

    mockEvents.length = 0;
    useUiStore.setState({ dailyCapacityHours: 8 });
    const { rerender } = render(
      <TasksDayContextRail tasks={[]} completedCount={0} />,
    );
    expect(
      screen.queryByTestId("context-rail-capacity"),
    ).not.toBeInTheDocument();

    mockEvents.push({
      id: "cap-1",
      user_id: "user-1",
      title: "Team Sync",
      description: null,
      location: null,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      all_day: false,
      color: "#3b82f6",
      category: null,
      recurrence_rule: null,
      remote_id: null,
      remote_calendar_id: null,
      etag: null,
      ics_uid: null,
      sync_state: null,
      is_archived: false,
      metadata: null,
      created_at: start.toISOString(),
      updated_at: start.toISOString(),
    });
    rerender(<TasksDayContextRail tasks={[]} completedCount={0} />);
    const indicator = screen.getByTestId("context-rail-capacity");
    expect(indicator).toHaveTextContent("2h meetings · 6h open");
    expect(indicator).toHaveClass("text-muted-foreground");

    useUiStore.setState({ dailyCapacityHours: 2 });
    rerender(<TasksDayContextRail tasks={[]} completedCount={0} />);
    const full = screen.getByTestId("context-rail-capacity");
    expect(full).toHaveTextContent("2h meetings · 0m open");
    expect(full).toHaveClass("text-destructive-surface-foreground");

    useUiStore.setState({ dailyCapacityHours: 0 });
    rerender(<TasksDayContextRail tasks={[]} completedCount={0} />);
    expect(
      screen.queryByTestId("context-rail-capacity"),
    ).not.toBeInTheDocument();
  });
});
