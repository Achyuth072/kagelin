import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { format } from "date-fns";
import HabitsPage from "../../app/habits/page";
import type { HabitWithEntries } from "@/lib/hooks/useHabits";
import { ENTRY_VALUE_REST } from "@/lib/types/habit";
import { useUiStore } from "@/lib/store/uiStore";

let mockHabits: HabitWithEntries[] = [];
let isDockedWideMock = true;
let isSmUpMock = true;
let isCoarsePointerMock = false;
let searchParamsString = "";

const openAddHabitMock = vi.fn();
const openEditHabitMock = vi.fn();
const openHabitInsightsMock = vi.fn();
const updateHabitMutateMock = vi.fn();
const onToggleMock = vi.fn();

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(searchParamsString),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) => {
    if (query === "(min-width: 1280px)") return isDockedWideMock;
    if (query === "(min-width: 640px)") return isSmUpMock;
    return true;
  },
}));

vi.mock("@/lib/hooks/useCoarsePointer", () => ({
  useCoarsePointer: () => isCoarsePointerMock,
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({
    data: mockHabits,
    isLoading: false,
    error: null,
  }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useCreateHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useReorderHabits: () => ({ mutate: vi.fn() }),
  useUpdateHabit: () => ({ mutate: updateHabitMutateMock, isPending: false }),
  useArchiveHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useToggleHabitEntry: () => ({ mutate: vi.fn() }),
  useLogHabitValue: () => ({ mutate: vi.fn() }),
  useClearHabitEntry: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useHabitCellActions", () => ({
  useHabitCellActions: () => ({
    onToggle: onToggleMock,
    onLogValue: vi.fn(),
    onClearValue: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useIsAnyModalOpen", () => ({
  useIsAnyModalOpen: () => false,
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/components/habits/HabitActionsProvider", () => ({
  useHabitActions: () => ({
    openAddHabit: openAddHabitMock,
    openEditHabit: openEditHabitMock,
    openHabitInsights: openHabitInsightsMock,
  }),
}));

vi.mock("@/components/habits/HabitInsightsPanel", () => ({
  HabitInsightsPanel: ({ habit }: { habit: { id: string; name: string } }) => (
    <div data-testid="habit-insights-panel">Insights: {habit.name}</div>
  ),
}));

vi.mock("@/components/habits/RestSeasonDialog", () => ({
  RestSeasonDialog: () => null,
}));

function makeHabit(id: string, name: string): HabitWithEntries {
  return {
    id,
    user_id: "user-1",
    name,
    description: "",
    color: "#4B6CB7",
    icon: "Flame",
    start_date: "2026-01-01",
    habit_type: "boolean",
    frequency_count: 1,
    frequency_period: "day",
    frequency_days: null,
    target_type: "at_least",
    target_value: null,
    unit: null,
    question: null,
    reminder_time: null,
    reminder_days: 127,
    archived_at: null,
    sort_order: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    entries: [],
  };
}

function renderHabitsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HabitsPage />
    </QueryClientProvider>,
  );
}

describe("HabitsPage Dual-Sheet Habit Inspector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isDockedWideMock = true;
    isSmUpMock = true;
    isCoarsePointerMock = false;
    searchParamsString = "";
    mockHabits = [
      makeHabit("habit-1", "Morning Run"),
      makeHabit("habit-2", "Read"),
    ];
    useUiStore.setState({
      habitViewMode: "compact",
      quietChrome: false,
      isDesktop: true,
    });
    window.history.replaceState({}, "", "/habits");
  });

  afterEach(() => {
    cleanup();
  });

  it("opens docked inspector on Insights by default, toggles to Edit (panel), highlights row, and reflects ?habit=<id>", async () => {
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    const pushSpy = vi.spyOn(window.history, "pushState");

    renderHabitsPage();

    const row = screen.getByRole("button", { name: "Edit habit Morning Run" });
    fireEvent.click(row);

    expect(screen.getByTestId("habit-insights-panel")).toHaveTextContent(
      "Insights: Morning Run",
    );
    expect(row.className).toContain("ring-1");
    expect(row.className).toContain("ring-inset");
    expect(row.className).toContain("ring-brand-text");
    expect(row.className).toContain("bg-accent");
    expect(row.className).toContain("z-10");
    expect(window.location.search).toBe("?habit=habit-1");
    expect(replaceSpy).toHaveBeenCalled();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(openEditHabitMock).not.toHaveBeenCalled();

    // Switch to Edit tab -> HabitView layout="panel" without autoFocus
    const editTab = screen.getByRole("tab", { name: "Edit" });
    fireEvent.mouseDown(editTab, { button: 0 });
    fireEvent.click(editTab);
    const titleInput = await screen.findByLabelText("Habit name");
    expect(titleInput).toHaveValue("Morning Run");
    expect(document.activeElement).not.toBe(titleInput);
    expect(titleInput.closest("[data-layout='panel']")).toBeInTheDocument();
  });

  it("dismisses docked inspector on Escape and strips ?habit param", () => {
    renderHabitsPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Edit habit Morning Run" }),
    );
    expect(screen.getByTestId("habit-insights-panel")).toBeInTheDocument();
    expect(window.location.search).toBe("?habit=habit-1");

    fireEvent.keyDown(window, { key: "Escape" });

    expect(
      screen.queryByTestId("habit-insights-panel"),
    ).not.toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("dismisses docked inspector on empty canvas pointerdown", () => {
    renderHabitsPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Edit habit Morning Run" }),
    );
    expect(screen.getByTestId("habit-insights-panel")).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole("heading", { name: "Habits" }), {
      button: 0,
    });

    expect(
      screen.queryByTestId("habit-insights-panel"),
    ).not.toBeInTheDocument();
  });

  it("dismisses docked inspector when inspected habit disappears (archived/deleted)", () => {
    const { rerender } = renderHabitsPage();

    fireEvent.click(
      screen.getByRole("button", { name: "Edit habit Morning Run" }),
    );
    expect(screen.getByTestId("habit-insights-panel")).toBeInTheDocument();

    mockHabits = [makeHabit("habit-2", "Read")];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <HabitsPage />
      </QueryClientProvider>,
    );

    expect(
      screen.queryByTestId("habit-insights-panel"),
    ).not.toBeInTheDocument();
  });

  it("slides in docked inspector on demand in quietChrome mode", () => {
    useUiStore.setState({ quietChrome: true });
    renderHabitsPage();

    expect(
      screen.queryByTestId("habits-context-rail-slot"),
    ).not.toBeInTheDocument();
    const inspectorSlot = screen.getByTestId("docked-habit-inspector");
    expect(inspectorSlot.className).toContain("w-0");

    fireEvent.click(
      screen.getByRole("button", { name: "Edit habit Morning Run" }),
    );
    expect(inspectorSlot.className).toContain("w-[380px]");
    expect(screen.getByTestId("habit-insights-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Close habit details"));
    expect(inspectorSlot.className).toContain("w-0");
  });

  it("opens docked inspector for incoming /habits?habit=<id> deep link in >=1280px Compact view", () => {
    searchParamsString = "habit=habit-2";
    window.history.replaceState({}, "", "/habits?habit=habit-2");

    renderHabitsPage();

    expect(screen.getByTestId("habit-insights-panel")).toHaveTextContent(
      "Insights: Read",
    );
    expect(openHabitInsightsMock).not.toHaveBeenCalled();
  });

  it("uses HabitSheet for deep links in Grid view and <1280px", () => {
    searchParamsString = "habit=habit-1";
    useUiStore.setState({ habitViewMode: "grid" });

    renderHabitsPage();

    expect(openHabitInsightsMock).toHaveBeenCalledWith(mockHabits[0]);
    expect(
      screen.queryByTestId("habit-insights-panel"),
    ).not.toBeInTheDocument();

    cleanup();
    vi.clearAllMocks();
    useUiStore.setState({ habitViewMode: "compact" });
    isDockedWideMock = false;

    renderHabitsPage();

    expect(openHabitInsightsMock).toHaveBeenCalledWith(mockHabits[0]);
  });

  it("keeps + New Habit opening HabitSheet in >=1280px Compact view", () => {
    renderHabitsPage();

    fireEvent.click(screen.getByRole("button", { name: /New Habit/i }));
    expect(openAddHabitMock).toHaveBeenCalledTimes(1);
  });

  it("renders idle HabitsContextRail with summary, pending list, rest season, streaks, /stats link, and omits row BarChart2 button in docked mode", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const doneHabit = makeHabit("habit-done", "Morning Run");
    doneHabit.entries = [
      {
        id: "e-done",
        habit_id: "habit-done",
        date: todayStr,
        value: 1,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    const restingHabit = makeHabit("habit-rest", "Evening Stretch");
    restingHabit.entries = [
      {
        id: "e-rest",
        habit_id: "habit-rest",
        date: todayStr,
        value: ENTRY_VALUE_REST,
        notes: "Travel week",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    const pendingHabit = makeHabit("habit-pending", "Read");
    mockHabits = [doneHabit, restingHabit, pendingHabit];

    renderHabitsPage();

    const railSlot = screen.getByTestId("habits-context-rail-slot");
    expect(railSlot).toBeInTheDocument();
    expect(railSlot).toHaveTextContent("Pending");
    expect(railSlot).toHaveTextContent("Done");
    expect(railSlot).toHaveTextContent("Avg Score");
    expect(screen.getByTestId("habits-rail-rest-season")).toHaveTextContent(
      "Rest season · Travel week",
    );
    expect(railSlot).toHaveTextContent("Active Streaks");
    expect(screen.getByRole("link", { name: /Stats/i })).toHaveAttribute(
      "href",
      "/stats",
    );
    // Trailing BarChart2 button is suppressed in docked split mode
    expect(
      screen.queryByRole("button", { name: /View insights/i }),
    ).not.toBeInTheDocument();
  });

  it("opens docked inspector from a Pending Habit in the rail and saves edits in the Edit tab", async () => {
    renderHabitsPage();

    const railSlot = screen.getByTestId("habits-context-rail-slot");
    const pendingButton = within(railSlot).getByRole("button", {
      name: "Morning Run",
    });
    fireEvent.click(pendingButton);

    expect(screen.getByTestId("habit-insights-panel")).toHaveTextContent(
      "Insights: Morning Run",
    );

    const editTab = screen.getByRole("tab", { name: "Edit" });
    fireEvent.mouseDown(editTab, { button: 0 });
    fireEvent.click(editTab);

    const titleInput = await screen.findByLabelText("Habit name");
    fireEvent.change(titleInput, { target: { value: "Evening Run" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await vi.waitFor(() => {
      expect(updateHabitMutateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "habit-1",
          name: "Evening Run",
        }),
      );
    });
  });

  it("unmounts the docked right slot when switching to Grid view", () => {
    renderHabitsPage();

    expect(screen.getByTestId("habits-compact-split")).toBeInTheDocument();
    expect(screen.getByTestId("habits-context-rail-slot")).toBeInTheDocument();

    const gridTab = screen.getByRole("tab", { name: "Grid" });
    fireEvent.mouseDown(gridTab, { button: 0 });
    fireEvent.click(gridTab);

    expect(
      screen.queryByTestId("habits-compact-split"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("habits-context-rail-slot"),
    ).not.toBeInTheDocument();
  });

  it("on mobile (<640px), tapping a Compact row opens HabitSheet on Insights and hides per-row BarChart2", () => {
    isDockedWideMock = false;
    isSmUpMock = false;
    useUiStore.setState({ isDesktop: false });

    renderHabitsPage();

    expect(
      screen.queryByRole("button", { name: /^View insights$/i }),
    ).not.toBeInTheDocument();

    const row = screen.getByRole("button", {
      name: "View insights for Morning Run",
    });
    fireEvent.click(row);

    expect(openHabitInsightsMock).toHaveBeenCalledWith(mockHabits[0]);
    expect(openEditHabitMock).not.toHaveBeenCalled();
  });

  it("on mobile (<640px), tapping a day cell toggles the entry without opening HabitSheet and uses vertical-primary coarse hit-slop", () => {
    isDockedWideMock = false;
    isSmUpMock = false;
    isCoarsePointerMock = true;
    useUiStore.setState({ isDesktop: false });

    renderHabitsPage();

    const row = screen.getByRole("button", {
      name: "View insights for Morning Run",
    });
    const todayCell = row.querySelector<HTMLButtonElement>(
      'button[data-today="true"]',
    );
    expect(todayCell).not.toBeNull();
    expect(todayCell!.className).toContain("before:-inset-y-1.5");
    expect(todayCell!.className).toContain("before:-inset-x-0.5");
    expect(todayCell!.className).not.toContain("before:-inset-1.5");

    fireEvent.click(todayCell!);

    expect(onToggleMock).toHaveBeenCalledWith(format(new Date(), "yyyy-MM-dd"));
    expect(openHabitInsightsMock).not.toHaveBeenCalled();
    expect(openEditHabitMock).not.toHaveBeenCalled();
  });

  it("on tablet (640px-1279px), Compact row tap still opens Edit and shows per-row View insights", () => {
    isDockedWideMock = false;
    isSmUpMock = true;
    useUiStore.setState({ isDesktop: false });

    renderHabitsPage();

    const insightsButtons = screen.getAllByRole("button", {
      name: /View insights/i,
    });
    expect(insightsButtons).toHaveLength(2);

    const row = screen.getByRole("button", { name: "Edit habit Morning Run" });
    fireEvent.click(row);

    expect(openEditHabitMock).toHaveBeenCalledWith(mockHabits[0]);
    expect(openHabitInsightsMock).not.toHaveBeenCalled();
  });
});
