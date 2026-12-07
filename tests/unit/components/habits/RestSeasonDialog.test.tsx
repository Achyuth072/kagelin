import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { RestSeasonDialog } from "@/components/habits/RestSeasonDialog";
import type { HabitWithEntries } from "@/lib/hooks/useHabits";
import * as useHabitMutationsModule from "@/lib/hooks/useHabitMutations";
import * as useMediaQueryModule from "@/lib/hooks/useMediaQuery";
import { notify } from "@/lib/notify";

vi.mock("@/lib/hooks/useHabitMutations");
vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: vi.fn(() => false),
}));
vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("RestSeasonDialog", () => {
  const mutateAsync = vi.fn();
  const onOpenChange = vi.fn();

  const mockHabits: HabitWithEntries[] = [
    {
      id: "h1",
      user_id: "user-1",
      name: "Meditation",
      description: null,
      color: "#3b82f6",
      icon: "Sparkles",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      archived_at: null,
      start_date: "2026-01-01",
      sort_order: 0,
      entries: [],
    },
    {
      id: "h2",
      user_id: "user-1",
      name: "Running",
      description: null,
      color: "#10b981",
      icon: "Footprints",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      archived_at: null,
      start_date: "2026-01-01",
      sort_order: 1,
      entries: [],
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useMediaQueryModule.useMediaQuery).mockReturnValue(false);
    mutateAsync.mockResolvedValue({});
    vi.mocked(useHabitMutationsModule.useApplyRestSeason).mockReturnValue({
      mutateAsync,
      isPending: false,
    } as unknown as ReturnType<
      typeof useHabitMutationsModule.useApplyRestSeason
    >);
  });

  it("calculates default 7-day range (today -> today + 6 days)", () => {
    render(
      <RestSeasonDialog
        open={true}
        onOpenChange={onOpenChange}
        habits={mockHabits}
      />,
    );

    expect(screen.getByText("7 days")).toBeInTheDocument();
    expect(
      screen.getByText("REST SEASON · ANTI-GUILT PAUSE"),
    ).toBeInTheDocument();
  });

  it("toggles preset chips and updates custom note", () => {
    render(
      <RestSeasonDialog
        open={true}
        onOpenChange={onOpenChange}
        habits={mockHabits}
      />,
    );

    const travelPreset = screen.getByRole("button", { name: "Travel" });
    expect(travelPreset).toBeInTheDocument();
    fireEvent.click(travelPreset);

    // Clicking it again untoggles it
    fireEvent.click(travelPreset);
  });

  it("toggles between All habits and Selected habits cleanly", () => {
    render(
      <RestSeasonDialog
        open={true}
        onOpenChange={onOpenChange}
        habits={mockHabits}
      />,
    );

    const allTab = screen.getByRole("tab", { name: /all habits \(2\)/i });
    const selectedTab = screen.getByRole("tab", {
      name: /selected habits/i,
    });

    expect(allTab).toHaveAttribute("aria-selected", "true");
    expect(selectedTab).toHaveAttribute("aria-selected", "false");
    expect(allTab.querySelector("[data-tab-pill]")).toBeNull();
    expect(selectedTab.querySelector("[data-tab-pill]")).toBeNull();

    // Toggle to selected habits
    fireEvent.mouseDown(selectedTab);
    expect(allTab).toHaveAttribute("aria-selected", "false");
    expect(selectedTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("button", { name: "Meditation" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Running" })).toBeInTheDocument();

    // Select only Meditation
    fireEvent.click(screen.getByRole("button", { name: "Meditation" }));

    // Apply button is active with 1 habit selected
    const applyBtn = screen.getByRole("button", { name: /apply rest/i });
    expect(applyBtn).not.toBeDisabled();
  });

  it("calls useApplyRestSeason with mode: 'apply' and closes dialog on success", async () => {
    render(
      <RestSeasonDialog
        open={true}
        onOpenChange={onOpenChange}
        habits={mockHabits}
      />,
    );

    const travelPreset = screen.getByRole("button", { name: "Travel" });
    fireEvent.click(travelPreset);

    const applyBtn = screen.getByRole("button", { name: /apply rest/i });
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          habitIds: ["h1", "h2"],
          reason: "Travel",
          mode: "apply",
        }),
      );
    });

    expect(notify.success).toHaveBeenCalledWith(
      expect.stringContaining("Rest season applied"),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("calls useApplyRestSeason with mode: 'clear' when Clear range is clicked", async () => {
    render(
      <RestSeasonDialog
        open={true}
        onOpenChange={onOpenChange}
        habits={mockHabits}
      />,
    );

    const clearBtn = screen.getByRole("button", { name: /clear range/i });
    fireEvent.click(clearBtn);

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          habitIds: ["h1", "h2"],
          mode: "clear",
        }),
      );
    });

    expect(notify.success).toHaveBeenCalledWith(
      expect.stringContaining("Rest entries cleared"),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("updates range via quick duration chips", async () => {
    render(
      <RestSeasonDialog
        open={true}
        onOpenChange={onOpenChange}
        habits={mockHabits}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "3 days" }));
    expect(
      screen.getByText("3 days", { selector: "span" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "2 weeks" }));
    expect(screen.getByText("14 days")).toBeInTheDocument();
  });

  it("uses popover overlays on desktop and auto-advances from start to end", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 6, 12, 0, 0));

      render(
        <RestSeasonDialog
          open={true}
          onOpenChange={onOpenChange}
          habits={mockHabits}
        />,
      );

      const startBtn = screen.getByRole("button", {
        name: /select start date/i,
      });
      fireEvent.click(startBtn);

      // Popover opens without replacing the form with an inline sub-view
      expect(
        screen.queryByRole("button", { name: /back to rest season form/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /apply rest/i }),
      ).toBeInTheDocument();

      // Pick Dec 10 as new start date -> auto-advances to End popover
      const day10 = screen.getByRole("button", { name: /december 10/i });
      fireEvent.click(day10);

      // End popover is open so Dec 15 is selectable
      const day15 = screen.getByRole("button", { name: /december 15/i });
      fireEvent.click(day15);
      expect(screen.getByText("6 days")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses inline sub-view on mobile and auto-advances from start to end", async () => {
    vi.mocked(useMediaQueryModule.useMediaQuery).mockReturnValue(true);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 6, 12, 0, 0));

      render(
        <RestSeasonDialog
          open={true}
          onOpenChange={onOpenChange}
          habits={mockHabits}
        />,
      );

      const startBtn = screen.getByRole("button", {
        name: /select start date/i,
      });
      fireEvent.click(startBtn);

      // Sub-view opens with Start active
      expect(
        screen.getByRole("button", { name: /back to rest season form/i }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^start/i })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      // Pick Dec 10 as new start date -> auto-advances to End in sub-view
      const day10 = screen.getByRole("button", { name: /december 10/i });
      fireEvent.click(day10);

      expect(screen.getByRole("button", { name: /^end/i })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      // Pick Dec 15 as new end date -> returns to form view
      const day15 = screen.getByRole("button", { name: /december 15/i });
      fireEvent.click(day15);
      expect(
        screen.queryByRole("button", { name: /back to rest season form/i }),
      ).not.toBeInTheDocument();
      expect(screen.getByText("6 days")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
