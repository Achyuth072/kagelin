import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { format } from "date-fns";
import { HabitCompactList } from "@/components/habits/HabitCompactList";
import type { HabitWithEntries } from "@/lib/types/habit";
import * as useHabitMutationsModule from "@/lib/hooks/useHabitMutations";
import * as useUiStoreModule from "@/lib/store/uiStore";
import * as useCoarsePointerModule from "@/lib/hooks/useCoarsePointer";

vi.mock("@/lib/hooks/useHabitMutations");
vi.mock("@/lib/store/uiStore");
vi.mock("@/lib/hooks/useCoarsePointer");

describe("HabitCompactList", () => {
  let mockHabits: HabitWithEntries[];
  const onEditHabit = vi.fn();
  const onViewInsights = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useUiStoreModule.useUiStore).mockImplementation((selector) =>
      selector({ isDesktop: true } as unknown as Parameters<
        typeof selector
      >[0]),
    );
    vi.mocked(useHabitMutationsModule.useReorderHabits).mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<
      typeof useHabitMutationsModule.useReorderHabits
    >);
    vi.mocked(useHabitMutationsModule.useMarkHabitComplete).mockReturnValue({
      mutate: vi.fn(),
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<
      typeof useHabitMutationsModule.useMarkHabitComplete
    >);
    vi.mocked(useCoarsePointerModule.useCoarsePointer).mockReturnValue(false);

    const todayStr = format(new Date(), "yyyy-MM-dd");

    mockHabits = [
      {
        id: "h1",
        user_id: "user-1",
        name: "Morning Meditation",
        description: null,
        color: "#4B6CB7",
        icon: "Droplets",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        archived_at: null,
        start_date: todayStr,
        sort_order: 0,
        entries: [
          {
            id: "e1",
            habit_id: "h1",
            date: todayStr,
            value: 1,
            created_at: new Date().toISOString(),
          },
        ],
      },
      {
        id: "h2",
        user_id: "user-1",
        name: "Read 20 Pages",
        description: null,
        color: "#839B82",
        icon: "Book",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        archived_at: null,
        start_date: todayStr,
        sort_order: 1,
        entries: [],
      },
    ];
  });

  it("renders the synchronized timeline header with completion stats", () => {
    render(
      <HabitCompactList
        habits={mockHabits}
        onEditHabit={onEditHabit}
        onViewInsights={onViewInsights}
      />,
    );

    expect(screen.getByText("Habits")).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 done today/i)).toBeInTheDocument();
    expect(screen.getByTestId("mobile-timeline-header")).toBeInTheDocument();
  });

  it("renders all habit rows in the list", () => {
    render(
      <HabitCompactList
        habits={mockHabits}
        onEditHabit={onEditHabit}
        onViewInsights={onViewInsights}
      />,
    );

    expect(screen.getByText("Morning Meditation")).toBeInTheDocument();
    expect(screen.getByText("Read 20 Pages")).toBeInTheDocument();
  });

  it("triggers onEditHabit when a habit row is clicked", () => {
    render(
      <HabitCompactList
        habits={mockHabits}
        onEditHabit={onEditHabit}
        onViewInsights={onViewInsights}
      />,
    );

    fireEvent.click(screen.getByText("Morning Meditation"));
    expect(onEditHabit).toHaveBeenCalledWith(mockHabits[0]);
  });

  it("triggers onViewInsights when the insights button is clicked", () => {
    render(
      <HabitCompactList
        habits={mockHabits}
        onEditHabit={onEditHabit}
        onViewInsights={onViewInsights}
      />,
    );

    const insightButtons = screen.getAllByRole("button", {
      name: /view insights/i,
    });
    expect(insightButtons.length).toBe(2);
    fireEvent.click(insightButtons[0]);
    expect(onViewInsights).toHaveBeenCalledWith(mockHabits[0]);
  });

  it("renders cleanly without onViewInsights prop", () => {
    render(<HabitCompactList habits={mockHabits} onEditHabit={onEditHabit} />);

    expect(
      screen.queryByRole("button", { name: /view insights/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Morning Meditation")).toBeInTheDocument();
  });

  it("keeps cell clicks independent of row selection", () => {
    const toggleMutate = vi.fn();
    vi.mocked(useHabitMutationsModule.useMarkHabitComplete).mockReturnValue({
      mutate: toggleMutate,
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<
      typeof useHabitMutationsModule.useMarkHabitComplete
    >);

    render(<HabitCompactList habits={mockHabits} onEditHabit={onEditHabit} />);

    const cellButtons = screen.getAllByRole("button", {
      name: /not done|done/i,
    });
    expect(cellButtons.length).toBeGreaterThan(0);
    fireEvent.click(cellButtons[0]);

    expect(toggleMutate).toHaveBeenCalledTimes(1);
    expect(onEditHabit).not.toHaveBeenCalled();
  });

  describe("adaptive rolling horizon", () => {
    let resizeCallback: ResizeObserverCallback | null = null;
    const originalResizeObserver = globalThis.ResizeObserver;

    beforeEach(() => {
      resizeCallback = null;
      class MockResizeObserver implements ResizeObserver {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = cb;
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      }
      globalThis.ResizeObserver = MockResizeObserver;
    });

    afterEach(() => {
      globalThis.ResizeObserver = originalResizeObserver;
    });

    const triggerWidth = (width: number) => {
      act(() => {
        resizeCallback?.(
          [
            {
              contentRect: { width } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
      });
    };

    it("switches synchronized header and row columns across 7d (<820px), 14d (820-1159px), and 21d (>=1160px) on desktop", () => {
      const habitsWithHistory = mockHabits.map((h) => ({
        ...h,
        start_date: null,
      }));
      const { container } = render(
        <HabitCompactList
          habits={habitsWithHistory}
          onEditHabit={onEditHabit}
        />,
      );

      const desktopHeader = screen.getByTestId("desktop-timeline-header");
      expect(desktopHeader.children).toHaveLength(7);
      expect(desktopHeader).toHaveClass("w-[236px]");

      // 820px -> 14 days
      triggerWidth(820);
      expect(desktopHeader.children).toHaveLength(14);
      expect(desktopHeader).toHaveClass("w-[470px]");
      const rowGrids14 = container.querySelectorAll(
        '[data-testid="compact-row-matrix"]',
      );
      expect(rowGrids14).toHaveLength(2);
      rowGrids14.forEach((grid) => {
        expect(grid.children).toHaveLength(14);
      });

      // 1160px -> 21 days
      triggerWidth(1160);
      expect(desktopHeader.children).toHaveLength(21);
      expect(desktopHeader).toHaveClass("w-[708px]");
      const rowGrids21 = container.querySelectorAll(
        '[data-testid="compact-row-matrix"]',
      );
      rowGrids21.forEach((grid) => {
        expect(grid.children).toHaveLength(21);
      });

      // Mobile header stays at 7 days regardless of desktop horizon
      expect(
        screen.getByTestId("mobile-timeline-header").children,
      ).toHaveLength(7);

      // Back down below 820px -> 7 days
      triggerWidth(760);
      expect(desktopHeader.children).toHaveLength(7);
      expect(desktopHeader).toHaveClass("w-[236px]");
    });

    it("keeps 7 days when not on desktop even if container width is wide", () => {
      vi.mocked(useUiStoreModule.useUiStore).mockImplementation((selector) =>
        selector({ isDesktop: false } as unknown as Parameters<
          typeof selector
        >[0]),
      );
      const habitsWithHistory = mockHabits.map((h) => ({
        ...h,
        start_date: null,
      }));
      const { container } = render(
        <HabitCompactList
          habits={habitsWithHistory}
          onEditHabit={onEditHabit}
        />,
      );

      triggerWidth(1200);
      expect(
        screen.getByTestId("desktop-timeline-header").children,
      ).toHaveLength(7);
      const rowGrids = container.querySelectorAll(
        '[data-testid="compact-row-matrix"]',
      );
      rowGrids.forEach((grid) => {
        expect(grid.children).toHaveLength(7);
      });
    });
  });
});
