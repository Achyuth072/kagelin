import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DailyBriefStrip } from "@/components/home/DailyBriefStrip";
import { HomeClient } from "@/components/home/HomeClient";
import { useUiStore } from "@/lib/store/uiStore";
import { VaultContext, type VaultContextValue } from "@/lib/vault/provider";
import type { Task } from "@/lib/types/task";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import { ENTRY_VALUE_DONE, type HabitWithEntries } from "@/lib/types/habit";
import { format, subDays } from "date-fns";

const mockPush = vi.fn();

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    loading: false,
    isGuestMode: true,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

let mockTasks: Task[] = [];
let mockHabits: HabitWithEntries[] = [];
let mockEvents: CalendarEvent[] = [];
let mockFocusCount = 0;
const mockMarkHabitComplete = vi.fn();

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: mockTasks }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: mockHabits }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useMarkHabitComplete: () => ({ mutate: mockMarkHabitComplete }),
}));

vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useDedicatedCalendarEventsQuery: () => ({ data: mockEvents }),
}));

vi.mock("@/lib/hooks/useTodayFocusSessions", () => ({
  useTodayFocusSessions: () => ({ data: mockFocusCount }),
}));

vi.mock("@/components/tasks/TaskList", () => ({
  default: () => <div data-testid="consolidated-task-list" />,
}));

vi.mock("@/components/tasks/TasksPageHeader", () => ({
  TasksPageHeader: () => <div data-testid="tasks-page-header" />,
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: vi.fn() }),
}));

vi.mock("@/components/home/PwaInstallHint", () => ({
  PwaInstallHint: () => null,
}));

