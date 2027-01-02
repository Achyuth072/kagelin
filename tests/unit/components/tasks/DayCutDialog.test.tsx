import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { addDays, format } from "date-fns";
import { DayCutDialog } from "@/components/tasks/DayCutDialog";
import { buildDayCutUpdate } from "@/lib/utils/day-cut";
import { notify } from "@/lib/notify";
import { useUiStore } from "@/lib/store/uiStore";
import { VaultContext, type VaultContextValue } from "@/lib/vault/provider";
import type { NoteVaultAdapter, VaultFileMeta } from "@/lib/vault/types";
import type { Project, Task } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";

const {
  mockUpdateTaskMutate,
  mockDeleteTaskMutate,
  mockBatchUpdateMutate,
  mockCreateTaskMutate,
  mockMarkHabitCompleteMutate,
  mockHapticTrigger,
} = vi.hoisted(() => ({
  mockUpdateTaskMutate: vi.fn(),
  mockDeleteTaskMutate: vi.fn(),
  mockBatchUpdateMutate: vi.fn(),
  mockCreateTaskMutate: vi.fn(),
  mockMarkHabitCompleteMutate: vi.fn(),
  mockHapticTrigger: vi.fn(),
}));

let mockTasksData: Task[] = [];
let mockHabitsData: HabitWithEntries[] = [];
let mockFocusSeconds = 0;

const mockProjectsData: Project[] = [
  {
    id: "proj-1",
    name: "Engineering",
    color: "#00ff00",
    view_style: "list",
    is_inbox: false,
    is_archived: false,
    user_id: "user-1",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: mockTasksData }),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: mockProjectsData }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: mockHabitsData }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useMarkHabitComplete: () => ({ mutate: mockMarkHabitCompleteMutate }),
}));

vi.mock("@/lib/hooks/useTodayFocusSessions", () => ({
  useTodayFocusTotalSeconds: () => ({ data: mockFocusSeconds }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useUpdateTask: () => ({ mutate: mockUpdateTaskMutate }),
  useDeleteTask: () => ({ mutate: mockDeleteTaskMutate }),
  useBatchUpdateTasks: () => ({ mutate: mockBatchUpdateMutate }),
  useCreateTask: () => ({ mutate: mockCreateTaskMutate }),
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: mockHapticTrigger }),
}));

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: "task-1",
    content: "Sample lingering task",
    description: null,
    project_id: null,
    priority: 4,
    is_completed: false,
    completed_at: null,
    due_date: null,
    do_date: null,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    is_evening: false,
    day_order: 0,
    user_id: "user-1",
    parent_id: null,
    ...overrides,
  };
}

function makeHabit(
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  return {
    id: "habit-1",
    user_id: "user-1",
    name: "Evening Walk",
    description: null,
    color: "#3b82f6",
    icon: null,
    habit_type: "boolean",
    target_value: null,
    unit: null,
    frequency_count: 1,
    frequency_days: 1,
    start_date: null,
    reminder_time: null,
    reminder_days: undefined,
    sort_order: 0,
    archived_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    entries: [],
    ...overrides,
  };
}

