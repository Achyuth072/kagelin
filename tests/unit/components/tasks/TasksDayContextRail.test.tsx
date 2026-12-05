import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TasksDayContextRail } from "@/components/tasks/TasksDayContextRail";
import type { Task } from "@/lib/types/task";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import { useTimerStore } from "@/lib/store/timerStore";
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

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatTime: (d: Date) => format(d, "HH:mm"),
  }),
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
});
