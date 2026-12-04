import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { format } from "date-fns";
import {
  ENTRY_VALUE_DONE,
  ENTRY_VALUE_REST,
  type HabitWithEntries,
} from "@/lib/types/habit";
import { useUiStore } from "@/lib/store/uiStore";
import { entry, makeHabit } from "./support/habitFixtures";

const mockUseMediaQuery = vi.fn<(query: string) => boolean>();
const mockUseHabits = vi.fn();

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) => mockUseMediaQuery(query),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => mockUseHabits(),
}));

vi.mock("@/components/habits/HabitActionsProvider", () => ({
  useHabitActions: () => ({
    openAddHabit: vi.fn(),
    openEditHabit: vi.fn(),
    openHabitInsights: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/components/habits/HabitCompactList", () => ({
  HabitCompactList: ({ habits }: { habits: HabitWithEntries[] }) => (
    <div data-testid="mock-habit-compact-list">
      {habits.map((h) => (
        <div key={h.id}>{h.name}</div>
      ))}
    </div>
  ),
}));

vi.mock("@/components/habits/HabitCard", () => ({
  HabitCard: ({ habit }: { habit: HabitWithEntries }) => (
    <div data-testid="mock-habit-card">{habit.name}</div>
  ),
}));

vi.mock("@/components/habits/HabitDeepLink", () => ({
  HabitDeepLink: () => null,
}));

vi.mock("@/components/habits/RestSeasonDialog", () => ({
  RestSeasonDialog: () => null,
}));

vi.mock("@/components/habits/HabitsPageHeader", () => ({
  HabitsPageHeader: () => <div data-testid="mock-habits-header" />,
}));

import HabitsPage from "../../app/habits/page";

function makeSampleHabits(): HabitWithEntries[] {
  const todayKey = format(new Date(), "yyyy-MM-dd");
  return [
    {
      ...makeHabit({ id: "h1", name: "Read", sort_order: 0 }),
      entries: [],
    },
    {
      ...makeHabit({ id: "h2", name: "Run", sort_order: 1 }),
      entries: [entry(todayKey, ENTRY_VALUE_DONE)],
    },
    {
      ...makeHabit({ id: "h3", name: "Stretch", sort_order: 2 }),
      entries: [{ ...entry(todayKey, ENTRY_VALUE_REST), notes: "Recovery" }],
    },
  ];
}

describe("HabitsPage docked context rail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState({
      habitViewMode: "compact",
      quietChrome: false,
    });
    mockUseMediaQuery.mockReturnValue(true);
    mockUseHabits.mockReturnValue({
      data: makeSampleHabits(),
      isLoading: false,
      error: null,
    });
  });

  it("mounts HabitsContextRail in Compact view at >=1280px when quietChrome is off", () => {
    render(<HabitsPage />);

    expect(screen.getByTestId("habits-compact-split")).toBeInTheDocument();
    expect(screen.getByTestId("habits-context-rail")).toBeInTheDocument();
    expect(screen.getByTestId("habits-rail-pending-count")).toHaveTextContent(
      "1",
    );
    expect(screen.getByTestId("habits-rail-done-count")).toHaveTextContent("1");
    expect(screen.getByTestId("habits-rail-rest-season")).toHaveTextContent(
      "Rest season · Recovery",
    );
    expect(screen.getByRole("link", { name: /Stats/i })).toHaveAttribute(
      "href",
      "/stats",
    );
    expect(
      screen.getByText(/Select a habit to inspect, or press/i),
    ).toBeInTheDocument();
  });

  it("hides HabitsContextRail when quietChrome is enabled", () => {
    useUiStore.setState({ quietChrome: true });

    render(<HabitsPage />);

    expect(screen.getByTestId("habits-compact-split")).toBeInTheDocument();
    expect(screen.queryByTestId("habits-context-rail")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("habits-context-rail-slot"),
    ).not.toBeInTheDocument();
  });

  it("does not mount HabitsContextRail or split slot in Grid view", () => {
    useUiStore.setState({ habitViewMode: "grid" });

    render(<HabitsPage />);

    expect(
      screen.queryByTestId("habits-compact-split"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("habits-context-rail")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("mock-habit-card")).toHaveLength(3);
  });

  it("does not mount HabitsContextRail or split slot below 1280px", () => {
    mockUseMediaQuery.mockReturnValue(false);

    render(<HabitsPage />);

    expect(
      screen.queryByTestId("habits-compact-split"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("habits-context-rail")).not.toBeInTheDocument();
    expect(screen.getByTestId("mock-habit-compact-list")).toBeInTheDocument();
  });
});
