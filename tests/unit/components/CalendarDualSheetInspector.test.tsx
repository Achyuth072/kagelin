import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CalendarPage from "../../../app/calendar/page";
import { DayColumn } from "@/components/calendar/DayColumn";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import { MobileWeekGrid } from "@/components/calendar/MobileWeekGrid";
import type { CalendarEventUI } from "@/lib/types/calendar-event";
import type { HabitWithEntries } from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";

let mockIsDockedWide = true;
let mockIsMobile = false;
let mockSavedDailyNoteDates: Set<string> = new Set();
const mockOpenCreateEvent = vi.fn();
const mockSetView = vi.fn();
const mockSetDate = vi.fn();
let mockEvents: CalendarEventUI[] = [];
let mockFullTask: Task | null = null;
let mockHabits: HabitWithEntries[] = [];

vi.mock("@/lib/vault/provider", () => ({
  useOptionalVault: () => ({
    savedDailyNoteDates: mockSavedDailyNoteDates,
  }),
}));

vi.mock("@/components/notes/NoteView", () => ({
  NoteView: ({ path, dailyDate }: { path: string; dailyDate?: string }) => (
    <div
      data-testid="mock-note-view"
      data-path={path}
      data-daily-date={dailyDate ?? ""}
    >
      <textarea data-testid="mock-note-textarea" aria-label="Note content" />
    </div>
  ),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) =>
    query === "(min-width: 1280px)" ? mockIsDockedWide : false,
}));

vi.mock("@/lib/hooks/useIsMobile", () => ({
  useIsMobile: () => mockIsMobile,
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
    todayNonce: 0,
    next: vi.fn(),
    prev: vi.fn(),
    setView: mockSetView,
    setDate: mockSetDate,
    openCreateEvent: mockOpenCreateEvent,
  }),
}));

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatTime: () => "10:00 AM",
  }),
}));

