import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import HabitsPage from "../../app/habits/page";
import type { HabitWithEntries } from "@/lib/hooks/useHabits";
import { useUiStore } from "@/lib/store/uiStore";

let mockHabits: HabitWithEntries[] = [];
let isDockedWideMock = true;
let searchParamsString = "";

const openAddHabitMock = vi.fn();
const openEditHabitMock = vi.fn();
const openHabitInsightsMock = vi.fn();

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(searchParamsString),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) => {
    if (query === "(min-width: 1280px)") return isDockedWideMock;
    return true;
  },
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({
    data: mockHabits,
    isLoading: false,
    error: null,
  }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useReorderHabits: () => ({ mutate: vi.fn() }),
  useUpdateHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useArchiveHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteHabit: () => ({ mutate: vi.fn(), isPending: false }),
  useToggleHabitEntry: () => ({ mutate: vi.fn() }),
  useLogHabitValue: () => ({ mutate: vi.fn() }),
  useClearHabitEntry: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useHabitCellActions", () => ({
  useHabitCellActions: () => ({
    onToggle: vi.fn(),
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
});
