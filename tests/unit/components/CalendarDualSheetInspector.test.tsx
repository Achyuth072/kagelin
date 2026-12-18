import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CalendarPage from "../../../app/calendar/page";
import type { CalendarEventUI } from "@/lib/types/calendar-event";
import type { HabitWithEntries } from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";

let mockIsDockedWide = true;
const mockOpenCreateEvent = vi.fn();
const mockSetView = vi.fn();
const mockSetDate = vi.fn();
let mockEvents: CalendarEventUI[] = [];
let mockFullTask: Task | null = null;
let mockHabits: HabitWithEntries[] = [];

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) =>
    query === "(min-width: 1280px)" ? mockIsDockedWide : false,
}));

vi.mock("@/lib/hooks/useIsMobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/lib/hooks/useIsAnyModalOpen", () => ({
  useIsAnyModalOpen: () => false,
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useCalendarEvents", () => ({
  useCalendarEvents: () => {},
}));

vi.mock("@/lib/hooks/useCalendarSync", () => ({
  useCalendarSync: () => {},
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTask: (id: string | null) => ({
    data: id && mockFullTask && mockFullTask.id === id ? mockFullTask : null,
  }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: mockHabits }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useUpdateTask: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/calendar/store", () => ({
  useCalendarStore: () => ({
    currentDate: new Date("2026-12-03T12:00:00Z"),
    view: "month",
    events: mockEvents,
    setView: mockSetView,
    setDate: mockSetDate,
    openCreateEvent: mockOpenCreateEvent,
  }),
}));

vi.mock("@/components/calendar/CalendarReconnectBanner", () => ({
  CalendarReconnectBanner: () => null,
}));

vi.mock("@/components/calendar/CalendarToolbar", () => ({
  CalendarToolbar: ({ onCreateEvent }: { onCreateEvent: () => void }) => (
    <div data-testid="calendar-toolbar">
      <button type="button" onClick={onCreateEvent}>
        New Event
      </button>
    </div>
  ),
}));

vi.mock("@/components/calendar/MonthView", () => ({
  MonthView: ({
    events,
    onEventClick,
    onDateClick,
  }: {
    events: CalendarEventUI[];
    onEventClick: (event: CalendarEventUI) => void;
    onDateClick: (date: Date) => void;
  }) => (
    <div data-testid="month-view">
      <button
        type="button"
        data-testid="empty-date-cell"
        onClick={() => onDateClick(new Date("2026-12-04T09:00:00Z"))}
      >
        Empty Date
      </button>
      {events.map((event) => (
        <div
          key={event.id}
          data-calendar-item="true"
          data-testid={`calendar-item-${event.id}`}
          role="button"
          tabIndex={0}
          onClick={() => onEventClick(event)}
        >
          {event.title}
        </div>
      ))}
    </div>
  ),
}));

vi.mock("@/components/calendar/EventView", () => ({
  EventView: ({
    event,
    layout,
  }: {
    event?: CalendarEventUI;
    layout?: "sheet" | "panel";
  }) => (
    <div
      data-testid="mock-event-view"
      data-layout={layout}
      data-event-id={event?.id ?? ""}
      data-readonly={String(Boolean(event?.metadata?.recurring_series_id))}
    >
      {event?.title}
    </div>
  ),
}));

vi.mock("@/components/tasks/TaskDetailPanel", () => ({
  TaskDetailPanel: ({
    task,
    onClose,
  }: {
    task: Task | null;
    onClose?: () => void;
  }) => (
    <div data-testid="mock-task-detail-panel" data-task-id={task?.id ?? ""}>
      <span>{task?.content}</span>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Close task details">
          Close
        </button>
      )}
    </div>
  ),
}));

vi.mock("@/components/tasks/TaskSheet", () => ({
  default: ({
    open,
    initialTask,
  }: {
    open: boolean;
    initialTask: Task | null;
  }) =>
    open ? (
      <div data-testid="mock-task-sheet" data-task-id={initialTask?.id ?? ""}>
        {initialTask?.content}
      </div>
    ) : null,
}));

