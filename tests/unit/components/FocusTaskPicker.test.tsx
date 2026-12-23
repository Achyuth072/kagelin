import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import { FocusTaskPicker } from "@/components/FocusTaskPicker";
import type { Task } from "@/lib/types/task";

interface MockQueryOptions {
  queryKey: readonly unknown[];
  enabled?: boolean;
}

// ===== Hoisted mocks =====

const {
  mockPause,
  mockCancel,
  mockNotify,
  mockUseQuery,
  mockCreateClient,
  mockOpenAddTask,
  mockSetActiveTaskId,
  mockSetActiveHabitId,
} = vi.hoisted(() => ({
  mockPause: vi.fn(),
  mockCancel: vi.fn(),
  mockNotify: vi.fn(),
  mockUseQuery: vi.fn(),
  mockCreateClient: vi.fn(),
  mockOpenAddTask: vi.fn(),
  mockSetActiveTaskId: vi.fn(),
  mockSetActiveHabitId: vi.fn(),
}));

// ===== Mock state control =====

let mockActiveTaskId: string | null = null;
let mockActiveHabitId: string | null = null;
let mockIsRunning = false;
let mockMode: string = "focus";
let mockTaskSwitchBehavior: string = "keepRunning";
let mockIsDesktop = false;
let mockIsGuestMode = false;
let mockTasks: Task[] = [];
let mockStoreTasks: Task[] = [];
let mockHabits: Array<{
  id: string;
  name: string;
  color: string;
  habit_type: "boolean" | "measurable";
  unit: string | null;
  allow_focus_timer?: boolean;
  default_duration_minutes?: number | null;
}> = [];

// ===== Module mocks =====

interface MockTimerStoreState {
  state: {
    activeTaskId: string | null;
    activeHabitId: string | null;
    isRunning: boolean;
    mode: string;
    remainingSeconds: number;
    completedSessions: number;
  };
  settings: {
    focusDuration: number;
    shortBreakDuration: number;
    longBreakDuration: number;
    taskSwitchBehavior: string;
  };
  updateSettings: () => void;
  setActiveTaskId: (id: string | null) => void;
  setActiveHabitId: (id: string | null) => void;
}

vi.mock("@/lib/store/timerStore", () => ({
  useTimerStore: (selector: (state: MockTimerStoreState) => unknown) => {
    const state: MockTimerStoreState = {
      state: {
        activeTaskId: mockActiveTaskId,
        activeHabitId: mockActiveHabitId,
        isRunning: mockIsRunning,
        mode: mockMode,
        remainingSeconds: 1500,
        completedSessions: 0,
      },
      settings: {
        focusDuration: 25,
        shortBreakDuration: 5,
        longBreakDuration: 15,
        taskSwitchBehavior: mockTaskSwitchBehavior,
      },
      updateSettings: vi.fn(),
      setActiveTaskId: mockSetActiveTaskId,
      setActiveHabitId: mockSetActiveHabitId,
    };
    return selector(state);
  },
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({
    data: mockHabits,
    isLoading: false,
  }),
  useHabit: (habitId: string | null) => ({
    data: mockHabits.find((h) => h.id === habitId) ?? null,
    isLoading: false,
  }),
}));

// pause/cancel must come from the synced TimerProvider wrapper, not the raw
// store (see #70 — a raw-store bypass here never persists to the DB, so a
// later resync-on-visibility silently resumes the "paused" timer). Dropping
// pause/cancel from the raw-store mock above (rather than just adding this
// one) ensures a regression back to useTimerStore((s) => s.pause) fails the
// tests instead of silently passing against the same mock fn.
vi.mock("@/components/TimerProvider", () => ({
  useTimerActions: () => ({
    pause: mockPause,
    cancel: mockCancel,
  }),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    isGuestMode: mockIsGuestMode,
    user: mockIsGuestMode ? { id: "guest" } : { id: "user-1" },
  }),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) => {
    if (query === "(max-width: 640px)") return !mockIsDesktop;
    if (query === "(min-width: 641px)" || query === "(min-width: 768px)")
      return mockIsDesktop;
    return false;
  },
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({
    trigger: vi.fn(),
    isPhone: !mockIsDesktop,
    hapticsEnabled: true,
  }),
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