vi.mock("@/components/home/StartHereCard", () => ({
  StartHereCard: () => null,
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

describe("DailyBriefStrip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTasks = [];
    mockHabits = [];
    mockEvents = [];
    mockFocusCount = 0;
    useUiStore.setState({
      showDailyBrief: true,
      timeFormat: "24h",
      activeDailyNoteDate: null,
      dayCutOpen: false,
      dayClosedDate: null,
      dayClosedAnchorIds: [],
    });
  });

  it("renders 3 pills with empty-state copy and zero habit or streak text", () => {
    const { container } = renderWithQuery(<DailyBriefStrip />);

    expect(screen.getByTestId("daily-brief-strip")).toBeInTheDocument();
    expect(screen.getByText("All clear today")).toBeInTheDocument();
    expect(screen.getByText("No more events")).toBeInTheDocument();
    expect(screen.getByText("Start focus")).toBeInTheDocument();

    expect(container.textContent).not.toMatch(/habit|streak/i);
  });

  it("renders today task counts, overdue count, next event, and focus count", () => {
    const now = new Date();
    const laterToday = new Date(now.getTime() + 60 * 60 * 1000);
    // Ensure laterToday is still the same day even near midnight
    if (laterToday.getDate() !== now.getDate()) {
      laterToday.setTime(now.getTime());
    }
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    mockTasks = [
      {
        id: "t1",
        user_id: "u1",
        content: "Today task",
        description: null,
        is_completed: false,
        completed_at: null,
        priority: 4,
        project_id: null,
        day_order: 0,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        due_date: now.toISOString(),
        do_date: null,
        is_evening: false,
        parent_id: null,
        recurrence: null,
        recurring_series_id: null,
        google_event_id: null,
        google_etag: null,
      },
      {
        id: "t2",
        user_id: "u1",
        content: "Overdue task",
        description: null,
        is_completed: false,
        completed_at: null,
        priority: 4,
        project_id: null,
        day_order: 1,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        due_date: yesterday.toISOString(),
        do_date: null,
        is_completed_at: undefined,
        is_evening: false,
        parent_id: null,
        recurrence: null,
        recurring_series_id: null,
        google_event_id: null,
        google_etag: null,
      } as Task,
    ];

    mockEvents = [
      {
        id: "e1",
        user_id: "u1",
        title: "Design Review",
        description: null,
        start_time: laterToday.toISOString(),
        end_time: new Date(laterToday.getTime() + 30 * 60 * 1000).toISOString(),
        all_day: false,
        color: "#4B6CB7",
        category: "work",
        is_archived: false,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      } as CalendarEvent,
    ];

    mockFocusCount = 2;

    renderWithQuery(<DailyBriefStrip />);

    expect(screen.getByText(/1 today/)).toBeInTheDocument();
    expect(screen.getByText(/1 overdue/)).toBeInTheDocument();
    expect(screen.getByText("Design Review")).toBeInTheDocument();
    expect(screen.getByText("2 focus sessions today")).toBeInTheDocument();
  });

  it("hides when the dismiss button is clicked and updates useUiStore", () => {
    renderWithQuery(<HomeClient />);
    expect(screen.getByTestId("daily-brief-strip")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide Daily Brief" }));

    expect(useUiStore.getState().showDailyBrief).toBe(false);
    expect(screen.queryByTestId("daily-brief-strip")).not.toBeInTheDocument();
  });

  it("does not render in HomeClient when showDailyBrief is false", () => {
    useUiStore.setState({ showDailyBrief: false });
    renderWithQuery(<HomeClient />);

    expect(screen.queryByTestId("daily-brief-strip")).not.toBeInTheDocument();
  });

  it("renders {done}/{total} habits pill excluding satisfied multi-day habits and opens quick check-in popover", () => {
    const now = new Date();
    const todayKey = format(now, "yyyy-MM-dd");
    const yesterdayKey = format(subDays(now, 1), "yyyy-MM-dd");

    mockHabits = [
      {
        id: "h-done",
        user_id: "u1",
        name: "Morning stretch",
        description: null,
        color: "#4B6CB7",
        icon: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        archived_at: null,
        start_date: "2026-01-01",
        sort_order: 0,
        habit_type: "boolean",
        frequency_count: 1,
        frequency_days: 1,
        frequency_period: "day",
        entries: [
          {
            id: "e-1",
            habit_id: "h-done",
            date: todayKey,
            value: ENTRY_VALUE_DONE,
            created_at: now.toISOString(),
          },
        ],
      },
      {
        id: "h-pending",
        user_id: "u1",
        name: "Read 10 pages",
        description: null,
        color: "#2E8B57",
        icon: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        archived_at: null,
        start_date: "2026-01-01",
        sort_order: 1,
        habit_type: "boolean",
        frequency_count: 1,
        frequency_days: 1,
        frequency_period: "day",
        entries: [],
      },
      {
        id: "h-50-satisfied",
        user_id: "u1",
        name: "Descale machine",
        description: null,
        color: "#888888",
        icon: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        archived_at: null,
        start_date: "2026-01-01",
        sort_order: 2,
        habit_type: "boolean",
        frequency_count: 1,
        frequency_days: 50,
        frequency_period: null,
        entries: [
          {
            id: "e-yest",
            habit_id: "h-50-satisfied",
            date: yesterdayKey,
            value: ENTRY_VALUE_DONE,
            created_at: now.toISOString(),
          },
        ],
      },
    ];

    renderWithQuery(<DailyBriefStrip />);

    const habitsPill = screen.getByRole("button", {
      name: "Habits today: 1 of 2",
    });
    expect(habitsPill).toHaveTextContent("1/2 habits");

    fireEvent.click(habitsPill);

    expect(screen.getByText("Morning stretch")).toBeInTheDocument();
    expect(screen.getByText("Read 10 pages")).toBeInTheDocument();
    expect(screen.queryByText("Descale machine")).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "Mark Morning stretch incomplete" }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(
      screen.getByRole("button", { name: "Complete Read 10 pages" }),
    );
    expect(mockMarkHabitComplete).toHaveBeenCalledWith({
      habitId: "h-pending",
      date: todayKey,
      value: ENTRY_VALUE_DONE,
    });
  });

  it("shows calm Today Limit indicator only when active top-level Today tasks exceed todayLimit", () => {
    const todayKey = format(new Date(), "yyyy-MM-dd");
    const makeActive = (id: string, overrides: Partial<Task> = {}): Task => ({
      id,
      user_id: "u1",
      content: `Task ${id}`,
      description: null,
      priority: 4,
      project_id: null,
      parent_id: null,
      do_date: todayKey,
      due_date: null,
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
    });

    // 5 active top-level + 2 steps + 1 completed win = 5 active (within default limit 5)
    mockTasks = [
      makeActive("t1"),
      makeActive("t2"),
      makeActive("t3"),
      makeActive("t4"),
      makeActive("t5"),
      makeActive("s1", { parent_id: "t1" }),
      makeActive("s2", { parent_id: "t2" }),
      makeActive("w1", {
        is_completed: true,
        completed_at: new Date().toISOString(),
      }),
    ];

    useUiStore.setState({ todayLimit: 5 });
    const { rerender } = renderWithQuery(<DailyBriefStrip />);
    expect(
      screen.queryByTestId("today-limit-indicator"),
    ).not.toBeInTheDocument();

    // 6th active top-level task triggers 6 / 5 active
    mockTasks = [...mockTasks, makeActive("t6")];
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("today-limit-indicator")).toHaveTextContent(
      "6 / 5 active",
    );

    // todayLimit = 0 disables indicator
    useUiStore.setState({ todayLimit: 0 });
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    expect(
      screen.queryByTestId("today-limit-indicator"),
    ).not.toBeInTheDocument();
  });

  it("keeps horizontal padding on an outer wrapper outside the scroll container", () => {
    renderWithQuery(<DailyBriefStrip />);
    const strip = screen.getByTestId("daily-brief-strip");
    expect(strip).toHaveClass("px-4", "md:px-6");
    expect(strip).not.toHaveClass("overflow-x-auto");

    const scroller = strip.firstElementChild;
    expect(scroller).not.toBeNull();
    expect(scroller).toHaveClass("overflow-x-auto", "touch-pan-x");
    expect(scroller).not.toHaveClass("px-4", "md:px-6");
  });

  it("shows meeting capacity when enabled with timed meetings and hides when disabled or empty", () => {
    const today = new Date();
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      9,
      0,
      0,
    );
    const end = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      10,
      30,
      0,
    );

    mockEvents = [];
    useUiStore.setState({ dailyCapacityHours: 8 });
    const { rerender } = renderWithQuery(<DailyBriefStrip />);
    expect(
      screen.queryByTestId("daily-capacity-indicator"),
    ).not.toBeInTheDocument();

    mockEvents = [
      {
        id: "m1",
        user_id: "u1",
        title: "Standup",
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
      },
    ];
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    const indicator = screen.getByTestId("daily-capacity-indicator");
    expect(indicator).toHaveTextContent("1h 30m meetings · 6h 30m open");
    expect(indicator).toHaveClass("text-muted-foreground");

    // Overbooked uses subtle terracotta text
    useUiStore.setState({ dailyCapacityHours: 1 });
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    const overbooked = screen.getByTestId("daily-capacity-indicator");
    expect(overbooked).toHaveTextContent("1h 30m meetings · 0m open");
    expect(overbooked).toHaveClass("text-destructive-surface-foreground");

    // Disabled hides indicator completely
    useUiStore.setState({ dailyCapacityHours: 0 });
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    expect(
      screen.queryByTestId("daily-capacity-indicator"),
    ).not.toBeInTheDocument();
  });

  it("toggles activeDailyNoteDate to today's local YYYY-MM-DD and shows a saved dot when today is in savedDailyNoteDates", () => {
    const todayKey = format(new Date(), "yyyy-MM-dd");
    const makeVaultValue = (dates: ReadonlySet<string>): VaultContextValue => ({
      adapter: null,
      status: "ready",
      ownerScope: "guest",
      savedDailyNoteDates: dates,
      markDailyNoteDate: vi.fn(),
      replaceSavedDailyNoteDates: vi.fn(),
      registerPurgeListener: vi.fn(() => () => undefined),
    });

    const { rerender } = renderWithQuery(
      <VaultContext.Provider value={makeVaultValue(new Set())}>
        <DailyBriefStrip />
      </VaultContext.Provider>,
    );

    const trigger = screen.getByRole("button", { name: "Daily Note" });
    expect(trigger).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.queryByTestId("daily-note-saved-dot"),
    ).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(useUiStore.getState().activeDailyNoteDate).toBe(todayKey);

    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <VaultContext.Provider value={makeVaultValue(new Set([todayKey]))}>
          <DailyBriefStrip />
        </VaultContext.Provider>
      </QueryClientProvider>,
    );

    const activeTrigger = screen.getByRole("button", { name: "Daily Note" });
    expect(activeTrigger).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("daily-note-saved-dot")).toBeInTheDocument();

    fireEvent.click(activeTrigger);
    expect(useUiStore.getState().activeDailyNoteDate).toBeNull();
  });

  it("switches Close the Day pill to settled Day closed state when closed today, appends new lingering count, and resets on a new day", () => {
    const todayKey = format(new Date(), "yyyy-MM-dd");
    useUiStore.getState().markDayClosed(todayKey, ["tmw-1"]);

    const { rerender } = renderWithQuery(<DailyBriefStrip />);

    const settledPill = screen.getByRole("button", { name: "Day closed" });
    expect(settledPill).toBeInTheDocument();
    expect(settledPill).toHaveClass("bg-secondary", "border-border-strong");
    expect(settledPill).not.toHaveClass("bg-brand/5");

    fireEvent.click(settledPill);
    expect(useUiStore.getState().dayCutOpen).toBe(true);

    // Adding a lingering task after closing shows "Day closed · 1 new"
    mockTasks = [
      {
        id: "late-1",
        user_id: "u1",
        content: "Late task",
        description: null,
        is_completed: false,
        completed_at: null,
        priority: 4,
        project_id: null,
        day_order: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        due_date: null,
        do_date: "2026-01-01",
        is_evening: false,
        parent_id: null,
        recurrence: null,
        recurring_series_id: null,
        google_event_id: null,
        google_etag: null,
      },
    ];
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("button", { name: "Day closed · 1 new" }),
    ).toBeInTheDocument();

    // Previous day's stamp auto-resets back to "Close the Day · 1"
    useUiStore.getState().markDayClosed("2025-01-01", []);
    rerender(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <DailyBriefStrip />
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole("button", { name: "Close the Day · 1" }),
    ).toBeInTheDocument();
  });
});
