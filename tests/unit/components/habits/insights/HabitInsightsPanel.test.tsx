import { fireEvent, render, screen } from "@testing-library/react";
import { format } from "date-fns";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { HabitInsightsPanel } from "@/components/habits/HabitInsightsPanel";
import type { Habit } from "@/lib/types/habit";
import * as useHabitsModule from "@/lib/hooks/useHabits";

const mockMarkHabitMutate = vi.fn();

vi.mock("@/lib/hooks/useHabits");
vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useMarkHabitComplete: () => ({ mutate: mockMarkHabitMutate }),
}));
vi.mock("@/components/habits/HabitHeatmap", () => ({
  HabitHeatmap: () => <div data-testid="habit-heatmap" />,
}));
vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));

vi.mock("recharts", () => ({
  AreaChart: ({ children }: { children: React.ReactNode }) => (
    <svg data-testid="area-chart">{children}</svg>
  ),
  Area: () => <div />,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const mockHabit: Habit = {
  id: "h1",
  user_id: "u1",
  name: "Exercise",
  description: null,
  color: "#10b981",
  icon: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  archived_at: null,
  start_date: null,
  sort_order: 0,
  habit_type: "boolean",
  frequency_count: 1,
  frequency_period: "day",
};

describe("HabitInsightsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows loading skeleton while fetching", () => {
    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: undefined,
      isLoading: true,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={mockHabit} />);

    expect(document.querySelectorAll(".animate-pulse").length).toBeGreaterThan(
      0,
    );
  });

  it("shows empty state when entries are empty but renders identity banner", () => {
    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: { ...mockHabit, entries: [] },
      isLoading: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={mockHabit} />);

    expect(screen.getByText("No data yet")).toBeInTheDocument();
    expect(screen.getByText("Exercise")).toBeInTheDocument();
    expect(screen.getByText("Daily")).toBeInTheDocument();
    expect(
      screen.getByTestId("habit-identity-accent-line"),
    ).toBeInTheDocument();
  });

  it("renders all 5 cards with entries and identity banner", async () => {
    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: {
        ...mockHabit,
        entries: [
          {
            id: "e1",
            habit_id: "h1",
            date: "2026-06-10",
            value: 1,
            created_at: "2026-06-10T00:00:00.000Z",
          },
        ],
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={mockHabit} />);

    // Identity banner
    expect(screen.getByText("Exercise")).toBeInTheDocument();
    expect(screen.getByText("Daily")).toBeInTheDocument();
    expect(
      screen.getByTestId("habit-identity-accent-line"),
    ).toBeInTheDocument();

    // MetricCard and section title both match "Score".
    expect(screen.getAllByText("Score")).toHaveLength(2);
    expect(screen.getByText("Current Streak")).toBeInTheDocument();
    expect(screen.getByText("Best Streak")).toBeInTheDocument();
    expect(screen.getByText("Total Completions")).toBeInTheDocument();

    expect(screen.getByText("History & Log")).toBeInTheDocument();
    expect(
      screen.getByText("Tap any date to record or update past entries."),
    ).toBeInTheDocument();
    expect(screen.getByText("Best Streaks")).toBeInTheDocument();
    expect(screen.getByText("Frequency")).toBeInTheDocument();

    expect(await screen.findByTestId("area-chart")).toBeInTheDocument();

    expect(
      screen.getByRole("group", { name: format(new Date(), "MMMM yyyy") }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("habit-heatmap")).toBeNull();
  });

  it("displays weekly frequency label in identity banner", () => {
    const weeklyHabit: Habit = {
      ...mockHabit,
      frequency_count: 3,
      frequency_period: "week",
    };

    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: {
        ...weeklyHabit,
        entries: [
          {
            id: "e1",
            habit_id: "h1",
            date: "2026-06-10",
            value: 1,
            created_at: "2026-06-10T00:00:00.000Z",
          },
        ],
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={weeklyHabit} />);

    expect(screen.getByText("3× / week")).toBeInTheDocument();
  });

  it("renders quick entry logging in empty state and logs for the given entryDate", () => {
    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: { ...mockHabit, entries: [] },
      isLoading: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={mockHabit} entryDate="2026-06-10" />);

    expect(screen.getByTestId("habit-quick-log-bar")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("habit-quick-log-toggle"));

    expect(mockMarkHabitMutate).toHaveBeenCalledWith({
      habitId: "h1",
      date: "2026-06-10",
      value: 1,
    });
  });

  it("renders measurable quick entry controls and increments for today", () => {
    const todayKey = format(new Date(), "yyyy-MM-dd");
    const measurableHabit: Habit = {
      ...mockHabit,
      id: "h-meas",
      name: "Drink Water",
      habit_type: "measurable",
      target_value: 8,
      unit: "cups",
    };

    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: {
        ...measurableHabit,
        entries: [
          {
            id: "e-today",
            habit_id: "h-meas",
            date: todayKey,
            value: 3,
            created_at: `${todayKey}T08:00:00.000Z`,
          },
        ],
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={measurableHabit} />);

    expect(screen.getByTestId("habit-quick-log-quantity")).toHaveTextContent(
      "3/8 cups",
    );
    fireEvent.click(screen.getByTestId("habit-quick-log-increment"));

    expect(mockMarkHabitMutate).toHaveBeenCalledWith({
      habitId: "h-meas",
      date: todayKey,
      value: 4,
    });
    expect(
      screen.queryByRole("link", { name: /Start focus/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("habit-focus-summary")).not.toBeInTheDocument();
  });

  it("renders Start focus and Focus time summary only for focus-enabled habits", () => {
    const focusHabit: Habit = {
      ...mockHabit,
      id: "h-focus",
      name: "Read",
      allow_focus_timer: true,
      default_duration_minutes: 30,
    };

    vi.mocked(useHabitsModule.useHabit).mockReturnValue({
      data: { ...focusHabit, entries: [] },
      isLoading: false,
    } as unknown as ReturnType<typeof useHabitsModule.useHabit>);

    render(<HabitInsightsPanel habit={focusHabit} />);

    expect(screen.getByRole("link", { name: /Start focus/i })).toHaveAttribute(
      "href",
      "/focus",
    );
    expect(screen.getByTestId("habit-focus-summary")).toBeInTheDocument();
  });
});
