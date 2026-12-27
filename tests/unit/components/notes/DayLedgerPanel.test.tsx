import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DayLedgerPanel } from "@/components/notes/DayLedgerPanel";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { FocusLog } from "@/lib/types/focus";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type HabitWithEntries,
} from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";
import * as useTasksModule from "@/lib/hooks/useTasks";
import * as useHabitsModule from "@/lib/hooks/useHabits";
import * as useFocusLogsModule from "@/lib/hooks/useFocusLogs";
import * as useIsOnlineModule from "@/lib/hooks/useIsOnline";
import * as dataModule from "@/lib/data";

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: false }),
}));
vi.mock("@/lib/hooks/useTasks");
vi.mock("@/lib/hooks/useHabits");
vi.mock("@/lib/hooks/useFocusLogs");
vi.mock("@/lib/hooks/useIsOnline");
vi.mock("@/lib/data");

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    );
  };
}

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    user_id: "u1",
    project_id: null,
    parent_id: null,
    content: `Task ${id}`,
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
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeEvent(
  id: string,
  overrides: Partial<CalendarEvent> = {},
): CalendarEvent {
  return {
    id,
    user_id: "u1",
    title: `Event ${id}`,
    description: null,
    location: null,
    start_time: new Date(2026, 11, 27, 9, 0).toISOString(),
    end_time: new Date(2026, 11, 27, 10, 0).toISOString(),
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
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("DayLedgerPanel", () => {
  const listEventsMock = vi.fn<() => Promise<CalendarEvent[]>>();

  beforeEach(() => {
    vi.clearAllMocks();
    listEventsMock.mockResolvedValue([]);
    vi.mocked(dataModule.getDataAdapter).mockReturnValue({
      calendar: {
        listEvents: listEventsMock,
      },
    } as unknown as ReturnType<typeof dataModule.getDataAdapter>);
    vi.mocked(useIsOnlineModule.useIsOnline).mockReturnValue(true);
    vi.mocked(useTasksModule.useTasks).mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useTasksModule.useTasks>);
    vi.mocked(useHabitsModule.useHabits).mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabits>);
    vi.mocked(useFocusLogsModule.useFocusLogs).mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useFocusLogsModule.useFocusLogs>);
  });

  it("queries date-bounded events without excluding archived events and renders all ledger sections", async () => {
    const tasks: Task[] = [
      makeTask("done-1", {
        content: "Ship feature",
        is_completed: true,
        completed_at: new Date(2026, 11, 27, 11, 0).toISOString(),
      }),
      makeTask("step-1", {
        content: "Hidden step",
        parent_id: "done-1",
        is_completed: true,
        completed_at: new Date(2026, 11, 27, 10, 0).toISOString(),
      }),
      makeTask("postponed-1", {
        content: "Refactor parser",
        postpone_count: 2,
        original_do_date: "2026-12-27",
        do_date: "2026-12-28",
      }),
    ];
    const habits: HabitWithEntries[] = [
      {
        id: "h1",
        user_id: "u1",
        name: "Read",
        description: null,
        color: "#4B6CB7",
        icon: null,
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        archived_at: null,
        start_date: "2026-12-01",
        sort_order: 0,
        habit_type: "boolean",
        entries: [
          {
            id: "e1",
            habit_id: "h1",
            date: "2026-12-27",
            value: 1,
            notes: "Finished chapter 3",
            created_at: "2026-12-27T08:00:00.000Z",
          },
        ],
      },
      {
        id: "h2",
        user_id: "u1",
        name: "Stretch",
        description: null,
        color: "#6B8E23",
        icon: null,
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        archived_at: null,
        start_date: "2026-12-01",
        sort_order: 1,
        habit_type: "boolean",
        entries: [
          {
            id: "e2",
            habit_id: "h2",
            date: "2026-12-27",
            value: ENTRY_VALUE_REST,
            notes: null,
            unreadable: ["notes"],
            created_at: "2026-12-27T08:00:00.000Z",
          },
        ],
      },
      {
        id: "h3",
        user_id: "u1",
        name: "Meditate",
        description: null,
        color: "#8B5CF6",
        icon: null,
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        archived_at: null,
        start_date: "2026-12-01",
        sort_order: 2,
        habit_type: "boolean",
        entries: [
          {
            id: "e3",
            habit_id: "h3",
            date: "2026-12-27",
            value: ENTRY_VALUE_SKIPPED,
            created_at: "2026-12-27T08:00:00.000Z",
          },
        ],
      },
    ];
    const events: CalendarEvent[] = [
      makeEvent("ev-arch", {
        title: "Retrospective",
        is_archived: true,
      }),
      makeEvent("ev-habit", {
        title: "Virtual Habit",
        category: "habit",
        metadata: { isVirtualHabitBlock: true },
      }),
    ];
    const focusLogs: FocusLog[] = [
      {
        id: "f1",
        user_id: "u1",
        task_id: "done-1",
        start_time: new Date(2026, 11, 27, 14, 0).toISOString(),
        end_time: null,
        duration_seconds: 2700,
        created_at: new Date(2026, 11, 27, 14, 0).toISOString(),
      },
    ];

    listEventsMock.mockResolvedValue(events);
    vi.mocked(useTasksModule.useTasks).mockReturnValue({
      data: tasks,
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useTasksModule.useTasks>);
    vi.mocked(useHabitsModule.useHabits).mockReturnValue({
      data: habits,
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabits>);
    vi.mocked(useFocusLogsModule.useFocusLogs).mockReturnValue({
      data: focusLogs,
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useFocusLogsModule.useFocusLogs>);

    render(<DayLedgerPanel startDate="2026-12-27" />, {
      wrapper: makeWrapper(),
    });

    await waitFor(() => {
      expect(listEventsMock).toHaveBeenCalledTimes(1);
    });
    const listEventsCall = (
      listEventsMock.mock.calls[0] as unknown as [Record<string, unknown>]
    )[0];
    expect(listEventsCall).toHaveProperty("startIso");
    expect(listEventsCall).toHaveProperty("endIso");
    expect(listEventsCall).not.toHaveProperty("isArchived");

    expect(useTasksModule.useTasks).toHaveBeenCalledWith({
      showCompleted: true,
    });
    expect(useHabitsModule.useHabits).toHaveBeenCalledWith({
      includeArchived: true,
    });

    const toggle = screen.getByRole("button", { name: /day ledger/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    expect(screen.getByText("Ship feature")).toBeInTheDocument();
    expect(screen.queryByText("Hidden step")).not.toBeInTheDocument();
    expect(screen.getByText("Postponed tasks")).toBeInTheDocument();
    expect(screen.getByText("Refactor parser")).toBeInTheDocument();
    expect(screen.getByText("×2")).toBeInTheDocument();
    expect(screen.getByText("Finished chapter 3")).toBeInTheDocument();
    expect(screen.getByText("Rest")).toBeInTheDocument();
    expect(screen.getByText("Skipped")).toBeInTheDocument();
    expect(screen.getByText("Can't be read")).toBeInTheDocument();
    expect(await screen.findByText("Retrospective")).toBeInTheDocument();
    expect(screen.queryByText("Virtual Habit")).not.toBeInTheDocument();
    expect(screen.getAllByText("45m").length).toBeGreaterThanOrEqual(1);
  });

  it("shows cached data and a subtle offline notice when offline on a cache miss", async () => {
    vi.mocked(useIsOnlineModule.useIsOnline).mockReturnValue(false);
    vi.mocked(useTasksModule.useTasks).mockReturnValue({
      data: [
        makeTask("cached-1", {
          content: "Cached task",
          is_completed: true,
          completed_at: new Date(2026, 11, 27, 9, 0).toISOString(),
        }),
      ],
      isPending: false,
      isError: false,
    } as unknown as ReturnType<typeof useTasksModule.useTasks>);
    vi.mocked(useHabitsModule.useHabits).mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabits>);

    render(<DayLedgerPanel startDate="2026-12-27" defaultOpen />, {
      wrapper: makeWrapper(),
    });

    expect(screen.getByTestId("day-ledger-offline-notice")).toBeInTheDocument();
    expect(screen.getByText("Cached task")).toBeInTheDocument();
  });
});