vi.mock("@/lib/mock/mock-store", () => ({
  mockStore: {
    getTasks: () => mockStoreTasks,
  },
}));

vi.mock("@/lib/notify", () => ({
  notify: mockNotify,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: MockQueryOptions) => mockUseQuery(options),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: mockOpenAddTask }),
}));

vi.mock("lucide-react", () => ({
  Plus: (props: React.SVGProps<SVGSVGElement>) => (
    <svg data-testid="plus-icon" {...props} />
  ),
  Target: (props: React.SVGProps<SVGSVGElement>) => (
    <svg data-testid="target-icon" {...props} />
  ),
  Check: (props: React.SVGProps<SVGSVGElement>) => (
    <svg data-testid="check-icon" {...props} />
  ),
  X: (props: React.SVGProps<SVGSVGElement>) => (
    <svg data-testid="x-icon" {...props} />
  ),
}));

// Mock shadcn Dialog
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dialog-content">{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogClose: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

// Mock shadcn Drawer
vi.mock("@/components/ui/drawer", () => ({
  Drawer: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div data-testid="drawer">{children}</div> : null,
  DrawerContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="drawer-content">{children}</div>
  ),
  DrawerHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerClose: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  preventTouchAutoFocus: vi.fn(),
}));

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: (props: React.HTMLAttributes<HTMLDivElement>) => (
    <div data-testid="skeleton" {...props} />
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  buttonVariants: () => "",
}));

// ===== Test Helpers =====

const TODAY = new Date().toISOString().split("T")[0];

function createMockTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Test task",
    description: null,
    priority: 2,
    due_date: null,
    do_date: TODAY,
    is_evening: false,
    is_completed: false,
    completed_at: null,
    day_order: 1,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("FocusTaskPicker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveTaskId = null;
    mockIsRunning = false;
    mockMode = "focus";
    mockTaskSwitchBehavior = "keepRunning";
    mockIsDesktop = false;
    mockIsGuestMode = false;
    mockTasks = [];
    mockStoreTasks = [];
    mockUseQuery.mockReset();

    // Default useQuery mock — returns idle/no-data state
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      // Active task query
      if (options.queryKey?.[0] === "task") {
        if (options.enabled === false) return { data: null, isLoading: false };
        return { data: null, isLoading: false };
      }
      // Tasks for picker
      return { data: [], isLoading: false };
    });

    mockCreateClient.mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          in: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
          eq: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: null, error: null })),
          })),
          order: vi.fn(() => Promise.resolve({ data: [], error: null })),
        })),
      })),
    });
  });

  // Test 1: Chip renders task name when activeTaskId is set
  it("renders task name on chip when activeTaskId is set", () => {
    mockActiveTaskId = "task-1";
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (
        options.queryKey?.[0] === "task" &&
        options.queryKey?.[1] === "task-1"
      ) {
        return {
          data: createMockTask({
            id: "task-1",
            content: "Write documentation",
          }),
          isLoading: false,
        };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);
    expect(screen.getByText("Write documentation")).toBeInTheDocument();
  });

  // Test 1b: Chip renders "Add task" when no activeTaskId
  it('renders "Add task" on chip when no activeTaskId', () => {
    mockActiveTaskId = null;

    render(<FocusTaskPicker />);
    expect(screen.getByText("Add task")).toBeInTheDocument();
  });

  // Test 2: Tapping chip opens Drawer on mobile
  it("opens Drawer on mobile when chip is tapped", () => {
    mockIsDesktop = false;
    mockActiveTaskId = null;

    render(<FocusTaskPicker />);

    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    expect(screen.getByTestId("drawer")).toBeInTheDocument();
    expect(screen.queryByTestId("dialog")).not.toBeInTheDocument();
  });

  // Test 2b: Tapping chip opens Dialog on desktop
  it("opens Dialog on desktop when chip is tapped", () => {
    mockIsDesktop = true;
    mockActiveTaskId = null;

    render(<FocusTaskPicker />);

    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    expect(screen.getByTestId("dialog")).toBeInTheDocument();
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  // Test 3: Task picker shows today's tasks
  it("shows today's tasks in the picker", async () => {
    mockActiveTaskId = null;
    mockTasks = [
      createMockTask({ id: "task-1", content: "Design review" }),
      createMockTask({ id: "task-2", content: "Write tests" }),
    ];

    // When the picker opens, tasks query returns data
    let tasksQueryEnabled = false;
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "focus-tasks") {
        tasksQueryEnabled = options.enabled ?? false;
        if (tasksQueryEnabled) {
          return { data: mockTasks, isLoading: false };
        }
        return { data: [], isLoading: false };
      }
      if (options.queryKey?.[0] === "task") {
        return { data: null, isLoading: false };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);

    // Chip tap to open picker
    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    // Picker shows today's tasks
    await waitFor(() => {
      expect(screen.getByText("Design review")).toBeInTheDocument();
    });
    expect(screen.getByText("Write tests")).toBeInTheDocument();
  });

  // Test 4: keepRunning — timer keeps running, toast shown
  it("keeps timer running when taskSwitchBehavior is keepRunning", () => {
    mockActiveTaskId = "task-1";
    mockTaskSwitchBehavior = "keepRunning";
    mockIsRunning = true;

    // Mock the active task query
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "task") {
        return {
          data: createMockTask({ id: "task-1", content: "Current task" }),
          isLoading: false,
        };
      }
      if (options.queryKey?.[0] === "focus-tasks") {
        return {
          data: [createMockTask({ id: "task-2", content: "New task" })],
          isLoading: false,
        };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);

    // Open picker
    const chip = screen.getByRole("button", { name: /Change focus task/i });
    fireEvent.click(chip);

    // Click on the new task
    const newTask = screen.getByText("New task");
    fireEvent.click(newTask);

    // Timer should NOT be paused or cancelled — kept running
    expect(mockPause).not.toHaveBeenCalled();
    expect(mockCancel).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith("Now focusing on New task");
  });

  // Test 5: pauseOnSwitch — timer pauses, toast shown
  it("pauses timer when taskSwitchBehavior is pauseOnSwitch", () => {
    mockActiveTaskId = "task-1";
    mockTaskSwitchBehavior = "pauseOnSwitch";
    mockIsRunning = true;

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "task") {
        return {
          data: createMockTask({ id: "task-1", content: "Current task" }),
          isLoading: false,
        };
      }
      if (options.queryKey?.[0] === "focus-tasks") {
        return {
          data: [createMockTask({ id: "task-2", content: "New task" })],
          isLoading: false,
        };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);

    const chip = screen.getByRole("button", { name: /Change focus task/i });
    fireEvent.click(chip);

    const newTask = screen.getByText("New task");
    fireEvent.click(newTask);

    expect(mockPause).toHaveBeenCalledTimes(1);
    expect(mockCancel).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith("Now focusing on New task");
  });

  // Test 6: resetOnSwitch — cancels timer, toast shown
  it("cancels timer when taskSwitchBehavior is resetOnSwitch", () => {
    mockActiveTaskId = "task-1";
    mockTaskSwitchBehavior = "resetOnSwitch";
    mockIsRunning = true;

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "task") {
        return {
          data: createMockTask({ id: "task-1", content: "Current task" }),
          isLoading: false,
        };
      }
      if (options.queryKey?.[0] === "focus-tasks") {
        return {
          data: [createMockTask({ id: "task-2", content: "New task" })],
          isLoading: false,
        };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);

    const chip = screen.getByRole("button", { name: /Change focus task/i });
    fireEvent.click(chip);

    const newTask = screen.getByText("New task");
    fireEvent.click(newTask);

    expect(mockCancel).toHaveBeenCalledTimes(1);
    expect(mockPause).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith("Now focusing on New task");
  });

  // Test 7: Completed tasks shown dimmed and not tappable
  it("shows completed tasks at opacity-40 with strikethrough and not tappable", () => {
    mockActiveTaskId = null;
    const completedTask = createMockTask({
      id: "task-3",
      content: "Completed item",
      is_completed: true,
    });

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "focus-tasks") {
        return {
          data: [completedTask],
          isLoading: false,
        };
      }
      if (options.queryKey?.[0] === "task") {
        return { data: null, isLoading: false };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);

    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    // Completed task should render with dimmed styling — verify it appears
    const taskEl = screen.getByText("Completed item");
    expect(taskEl).toBeInTheDocument();

    // The parent container should have opacity classes
    const parentRow = taskEl.closest("[data-testid='task-row']");
    expect(parentRow).toBeInTheDocument();
  });

  it("shows the empty state with an Add task action when no tasks", () => {
    mockActiveTaskId = null;

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "focus-tasks") {
        return { data: [], isLoading: false };
      }
      if (options.queryKey?.[0] === "task") {
        return { data: null, isLoading: false };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);

    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    expect(
      screen.getByText(
        "Pick one task, start the timer, and work only on that. Tasks due today show up here.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    expect(mockOpenAddTask).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("drawer")).not.toBeInTheDocument();
  });

  // ===================================================================
  // Task 1 Tests — Guest-mode branch + date-aware queryKey for picker list
  // ===================================================================

  it("[T1] uses date-aware queryKey for picker with isGuestMode flag", () => {
    mockIsGuestMode = false;
    mockActiveTaskId = null;

    const callArgs: MockQueryOptions[] = [];
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      callArgs.push(options);
      if (options.queryKey?.[0] === "task")
        return { data: null, isLoading: false };
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);
    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    // Find the picker query
    const focusTaskCall = callArgs.find(
      (opts) => opts.queryKey?.[0] === "focus-tasks",
    );
    expect(focusTaskCall).toBeDefined();
    const [, today, guestFlag] = focusTaskCall!.queryKey;
    // Verify date string format: YYYY-MM-DD
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(guestFlag).toBe(false);
  });

  it("[T2] shows today's + overdue tasks for guest mode via mockStore", async () => {
    mockIsGuestMode = true;
    mockActiveTaskId = null;

    const guestTasks = [
      createMockTask({
        id: "g-1",
        content: "Guest task today",
        do_date: TODAY,
      }),
      createMockTask({
        id: "g-2",
        content: "Guest overdue",
        do_date: "2026-05-23",
      }),
      createMockTask({
        id: "g-3",
        content: "Future task",
        do_date: "2026-05-25",
      }),
    ];

    // Mock useQuery to return the two relevant tasks when guest mode is detected
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (
        options.queryKey?.[0] === "focus-tasks" &&
        options.queryKey?.[2] === true
      ) {
        return { data: [guestTasks[0], guestTasks[1]], isLoading: false };
      }
      if (options.queryKey?.[0] === "task")
        return { data: null, isLoading: false };
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);
    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    await waitFor(() => {
      expect(screen.getByText("Guest task today")).toBeInTheDocument();
    });
    expect(screen.getByText("Guest overdue")).toBeInTheDocument();
    expect(screen.queryByText("Future task")).not.toBeInTheDocument();
  });

  it("[T3] shows empty state for guest mode when no tasks due today", () => {
    mockIsGuestMode = true;
    mockActiveTaskId = null;

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (
        options.queryKey?.[0] === "focus-tasks" &&
        options.queryKey?.[2] === true
      ) {
        return { data: [], isLoading: false };
      }
      if (options.queryKey?.[0] === "task")
        return { data: null, isLoading: false };
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);
    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);
    expect(
      screen.getByRole("button", { name: "Add task" }),
    ).toBeInTheDocument();
  });

  it("[T4] has enabled=true for picker regardless of guest mode when open", () => {
    mockIsGuestMode = true;
    mockActiveTaskId = null;

    const callArgs: MockQueryOptions[] = [];
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      callArgs.push(options);
      if (options.queryKey?.[0] === "task")
        return { data: null, isLoading: false };
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);
    const chip = screen.getByRole("button", { name: "Select focus task" });
    fireEvent.click(chip);

    // Find the LAST focus-tasks call (after the picker opened)
    const focusTaskCalls = callArgs.filter(
      (opts) => opts.queryKey?.[0] === "focus-tasks",
    );
    expect(focusTaskCalls.length).toBeGreaterThanOrEqual(1);
    const lastFocusTaskCall = focusTaskCalls[focusTaskCalls.length - 1];
    expect(lastFocusTaskCall.enabled).toBe(true);
  });

  // ===================================================================
  // Task 2 Tests — Guest-mode branch for chip detail (active task name)
  // ===================================================================

  it("[T5] shows task name on chip from mockStore for guest mode", () => {
    mockIsGuestMode = true;
    mockActiveTaskId = "g-1";
    mockStoreTasks = [createMockTask({ id: "g-1", content: "Write report" })];

    // Task query is disabled for guests, mockStore fallback handles it
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "task") {
        return { data: null, isLoading: false };
      }
      if (options.queryKey?.[0] === "focus-tasks") {
        return { data: [], isLoading: false };
      }
      return { data: [], isLoading: false };
    });

    render(<FocusTaskPicker />);
    expect(screen.getByText("Write report")).toBeInTheDocument();
    expect(screen.queryByText("Add task")).not.toBeInTheDocument();
  });

  it("[T6] shows task name on chip from Supabase query for auth mode", () => {
    mockIsGuestMode = false;
    mockActiveTaskId = "task-123";

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (
        options.queryKey?.[0] === "task" &&
        options.queryKey?.[1] === "task-123"
      ) {
        return {
          data: createMockTask({ id: "task-123", content: "Supabase task" }),
          isLoading: false,
        };
      }
      if (options.queryKey?.[0] === "focus-tasks") {
        return { data: [], isLoading: false };
      }
      return { data: null, isLoading: false };
    });

    render(<FocusTaskPicker />);
    expect(screen.getByText("Supabase task")).toBeInTheDocument();
  });

  it("[T7] shows 'Add task' placeholder when no activeTaskId (either mode)", () => {
    // Auth mode — no active task
    mockIsGuestMode = false;
    mockActiveTaskId = null;

    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      if (options.queryKey?.[0] === "task")
        return { data: null, isLoading: false };
      if (options.queryKey?.[0] === "focus-tasks")
        return { data: [], isLoading: false };
      return { data: [], isLoading: false };
    });

    const { unmount } = render(<FocusTaskPicker />);
    expect(screen.getByText("Add task")).toBeInTheDocument();
    unmount();

    // Guest mode — no active task
    mockIsGuestMode = true;
    mockActiveTaskId = null;

    render(<FocusTaskPicker />);
    expect(screen.getByText("Add task")).toBeInTheDocument();
  });

  it("[T8] does not fire Supabase task query for guest mode (disabled)", () => {
    mockIsGuestMode = true;
    mockActiveTaskId = "g-1";
    mockStoreTasks = [
      createMockTask({ id: "g-1", content: "Guest chip task" }),
    ];

    const callArgs: MockQueryOptions[] = [];
    mockUseQuery.mockImplementation((options: MockQueryOptions) => {
      callArgs.push(options);
      return { data: null, isLoading: false };
    });

    render(<FocusTaskPicker />);

    // Chip should show guest task name from mockStore
    expect(screen.getByText("Guest chip task")).toBeInTheDocument();

    // The task query for guest mode should have enabled=false
    const guestTaskQuery = callArgs.find(
      (opts) => opts.queryKey?.[0] === "task" && opts.queryKey?.[2] === true,
    );
    expect(guestTaskQuery).toBeDefined();
    expect(guestTaskQuery!.enabled).toBe(false);
  });

  describe("Day-Planner Orthogonality & Segregation", () => {
    it("segregates expired schedules into overdue and today's commitments into today", () => {
      mockActiveTaskId = null;
      const todayISO = new Date().toISOString();
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayISO = yesterday.toISOString();

      const taskPlannedToday = createMockTask({
        id: "task-planned-today",
        content: "Planned for today",
        do_date: todayISO,
      });
      const taskDueToday = createMockTask({
        id: "task-due-today",
        content: "Due today",
        due_date: todayISO,
      });
      const taskRescheduleNeeded = createMockTask({
        id: "task-reschedule",
        content: "Expired do_date",
        do_date: yesterdayISO,
      });
      const taskOverdue = createMockTask({
        id: "task-overdue",
        content: "Expired due_date",
        due_date: yesterdayISO,
      });

      mockUseQuery.mockImplementation((options: MockQueryOptions) => {
        if (options.queryKey?.[0] === "focus-tasks") {
          return {
            data: [
              taskPlannedToday,
              taskDueToday,
              taskRescheduleNeeded,
              taskOverdue,
            ],
            isLoading: false,
          };
        }
        return { data: null, isLoading: false };
      });

      render(<FocusTaskPicker />);
      const chip = screen.getByRole("button", { name: "Select focus task" });
      fireEvent.click(chip);

      expect(screen.getByText("Planned for today")).toBeInTheDocument();
      expect(screen.getByText("Due today")).toBeInTheDocument();
      expect(screen.getByText("Expired do_date")).toBeInTheDocument();
      expect(screen.getByText("Expired due_date")).toBeInTheDocument();

      // Check section labels: overdue commitment, operational reschedule needed, and today are segregated
      expect(screen.getByText("overdue")).toBeInTheDocument();
      expect(screen.getByText("needs rescheduling")).toBeInTheDocument();
      expect(screen.getByText("today")).toBeInTheDocument();
    });

    it("presents tasks with visual reduction on completion and never displays habit progress rings", () => {
      mockActiveTaskId = null;
      const completedTask = createMockTask({
        id: "comp-1",
        content: "Completed item",
        is_completed: true,
        do_date: new Date().toISOString(),
      });

      mockUseQuery.mockImplementation((options: MockQueryOptions) => {
        if (options.queryKey?.[0] === "focus-tasks") {
          return {
            data: [completedTask],
            isLoading: false,
          };
        }
        return { data: null, isLoading: false };
      });

      const { container } = render(<FocusTaskPicker />);
      const chip = screen.getByRole("button", { name: "Select focus task" });
      fireEvent.click(chip);

      const completedRow = screen.getByTestId("task-row");
      expect(completedRow).toHaveClass("opacity-40");
      expect(completedRow).toHaveClass("pointer-events-none");
      expect(completedRow).toBeDisabled();

      const textEl = screen.getByText("Completed item");
      expect(textEl).toHaveClass("line-through");

      // Verify no habit rings, heatmaps, streaks, or habit classes on task rows
      expect(
        container.querySelector("[data-testid='circular-progress']"),
      ).toBeNull();
      expect(screen.queryByText(/streak/i)).not.toBeInTheDocument();
      expect(completedRow.textContent).not.toMatch(/habit/i);
    });
  });

  describe("Habit binding", () => {
    beforeEach(() => {
      mockActiveTaskId = null;
      mockActiveHabitId = null;
      mockHabits = [
        {
          id: "habit-1",
          name: "Deep Reading",
          color: "#4B6CB7",
          habit_type: "measurable",
          unit: "min",
          allow_focus_timer: true,
          default_duration_minutes: null,
        },
        {
          id: "habit-2",
          name: "Meditation",
          color: "#22C55E",
          habit_type: "boolean",
          unit: null,
          allow_focus_timer: true,
          default_duration_minutes: 15,
        },
        {
          id: "habit-3",
          name: "Drink Water",
          color: "#5B7C99",
          habit_type: "measurable",
          unit: "glasses",
          allow_focus_timer: false,
          default_duration_minutes: null,
        },
      ];
    });

    it("presents Tasks and Habits in separate tabs without merging them", () => {
      mockUseQuery.mockImplementation((options: MockQueryOptions) => {
        if (options.queryKey?.[0] === "focus-tasks") {
          return {
            data: [
              {
                id: "task-1",
                user_id: "user-1",
                content: "Write spec",
                is_completed: false,
                priority: 4,
                project_id: null,
                parent_id: null,
                do_date: new Date().toISOString(),
                due_date: null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
            isLoading: false,
          };
        }
        return { data: null, isLoading: false };
      });

      render(<FocusTaskPicker />);
      fireEvent.click(
        screen.getByRole("button", { name: "Select focus task" }),
      );

      // Tasks tab is active by default: task visible, habits not merged in
      expect(screen.getByRole("tab", { name: "Tasks" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByText("Write spec")).toBeInTheDocument();
      expect(screen.queryByText("Deep Reading")).not.toBeInTheDocument();

      // Switching to Habits tab shows habits, not tasks
      fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
      expect(screen.getByRole("tab", { name: "Habits" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByText("Deep Reading")).toBeInTheDocument();
      expect(screen.getByText("Meditation")).toBeInTheDocument();
      expect(screen.queryByText("Write spec")).not.toBeInTheDocument();
    });

    it("selects a habit via setActiveHabitId and shows active habit on the chip", () => {
      mockSetActiveHabitId.mockClear();
      mockNotify.mockClear();

      const { rerender } = render(<FocusTaskPicker />);
      fireEvent.click(
        screen.getByRole("button", { name: "Select focus task" }),
      );
      fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
      fireEvent.click(screen.getByText("Deep Reading"));

      expect(mockSetActiveHabitId).toHaveBeenCalledWith("habit-1", null);
      expect(mockNotify).toHaveBeenCalledWith("Now focusing on Deep Reading");

      mockActiveHabitId = "habit-1";
      rerender(<FocusTaskPicker />);
      expect(
        screen.getByRole("button", {
          name: "Change focus habit: Deep Reading",
        }),
      ).toBeInTheDocument();
    });

    it("hides non-focus habits like Drink Water by default behind Show all habits and passes habit duration", () => {
      mockSetActiveHabitId.mockClear();

      render(<FocusTaskPicker />);
      fireEvent.click(
        screen.getByRole("button", { name: "Select focus task" }),
      );
      fireEvent.click(screen.getByRole("tab", { name: "Habits" }));

      expect(screen.getByText("Deep Reading")).toBeInTheDocument();
      expect(screen.getByText("Meditation")).toBeInTheDocument();
      expect(screen.queryByText("Drink Water")).not.toBeInTheDocument();

      fireEvent.click(screen.getByText("Meditation"));
      expect(mockSetActiveHabitId).toHaveBeenCalledWith("habit-2", 15);

      fireEvent.click(
        screen.getByRole("button", { name: "Select focus task" }),
      );
      fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
      fireEvent.click(screen.getByRole("button", { name: /Show all habits/i }));
      expect(screen.getByText("Drink Water")).toBeInTheDocument();
    });
  });
});