describe("DayCutDialog (Close the Day 3-step ritual)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTasksData = [];
    mockHabitsData = [];
    mockFocusSeconds = 0;
    useUiStore.getState().clearDayClosed();
  });

  it("renders Step 1 with completed tasks, focus minutes, pending habits check-off, and inline Log a Win", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    mockFocusSeconds = 2700; // 45m
    mockTasksData = [
      makeTask({
        id: "done-1",
        content: "Shipped PR",
        is_completed: true,
        completed_at: new Date().toISOString(),
        do_date: todayStr,
      }),
    ];
    mockHabitsData = [makeHabit({ id: "h-1", name: "Read 10 pages" })];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText("CLOSE THE DAY · STEP 1 OF 3")).toBeInTheDocument();
    expect(screen.getByText("1 completed")).toBeInTheDocument();
    expect(screen.getByText("45m focus")).toBeInTheDocument();
    expect(screen.getByText("Shipped PR")).toBeInTheDocument();
    expect(screen.getByText("Read 10 pages")).toBeInTheDocument();

    // Check off pending habit
    fireEvent.click(
      screen.getByRole("button", { name: /Check off Read 10 pages/i }),
    );
    expect(mockMarkHabitCompleteMutate).toHaveBeenCalledWith({
      habitId: "h-1",
      date: todayStr,
      value: 1,
    });

    // Log a win inline
    const winInput = screen.getByLabelText("Log a win");
    fireEvent.change(winInput, { target: { value: "Fixed flaky test" } });
    fireEvent.submit(winInput.closest("form")!);

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "Fixed flaky test",
        is_completed: true,
        do_date: todayStr,
      }),
    );

    expect(document.body.textContent).not.toMatch(/day cut|streak/i);
  });

  it("steps through lingering and today tasks in Step 2 using T, M, S, X and preserves due_date on Someday", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");
    mockTasksData = [
      makeTask({
        id: "t1",
        content: "First lingering task",
        do_date: "2026-01-01",
      }),
      makeTask({
        id: "t2",
        content: "Second lingering task",
        do_date: "2026-01-02",
      }),
      makeTask({
        id: "t3",
        content: "Task with hard deadline",
        do_date: todayStr,
        due_date: tomorrowStr,
      }),
      makeTask({
        id: "t4",
        content: "Today remaining task",
        do_date: todayStr,
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    // Advance Step 1 -> Step 2 with Enter
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("CLOSE THE DAY · STEP 2 OF 3")).toBeInTheDocument();
    expect(screen.getByText("First lingering task")).toBeInTheDocument();

    // T -> Today
    fireEvent.keyDown(window, { key: "t" });
    expect(mockUpdateTaskMutate).toHaveBeenLastCalledWith({
      id: "t1",
      ...buildDayCutUpdate("today"),
    });

    // M -> Tomorrow
    expect(screen.getByText("Second lingering task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "m" });
    expect(mockUpdateTaskMutate).toHaveBeenLastCalledWith({
      id: "t2",
      ...buildDayCutUpdate("tomorrow"),
    });

    // S -> Someday (clears do_date only and notes hard due_date remains)
    expect(screen.getByText("Task with hard deadline")).toBeInTheDocument();
    expect(
      screen.getByText(/clears Do Date only.*Due Date/i),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "s" });
    expect(mockUpdateTaskMutate).toHaveBeenLastCalledWith({
      id: "t3",
      do_date: null,
    });

    // X -> Drop
    expect(screen.getByText("Today remaining task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "x" });
    expect(mockDeleteTaskMutate).toHaveBeenLastCalledWith("t4");

    // Summary in Step 2 before advancing to Step 3
    expect(
      screen.getByText("1 today · 1 tomorrow · 1 someday · 1 dropped"),
    ).toBeInTheDocument();

    // Enter advances to Step 3
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("CLOSE THE DAY · STEP 3 OF 3")).toBeInTheDocument();
  });

  it("shows inline 3x tally and Break into a Step action in Step 2 without stacking a modal", () => {
    mockTasksData = [
      makeTask({
        id: "t-strike",
        content: "Stuck proposal",
        do_date: "2026-01-01",
        project_id: "proj-1",
        postpone_count: 3,
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    expect(screen.getByTestId("triage-postpone-tally")).toHaveTextContent("3×");
    fireEvent.click(screen.getByRole("button", { name: "Break into a Step" }));

    const stepInput = screen.getByLabelText("First step");
    fireEvent.change(stepInput, { target: { value: "Draft outline" } });
    fireEvent.submit(stepInput.closest("form")!);

    expect(mockCreateTaskMutate).toHaveBeenCalledWith({
      content: "Draft outline",
      project_id: "proj-1",
      parent_id: "t-strike",
      priority: 4,
    });
  });

  it("handles 'Move remaining to Today' batch action in Step 2", () => {
    mockTasksData = [
      makeTask({ id: "t1", content: "Batch task 1", do_date: "2026-01-01" }),
      makeTask({ id: "t2", content: "Batch task 2", do_date: "2026-01-02" }),
      makeTask({ id: "t3", content: "Batch task 3", do_date: "2026-01-03" }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    const batchButton = screen.getByRole("button", {
      name: "Move remaining (3) to Today",
    });
    fireEvent.click(batchButton);

    expect(mockBatchUpdateMutate).toHaveBeenCalledWith({
      ids: ["t1", "t2", "t3"],
      updates: buildDayCutUpdate("today"),
    });
    expect(notify.success).toHaveBeenCalledWith(
      "Moved 3 remaining tasks to today",
    );
    expect(screen.getByText("3 today")).toBeInTheDocument();
  });

  it("promotes 1-3 tomorrow anchors in Step 3 and finishes on 'Day closed.'", () => {
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");
    mockTasksData = [
      makeTask({
        id: "tmw-1",
        content: "Morning deep work",
        do_date: tomorrowStr,
        day_order: 5,
      }),
      makeTask({
        id: "tmw-2",
        content: "Review architecture",
        do_date: tomorrowStr,
        day_order: 6,
      }),
    ];
    const onOpenChange = vi.fn();

    render(<DayCutDialog open={true} onOpenChange={onOpenChange} />);

    // Step 1 -> Step 2 (empty) -> Step 3
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("CLOSE THE DAY · STEP 2 OF 3")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("CLOSE THE DAY · STEP 3 OF 3")).toBeInTheDocument();

    expect(screen.getByText("Morning deep work")).toBeInTheDocument();
    expect(screen.getByText("Review architecture")).toBeInTheDocument();

    // Enter confirms anchors and moves to Day closed
    fireEvent.keyDown(window, { key: "Enter" });
    expect(mockUpdateTaskMutate).toHaveBeenCalledWith({
      id: "tmw-1",
      do_date: tomorrowStr,
      day_order: 0,
    });
    expect(mockUpdateTaskMutate).toHaveBeenCalledWith({
      id: "tmw-2",
      do_date: tomorrowStr,
      day_order: 1,
    });
    expect(screen.getByTestId("day-closed-full-canvas")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "You're done for today." }),
    ).toBeInTheDocument();

    // Enter and Escape both close the dialog
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    onOpenChange.mockClear();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("stops propagation of T, M, S, X in Step 2 so underlying document hotkey listeners do not fire", () => {
    mockTasksData = [
      makeTask({ id: "t1", content: "Task 1", do_date: "2026-01-01" }),
      makeTask({ id: "t2", content: "Task 2", do_date: "2026-01-02" }),
      makeTask({ id: "t3", content: "Task 3", do_date: "2026-01-03" }),
      makeTask({ id: "t4", content: "Task 4", do_date: "2026-01-04" }),
    ];

    const docKeyDown = vi.fn();
    document.addEventListener("keydown", docKeyDown);

    try {
      const { rerender } = render(
        <DayCutDialog open={true} onOpenChange={vi.fn()} />,
      );

      // Move to Step 2
      fireEvent.keyDown(window, { key: "Enter" });

      for (const key of ["t", "m", "s", "x"]) {
        fireEvent.keyDown(document, { key });
      }

      expect(docKeyDown).not.toHaveBeenCalled();
      expect(mockUpdateTaskMutate).toHaveBeenCalledTimes(3);
      expect(mockDeleteTaskMutate).toHaveBeenCalledTimes(1);

      rerender(<DayCutDialog open={false} onOpenChange={vi.fn()} />);

      fireEvent.keyDown(document, { key: "t" });
      expect(docKeyDown).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("keydown", docKeyDown);
    }
  });

  it("does not double-count a logged win once it appears optimistically in completedToday", () => {
    const now = new Date();
    const todayStr = format(now, "yyyy-MM-dd");
    mockTasksData = [
      makeTask({
        id: "done-1",
        content: "Existing win",
        is_completed: true,
        completed_at: now.toISOString(),
        do_date: todayStr,
      }),
    ];

    const { rerender } = render(
      <DayCutDialog open={true} onOpenChange={vi.fn()} />,
    );
    expect(screen.getByText("1 completed")).toBeInTheDocument();

    const winInput = screen.getByLabelText("Log a win");
    fireEvent.change(winInput, { target: { value: "Logged win" } });
    fireEvent.submit(winInput.closest("form")!);

    // Before cache updates, optimistic fallback counts 2
    expect(screen.getByText("2 completed")).toBeInTheDocument();

    // Once tasks cache includes the optimistic/created win, count stays 2 (not 3)
    mockTasksData = [
      ...mockTasksData,
      makeTask({
        id: "done-2",
        content: "Logged win",
        is_completed: true,
        completed_at: new Date().toISOString(),
        do_date: todayStr,
      }),
    ];
    rerender(<DayCutDialog open={true} onOpenChange={vi.fn()} />);
    expect(screen.getByText("2 completed")).toBeInTheDocument();
  });

  it("orders Step 3 anchors strictly above unselected tomorrow tasks with day_order <= 0", () => {
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");
    mockTasksData = [
      makeTask({
        id: "tmw-a",
        content: "Unselected default order",
        do_date: tomorrowStr,
        day_order: 0,
      }),
      makeTask({
        id: "tmw-b",
        content: "Promoted anchor",
        do_date: tomorrowStr,
        day_order: 2,
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("CLOSE THE DAY · STEP 3 OF 3")).toBeInTheDocument();

    // Deselect tmw-a so only tmw-b remains anchored
    fireEvent.click(screen.getByText("Unselected default order"));
    fireEvent.keyDown(window, { key: "Enter" });

    expect(mockUpdateTaskMutate).toHaveBeenCalledWith({
      id: "tmw-b",
      do_date: tomorrowStr,
      day_order: -1,
    });
  });

  it("keeps daily reflection collapsed by default and saves directly to today's Daily Note when expanded", async () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const expectedPath = `Journal/${todayStr.slice(0, 4)}/${todayStr}.md`;
    const writeFile = vi.fn(
      async (path: string, content: string): Promise<VaultFileMeta> => ({
        path,
        kind: "note",
        version: "v1",
        sizeBytes: content.length,
        updatedAt: new Date().toISOString(),
      }),
    );
    const adapter: NoteVaultAdapter = {
      capabilities: {
        kind: "opfs",
        userOwnedDisk: false,
        cloudSynced: false,
        requiresPermissionReverify: false,
      },
      listFiles: vi.fn(async () => []),
      readFile: vi.fn(async () => null),
      writeFile,
      deleteFile: vi.fn(async () => undefined),
      moveFile: vi.fn(
        async (_from: string, to: string): Promise<VaultFileMeta> => ({
          path: to,
          kind: "note",
          version: "v-moved",
          sizeBytes: 0,
          updatedAt: new Date().toISOString(),
        }),
      ),
    };
    const markDailyNoteDate = vi.fn();
    const vaultValue: VaultContextValue = {
      adapter,
      status: "ready",
      ownerScope: "guest",
      savedDailyNoteDates: new Set(),
      markDailyNoteDate,
      replaceSavedDailyNoteDates: vi.fn(),
      registerPurgeListener: vi.fn(() => () => undefined),
    };

    render(
      <VaultContext.Provider value={vaultValue}>
        <DayCutDialog open={true} onOpenChange={vi.fn()} />
      </VaultContext.Provider>,
    );

    const toggle = screen.getByRole("button", {
      name: /Add a daily reflection/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("textbox", { name: /note editor/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    const editor = await screen.findByRole("textbox", { name: /note editor/i });
    fireEvent.change(editor, {
      target: { value: "Calm progress today." },
    });
    // Pressing Enter inside the reflection textarea must not advance Step 1 -> Step 2
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(screen.getByText("CLOSE THE DAY · STEP 1 OF 3")).toBeInTheDocument();

    await waitFor(() => {
      expect(writeFile).toHaveBeenCalledWith(
        expectedPath,
        "Calm progress today.",
        { expectedVersion: undefined },
      );
    });
    expect(markDailyNoteDate).toHaveBeenCalledWith(todayStr, true);
  });

  it("persists dayClosedDate + anchorIds, fires success haptic, and renders named anchors + habits receipt on close", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");
    mockFocusSeconds = 1800; // 30m
    mockTasksData = [
      makeTask({
        id: "done-1",
        content: "Shipped patch",
        is_completed: true,
        completed_at: new Date().toISOString(),
        do_date: todayStr,
      }),
      makeTask({
        id: "tmw-1",
        content: "Morning deep work",
        do_date: tomorrowStr,
        day_order: 1,
      }),
      makeTask({
        id: "tmw-2",
        content: "Review architecture",
        do_date: tomorrowStr,
        day_order: 2,
      }),
    ];
    mockHabitsData = [
      makeHabit({
        id: "h-1",
        name: "Stretch",
        entries: [
          {
            id: "e-1",
            habit_id: "h-1",
            date: todayStr,
            value: 1,
            created_at: new Date().toISOString(),
          },
        ],
      }),
      makeHabit({ id: "h-2", name: "Read" }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    // Step 1 -> Step 2 -> Step 3 -> Closed
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Enter" });

    expect(useUiStore.getState().dayClosedDate).toBe(todayStr);
    expect(useUiStore.getState().dayClosedAnchorIds).toEqual([
      "tmw-1",
      "tmw-2",
    ]);
    expect(mockHapticTrigger).toHaveBeenCalledWith("success");

    const fullCanvas = screen.getByTestId("day-closed-full-canvas");
    expect(fullCanvas).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "You're done for today." }),
    ).toBeInTheDocument();
    expect(fullCanvas).toHaveTextContent(/1\s+completed/);
    expect(fullCanvas).toHaveTextContent(/30m\s+focus/);
    expect(fullCanvas).toHaveTextContent(/1\/2\s+habits/);
    expect(screen.getByText("Morning deep work")).toBeInTheDocument();
    expect(screen.getByText("Review architecture")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Everything unfinished has a home. Tomorrow is already set.",
      ),
    ).toBeInTheDocument();
  });

  it("opens directly to the folio receipt when already closed today and supports deliberate re-entry", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");
    useUiStore.getState().markDayClosed(todayStr, ["tmw-1"]);
    mockTasksData = [
      makeTask({
        id: "new-lingering",
        content: "Late-added task",
        do_date: "2026-01-01",
      }),
      makeTask({
        id: "tmw-1",
        content: "Morning deep work",
        do_date: tomorrowStr,
      }),
    ];

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    // Lands directly on folio receipt (not full canvas, not Step 1)
    expect(screen.getByTestId("day-closed-folio")).toBeInTheDocument();
    expect(screen.getByText("Morning deep work")).toBeInTheDocument();

    // Expand Edit or re-run -> Triage N new -> Step 2
    fireEvent.click(screen.getByRole("button", { name: /Edit or re-run/i }));
    fireEvent.click(screen.getByRole("button", { name: "Triage 1 new" }));
    expect(screen.getByText("CLOSE THE DAY · STEP 2 OF 3")).toBeInTheDocument();
    expect(screen.getByText("Late-added task")).toBeInTheDocument();
  });

  it("supports Edit tomorrow's anchors and Re-run ritual from the folio receipt", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");
    useUiStore.getState().markDayClosed(todayStr, ["tmw-1"]);
    mockTasksData = [
      makeTask({
        id: "tmw-1",
        content: "Morning deep work",
        do_date: tomorrowStr,
      }),
    ];

    const { rerender } = render(
      <DayCutDialog open={true} onOpenChange={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Edit or re-run/i }));
    fireEvent.click(
      screen.getByRole("button", { name: "Edit tomorrow's anchors" }),
    );
    expect(screen.getByText("CLOSE THE DAY · STEP 3 OF 3")).toBeInTheDocument();

    // Close and reopen to test Re-run ritual
    rerender(<DayCutDialog open={false} onOpenChange={vi.fn()} />);
    rerender(<DayCutDialog open={true} onOpenChange={vi.fn()} />);
    expect(screen.getByTestId("day-closed-folio")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit or re-run/i }));
    fireEvent.click(screen.getByRole("button", { name: "Re-run ritual" }));
    expect(screen.getByText("CLOSE THE DAY · STEP 1 OF 3")).toBeInTheDocument();
  });

  it("starts fresh on Step 1 when dayClosedDate is from a previous day", () => {
    useUiStore.getState().markDayClosed("2025-01-01", ["old-anchor"]);

    render(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText("CLOSE THE DAY · STEP 1 OF 3")).toBeInTheDocument();
  });

  it("preserves locked anchors through Triage N new, preserves intentional 0-anchor edits, and drops rescheduled anchors", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");

    // 1. Intentional 0-anchor close stays 0 when clicking "Edit tomorrow's anchors"
    useUiStore.getState().markDayClosed(todayStr, []);
    mockTasksData = [
      makeTask({
        id: "tmw-1",
        content: "Morning deep work",
        do_date: tomorrowStr,
      }),
    ];
    const { rerender } = render(
      <DayCutDialog open={true} onOpenChange={vi.fn()} />,
    );
    expect(
      screen.getByText("No anchors picked for tomorrow."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Everything's wrapped for today."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Edit or re-run/i }));
    fireEvent.click(
      screen.getByRole("button", { name: "Edit tomorrow's anchors" }),
    );
    expect(screen.getByText("0/3 selected")).toBeInTheDocument();

    // 2. Rescheduled-away anchor drops cleanly from receipt; Triage N new preserves remaining locked anchor
    useUiStore.getState().markDayClosed(todayStr, ["tmw-1", "moved-away"]);
    mockTasksData = [
      makeTask({
        id: "late-1",
        content: "Late lingering task",
        do_date: "2026-01-01",
      }),
      makeTask({
        id: "moved-away",
        content: "Moved back to today",
        do_date: todayStr,
      }),
      makeTask({
        id: "tmw-1",
        content: "Morning deep work",
        do_date: tomorrowStr,
      }),
      makeTask({
        id: "tmw-2",
        content: "Unselected tomorrow task",
        do_date: tomorrowStr,
      }),
    ];
    rerender(<DayCutDialog open={false} onOpenChange={vi.fn()} />);
    rerender(<DayCutDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText("Morning deep work")).toBeInTheDocument();
    expect(screen.queryByText("Moved back to today")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit or re-run/i }));
    fireEvent.click(screen.getByRole("button", { name: "Triage 2 new" }));
    // Both the overdue lingering task and the newly scheduled today task are queued
    expect(screen.getByText("Late lingering task")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "s" });
    expect(screen.getByText("Moved back to today")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "s" });
    // Continue to Step 3: tmw-1 stays selected (1/3), not overwritten to 2/3
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText("1/3 selected")).toBeInTheDocument();
  });
});