vi.mock("@/components/habits/HabitDetailPanel", () => ({
  HabitDetailPanel: ({
    habit,
    entryDate,
    onClose,
  }: {
    habit: HabitWithEntries | null;
    entryDate?: string;
    onClose?: () => void;
  }) => (
    <div
      data-testid="mock-habit-detail-panel"
      data-habit-id={habit?.id ?? ""}
      data-entry-date={entryDate ?? ""}
    >
      <span>{habit?.name}</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close habit details"
        >
          Close
        </button>
      )}
    </div>
  ),
}));

vi.mock("@/components/habits/HabitSheet", () => ({
  HabitSheet: ({
    open,
    initialHabit,
    entryDate,
  }: {
    open: boolean;
    initialHabit: HabitWithEntries | null;
    entryDate?: string;
  }) =>
    open ? (
      <div
        data-testid="mock-habit-sheet"
        data-habit-id={initialHabit?.id ?? ""}
        data-entry-date={entryDate ?? ""}
      >
        {initialHabit?.name}
      </div>
    ) : null,
}));

const regularEvent: CalendarEventUI = {
  id: "evt-1",
  title: "Design Sync",
  start: new Date("2026-12-03T10:00:00Z"),
  end: new Date("2026-12-03T11:00:00Z"),
  allDay: false,
  color: "#3b82f6",
  category: "event",
};

const readOnlyEvent: CalendarEventUI = {
  id: "evt-readonly",
  title: "External Standup",
  start: new Date("2026-12-03T13:00:00Z"),
  end: new Date("2026-12-03T13:30:00Z"),
  allDay: false,
  color: "#10b981",
  category: "event",
  metadata: { recurring_series_id: "ext-series-1" },
};

const taskEvent: CalendarEventUI = {
  id: "task-1",
  title: "Ship Calendar Inspector",
  start: new Date("2026-12-03T15:00:00Z"),
  end: new Date("2026-12-03T16:00:00Z"),
  allDay: false,
  color: "#f59e0b",
  category: "task",
};

const taskRecord = {
  id: "task-1",
  content: "Ship Calendar Inspector",
} as unknown as Task;