vi.mock("@/lib/hooks/useSwipe", () => ({
  useSwipe: () => ({}),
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
    savedDailyNoteDates,
    onEventClick,
    onDateClick,
    onDateNumberClick,
    onDailyNoteClick,
  }: {
    events: CalendarEventUI[];
    savedDailyNoteDates?: ReadonlySet<string>;
    onEventClick: (event: CalendarEventUI) => void;
    onDateClick: (date: Date) => void;
    onDateNumberClick?: (date: Date) => void;
    onDailyNoteClick?: (date: Date) => void;
  }) => (
    <div data-testid="month-view">
      <button
        type="button"
        data-testid="empty-date-cell"
        onClick={() => onDateClick(new Date("2026-12-04T09:00:00Z"))}
      >
        Empty Date
      </button>
      <button
        type="button"
        data-testid="mock-date-number"
        onClick={() => onDateNumberClick?.(new Date("2026-12-03T12:00:00"))}
      >
        3
      </button>
      <button
        type="button"
        data-testid="mock-daily-note-trigger"
        data-daily-note-saved={String(
          Boolean(savedDailyNoteDates?.has("2026-12-03")),
        )}
        onClick={() => onDailyNoteClick?.(new Date("2026-12-03T12:00:00"))}
      >
        Daily Note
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
    mockIsMobile = false;
    mockSavedDailyNoteDates = new Set();
    mockEvents = [regularEvent, readOnlyEvent, taskEvent];
    mockFullTask = taskRecord;
    mockOpenCreateEvent.mockClear();
    mockSetView.mockClear();
    mockSetDate.mockClear();
  });

  it("opens an event in the docked inspector on xl+ using EventView panel layout", () => {
    render(<CalendarPage />);

    const inspector = screen.getByTestId("docked-calendar-inspector");
    expect(inspector.className).toContain("w-0");

    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));

    expect(mockOpenCreateEvent).not.toHaveBeenCalled();
    expect(inspector.className).toContain("w-95");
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
      "w-95",
    );
  });

  it("dismisses via close button, Escape, and outside pointerdown, while ignoring calendar items", () => {
    render(<CalendarPage />);
    const inspector = screen.getByTestId("docked-calendar-inspector");

    // Dismiss via header close button
    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    expect(inspector.className).toContain("w-95");
    fireEvent.click(screen.getByLabelText("Close event details"));
    expect(inspector.className).toContain("w-0");

    // Dismiss via Escape
    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    expect(inspector.className).toContain("w-95");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(inspector.className).toContain("w-0");

    // Pointerdown on a calendar item does NOT dismiss
    fireEvent.click(screen.getByTestId("calendar-item-evt-1"));
    fireEvent.pointerDown(screen.getByTestId("calendar-item-evt-readonly"), {
      button: 0,
    });
    expect(inspector.className).toContain("w-95");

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

  it("opens Daily Note in the docked inspector on xl+ and in the Drawer below 1280px", () => {
    mockSavedDailyNoteDates = new Set(["2026-12-03"]);
    const { unmount } = render(<CalendarPage />);

    expect(
      screen
        .getByTestId("mock-daily-note-trigger")
        .getAttribute("data-daily-note-saved"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("mock-daily-note-trigger"));
    expect(screen.getByTestId("docked-calendar-inspector").className).toContain(
      "w-95",
    );
    const noteView = screen.getByTestId("mock-note-view");
    expect(noteView.getAttribute("data-path")).toBe(
      "Journal/2026/2026-12-03.md",
    );
    expect(noteView.getAttribute("data-daily-date")).toBe("2026-12-03");

    fireEvent.click(screen.getByLabelText("Close daily note"));
    expect(screen.getByTestId("docked-calendar-inspector").className).toContain(
      "w-0",
    );
    unmount();

    mockIsDockedWide = false;
    render(<CalendarPage />);
    fireEvent.click(screen.getByTestId("mock-daily-note-trigger"));
    expect(screen.getByTestId("daily-note-drawer")).toBeTruthy();
    expect(screen.getByTestId("mock-note-view").getAttribute("data-path")).toBe(
      "Journal/2026/2026-12-03.md",
    );
  });

  it("does not dismiss the inspector on Escape inside a focused textarea or listbox", () => {
    render(<CalendarPage />);
    const inspector = screen.getByTestId("docked-calendar-inspector");

    fireEvent.click(screen.getByTestId("mock-daily-note-trigger"));
    expect(inspector.className).toContain("w-95");

    const textarea = screen.getByTestId("mock-note-textarea");
    textarea.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(inspector.className).toContain("w-95");

    const listbox = document.createElement("div");
    listbox.setAttribute("role", "listbox");
    inspector.appendChild(listbox);
    textarea.blur();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(inspector.className).toContain("w-95");

    listbox.remove();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(inspector.className).toContain("w-0");
  });

  it("keeps date-number navigation unchanged while exposing Daily Note ink-dot triggers in DayColumn, TimeGrid, MobileWeekGrid, and MonthView", async () => {
    const onDateNumberClick = vi.fn();
    const onDailyNoteClick = vi.fn();
    const dayDate = new Date(2026, 11, 3, 12, 0);
    const savedDates = new Set(["2026-12-03"]);

    // DayColumn
    const { rerender, unmount: unmountDay } = render(
      <DayColumn
        column={{ date: dayDate, events: [] }}
        hasDailyNote={true}
        onDateNumberClick={onDateNumberClick}
        onDailyNoteClick={onDailyNoteClick}
      />,
    );
    expect(screen.getByTestId("daily-note-saved-dot")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Thursday, December 3, 2026" }),
    );
    expect(onDateNumberClick).toHaveBeenCalledWith(dayDate);
    fireEvent.click(screen.getByTestId("daily-note-trigger-2026-12-03"));
    expect(onDailyNoteClick).toHaveBeenCalledWith(dayDate);

    rerender(
      <DayColumn
        column={{ date: dayDate, events: [] }}
        hasDailyNote={false}
        onDateNumberClick={onDateNumberClick}
        onDailyNoteClick={onDailyNoteClick}
      />,
    );
    expect(screen.queryByTestId("daily-note-saved-dot")).toBeNull();
    unmountDay();

    // TimeGrid
    onDateNumberClick.mockClear();
    onDailyNoteClick.mockClear();
    const { unmount: unmountTime } = render(
      <TimeGrid
        startDate={dayDate}
        daysToShow={1}
        events={[]}
        savedDailyNoteDates={savedDates}
        onDateNumberClick={onDateNumberClick}
        onDailyNoteClick={onDailyNoteClick}
      />,
    );
    expect(screen.getByTestId("daily-note-saved-dot")).toBeTruthy();
    fireEvent.click(screen.getByTestId("daily-note-trigger-2026-12-03"));
    expect(onDailyNoteClick).toHaveBeenCalledTimes(1);
    unmountTime();

    // MobileWeekGrid
    onDailyNoteClick.mockClear();
    const { unmount: unmountMobile } = render(
      <MobileWeekGrid
        events={[]}
        savedDailyNoteDates={savedDates}
        onDateNumberClick={onDateNumberClick}
        onDailyNoteClick={onDailyNoteClick}
      />,
    );
    expect(screen.getByTestId("daily-note-saved-dot")).toBeTruthy();
    fireEvent.click(screen.getByTestId("daily-note-trigger-2026-12-03"));
    expect(onDailyNoteClick).toHaveBeenCalledTimes(1);
    unmountMobile();

    // Real MonthView (bypass module mock)
    onDateNumberClick.mockClear();
    onDailyNoteClick.mockClear();
    const { MonthView: RealMonthView } = await vi.importActual<
      typeof import("@/components/calendar/MonthView")
    >("@/components/calendar/MonthView");
    render(
      <RealMonthView
        currentDate={dayDate}
        events={[]}
        savedDailyNoteDates={savedDates}
        onDateNumberClick={onDateNumberClick}
        onDailyNoteClick={onDailyNoteClick}
      />,
    );
    expect(
      screen
        .getByTestId("daily-note-trigger-2026-12-03")
        .getAttribute("data-daily-note-saved"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    expect(onDateNumberClick).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("daily-note-trigger-2026-12-03"));
    expect(onDailyNoteClick).toHaveBeenCalledTimes(1);
  });
});
