import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { format } from "date-fns";
import { HabitCompactList } from "@/components/habits/HabitCompactList";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type HabitWithEntries,
} from "@/lib/types/habit";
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

    expect(screen.queryByText("Habits")).not.toBeInTheDocument();
    expect(screen.getByText("1/2 done")).toBeInTheDocument();
    expect(screen.getByText(/Avg \d+%/)).toBeInTheDocument();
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

  describe("mobile summary strip, pending filter, and sticky header", () => {
    it("renders mobile summary strip with done count, average score, and All | Pending toggle", () => {
      vi.mocked(useUiStoreModule.useUiStore).mockImplementation((selector) =>
        selector({ isDesktop: false } as unknown as Parameters<
          typeof selector
        >[0]),
      );

      render(
        <HabitCompactList
          habits={mockHabits}
          onEditHabit={onEditHabit}
          onViewInsights={onViewInsights}
        />,
      );

      const mobileSummary = screen.getByTestId("mobile-summary-strip");
      expect(mobileSummary).toBeInTheDocument();
      expect(mobileSummary).toHaveTextContent("1/2 done");
      expect(mobileSummary).toHaveTextContent(/Avg \d+%/);
      const avgPill = screen.getByText(/Avg \d+%/);
      expect(avgPill).toHaveClass("rounded-full", "bg-card", "border");

      const allBtn = screen.getByRole("button", { name: /^All$/i });
      const pendingBtn = screen.getByRole("button", { name: /^Pending\s*1$/i });
      expect(allBtn).toHaveAttribute("aria-pressed", "true");
      expect(allBtn).toHaveClass("bg-card");
      expect(allBtn).not.toHaveClass("bg-foreground");
      expect(pendingBtn).toHaveAttribute("aria-pressed", "false");
      expect(allBtn.className).not.toContain("before:-inset-");
      expect(pendingBtn.className).not.toContain("before:-inset-");
    });

    it("highlights today column header with Kagelin brand blue and supports All | Pending filtering on desktop", () => {
      const { container } = render(
        <HabitCompactList
          habits={mockHabits}
          onEditHabit={onEditHabit}
          onViewInsights={onViewInsights}
        />,
      );

      const todayHeaderCell = container.querySelector(
        '[data-testid="desktop-timeline-header"] [data-today="true"]',
      );
      expect(todayHeaderCell).toHaveClass("bg-brand", "text-brand-foreground");
      expect(todayHeaderCell).not.toHaveClass("bg-foreground");

      fireEvent.click(screen.getByRole("button", { name: /^Pending\s*1$/i }));
      expect(screen.getByText("Read 20 Pages")).toBeInTheDocument();
      expect(screen.queryByText("Morning Meditation")).not.toBeInTheDocument();
    });

    it("filters rows strictly to pendingHabits when Pending is active (excluding Done, Not done, Skipped, Rest, and satisfied Frequency)", () => {
      const todayStr = format(new Date(), "yyyy-MM-dd");
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = format(yesterday, "yyyy-MM-dd");

      const richHabits: HabitWithEntries[] = [
        // 1. Done today -> excluded
        {
          ...mockHabits[0],
          id: "h-done",
          name: "Done Habit",
          entries: [
            {
              id: "e-done",
              habit_id: "h-done",
              date: todayStr,
              value: 1,
              created_at: new Date().toISOString(),
            },
          ],
        },
        // 2. Explicitly Not done today (value: 0) -> excluded
        {
          ...mockHabits[1],
          id: "h-not-done",
          name: "Not Done Habit",
          sort_order: 1,
          entries: [
            {
              id: "e-not-done",
              habit_id: "h-not-done",
              date: todayStr,
              value: 0,
              created_at: new Date().toISOString(),
            },
          ],
        },
        // 3. Skipped today -> excluded
        {
          ...mockHabits[1],
          id: "h-skipped",
          name: "Skipped Habit",
          sort_order: 2,
          entries: [
            {
              id: "e-skipped",
              habit_id: "h-skipped",
              date: todayStr,
              value: ENTRY_VALUE_SKIPPED,
              created_at: new Date().toISOString(),
            },
          ],
        },
        // 4. Rest today -> excluded
        {
          ...mockHabits[1],
          id: "h-rest",
          name: "Rest Habit",
          sort_order: 3,
          entries: [
            {
              id: "e-rest",
              habit_id: "h-rest",
              date: todayStr,
              value: ENTRY_VALUE_REST,
              created_at: new Date().toISOString(),
            },
          ],
        },
        // 5. Frequency-satisfied (1x per 7 days, done yesterday) -> excluded
        {
          ...mockHabits[1],
          id: "h-freq-sat",
          name: "Weekly Satisfied Habit",
          sort_order: 4,
          frequency_count: 1,
          frequency_days: 7,
          start_date: yesterdayStr,
          entries: [
            {
              id: "e-freq",
              habit_id: "h-freq-sat",
              date: yesterdayStr,
              value: 1,
              created_at: new Date().toISOString(),
            },
          ],
        },
        // 6. Truly pending -> included
        {
          ...mockHabits[1],
          id: "h-pending",
          name: "Pending Habit",
          sort_order: 5,
          entries: [],
        },
      ];

      render(
        <HabitCompactList habits={richHabits} onEditHabit={onEditHabit} />,
      );

      // Initially All mode shows all 6 habits
      expect(screen.getByText("Done Habit")).toBeInTheDocument();
      expect(screen.getByText("Pending Habit")).toBeInTheDocument();

      // Switch to Pending
      fireEvent.click(screen.getByRole("button", { name: /^Pending\s*1$/i }));

      expect(screen.getByText("Pending Habit")).toBeInTheDocument();
      expect(screen.queryByText("Done Habit")).not.toBeInTheDocument();
      expect(screen.queryByText("Not Done Habit")).not.toBeInTheDocument();
      expect(screen.queryByText("Skipped Habit")).not.toBeInTheDocument();
      expect(screen.queryByText("Rest Habit")).not.toBeInTheDocument();
      expect(
        screen.queryByText("Weekly Satisfied Habit"),
      ).not.toBeInTheDocument();
    });

    it("renders all-done empty state when Pending is active with zero pending habits and resets to All on click", () => {
      const allDoneHabits = [mockHabits[0]]; // h1 is done today

      render(
        <HabitCompactList habits={allDoneHabits} onEditHabit={onEditHabit} />,
      );

      // Pending button has no count badge when 0
      const pendingBtn = screen.getByRole("button", { name: /^Pending$/i });
      fireEvent.click(pendingBtn);

      expect(screen.getByText(/all caught up for today/i)).toBeInTheDocument();
      expect(screen.queryByText("Morning Meditation")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /show all/i }));

      expect(
        screen.queryByText(/all caught up for today/i),
      ).not.toBeInTheDocument();
      expect(screen.getByText("Morning Meditation")).toBeInTheDocument();
    });

    it("disables drag-to-reorder while Pending filter is active and enables it in All mode", () => {
      render(
        <HabitCompactList habits={mockHabits} onEditHabit={onEditHabit} />,
      );

      // In All mode, drag activators are enabled
      const dragHandlesAll = screen.getAllByLabelText(/reorder/i);
      expect(dragHandlesAll.length).toBe(2);
      dragHandlesAll.forEach((handle) => {
        expect(handle).toHaveAttribute("aria-disabled", "false");
      });

      // Switch to Pending -> drag activator is disabled
      fireEvent.click(screen.getByRole("button", { name: /^Pending\s*1$/i }));
      const dragHandlesPending = screen.getAllByLabelText(/reorder/i);
      expect(dragHandlesPending.length).toBe(1);
      expect(dragHandlesPending[0]).toHaveAttribute("aria-disabled", "true");

      // Switch back to All -> drag activators are re-enabled
      fireEvent.click(screen.getByRole("button", { name: /^All$/i }));
      const dragHandlesRestored = screen.getAllByLabelText(/reorder/i);
      expect(dragHandlesRestored.length).toBe(2);
      dragHandlesRestored.forEach((handle) => {
        expect(handle).toHaveAttribute("aria-disabled", "false");
      });
    });

    it("uses overflow-x-clip on outer container and sticky top-0 z-20 bg-secondary on mobile timeline header", () => {
      render(
        <HabitCompactList habits={mockHabits} onEditHabit={onEditHabit} />,
      );

      const outerContainer = screen.getByTestId("compact-ledger-container");
      expect(outerContainer).toHaveClass("overflow-x-clip");
      expect(outerContainer).not.toHaveClass("overflow-hidden");

      const mobileHeader = screen.getByTestId("mobile-timeline-header");
      expect(mobileHeader).toHaveClass(
        "sticky",
        "top-0",
        "z-20",
        "bg-secondary",
      );
    });
  });
});