describe("Calendar Dual-Sheet Inspector", () => {
  beforeEach(() => {
    mockIsDockedWide = true;
    mockEvents = [regularEvent, readOnlyEvent, taskEvent];
    mockFullTask = taskRecord;
    mockOpenCreateEvent.mockClear();
  });

  it("opens an event in the docked inspector on xl+ using EventView panel layout", () => {
    render(<CalendarPage />);

    const inspector = screen.getByTestId("docked-calendar-inspector");
    expect(inspector.className).toContain("w-0");

    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));

    expect(mockOpenCreateEvent).not.toHaveBeenCalled();
    expect(inspector.className).toContain("w-[380px]");
    const eventView = screen.getByTestId("mock-event-view");
    expect(eventView.getAttribute("data-layout")).toBe("panel");
    expect(eventView.getAttribute("data-event-id")).toBe("evt-1");
    expect(eventView.getAttribute("data-readonly")).toBe("false");
  });

  it("preserves read-only display for external recurring events in the docked inspector", () => {
    render(<CalendarPage />);

    fireEvent.click(screen.getByTestId("calendar-item-evt-readonly"));

    const eventView = screen.getByTestId("mock-event-view");
    expect(eventView.getAttribute("data-layout")).toBe("panel");
    expect(eventView.getAttribute("data-event-id")).toBe("evt-readonly");
    expect(eventView.getAttribute("data-readonly")).toBe("true");
  });

  it("opens a task in the docked inspector using TaskDetailPanel and swaps cleanly from an event", () => {
    render(<CalendarPage />);

    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    expect(screen.getByTestId("mock-event-view")).toBeTruthy();

    fireEvent.click(screen.getByTestId("calendar-item-task-1"));
    expect(screen.queryByTestId("mock-task-sheet")).toBeNull();
    const taskPanel = screen.getByTestId("mock-task-detail-panel");
    expect(taskPanel.getAttribute("data-task-id")).toBe("task-1");
    expect(screen.getByTestId("docked-calendar-inspector").className).toContain(
      "w-[380px]",
    );
  });

  it("dismisses via close button, Escape, and outside pointerdown, while ignoring calendar items", () => {
    render(<CalendarPage />);
    const inspector = screen.getByTestId("docked-calendar-inspector");

    // Dismiss via header close button
    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    expect(inspector.className).toContain("w-[380px]");
    fireEvent.click(screen.getByLabelText("Close event details"));
    expect(inspector.className).toContain("w-0");

    // Dismiss via Escape
    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    expect(inspector.className).toContain("w-[380px]");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(inspector.className).toContain("w-0");

    // Pointerdown on a calendar item does NOT dismiss
    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    fireEvent.pointerDown(screen.getByTestId("calendar-item-evt-readonly"), {
      button: 0,
    });
    expect(inspector.className).toContain("w-[380px]");

    // Pointerdown outside (e.g. toolbar) dismisses
    fireEvent.pointerDown(screen.getByTestId("calendar-toolbar"), {
      button: 0,
    });
    expect(inspector.className).toContain("w-0");
  });

  it("preserves modal event creation on xl+ viewports", () => {
    render(<CalendarPage />);

    fireEvent.click(screen.getByText("New Event"));
    expect(mockOpenCreateEvent).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("empty-date-cell"));
    expect(mockOpenCreateEvent).toHaveBeenCalledTimes(2);
  });

  it("uses CreateEventDialog and TaskSheet below 1280px", () => {
    mockIsDockedWide = false;
    render(<CalendarPage />);

    expect(screen.queryByTestId("docked-calendar-inspector")).toBeNull();

    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    expect(mockOpenCreateEvent).toHaveBeenCalledWith(undefined, regularEvent);

    fireEvent.click(screen.getByTestId("calendar-item-task-1"));
    const taskSheet = screen.getByTestId("mock-task-sheet");
    expect(taskSheet.getAttribute("data-task-id")).toBe("task-1");
  });

  it("opens a virtual Habit Block in HabitDetailPanel on xl+ and HabitSheet below 1280px", () => {
    const habit: HabitWithEntries = {
      id: "habit-1",
      user_id: "user-1",
      name: "Morning Walk",
      description: null,
      color: "#4A7C59",
      icon: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      archived_at: null,
      start_date: "2026-12-01",
      sort_order: 0,
      reminder_time: "08:00",
      reminder_days: 127,
      show_on_calendar: true,
      default_duration_minutes: 30,
      entries: [],
    };
    const habitBlock: CalendarEventUI = {
      id: "habit:habit-1:2026-12-03",
      title: "Morning Walk",
      start: new Date("2026-12-03T08:00:00Z"),
      end: new Date("2026-12-03T08:30:00Z"),
      allDay: false,
      color: "#4A7C59",
      category: "habit",
      metadata: {
        habitId: "habit-1",
        date: "2026-12-03",
        isDone: false,
        isVirtualHabitBlock: true,
      },
    };
    mockHabits = [habit];
    mockEvents = [habitBlock];

    const { unmount } = render(<CalendarPage />);
    fireEvent.click(
      screen.getByTestId("calendar-item-habit:habit-1:2026-12-03"),
    );
    const panel = screen.getByTestId("mock-habit-detail-panel");
    expect(panel.getAttribute("data-habit-id")).toBe("habit-1");
    expect(panel.getAttribute("data-entry-date")).toBe("2026-12-03");
    unmount();

    mockIsDockedWide = false;
    render(<CalendarPage />);
    fireEvent.click(
      screen.getByTestId("calendar-item-habit:habit-1:2026-12-03"),
    );
    const sheet = screen.getByTestId("mock-habit-sheet");
    expect(sheet.getAttribute("data-habit-id")).toBe("habit-1");
    expect(sheet.getAttribute("data-entry-date")).toBe("2026-12-03");
  });
});
