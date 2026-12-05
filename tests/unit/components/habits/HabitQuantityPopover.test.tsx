import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { HabitQuantityPopover } from "@/components/habits/HabitQuantityPopover";

let mockIsMobile = false;
const mockUseBackNavigation = vi.fn();

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: (query: string) => {
    if (query === "(max-width: 640px)") return mockIsMobile;
    return !mockIsMobile;
  },
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn(), isPhone: mockIsMobile }),
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: (open: boolean, onClose: () => void) =>
    mockUseBackNavigation(open, onClose),
}));

describe("HabitQuantityPopover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsMobile = false;
  });

  it("uses ResponsiveDialog (Drawer + back navigation) on mobile without nesting buttons", () => {
    mockIsMobile = true;
    const { container } = render(
      <HabitQuantityPopover
        stored={null}
        unit="pages"
        targetValue={10}
        onLog={vi.fn()}
        onClear={vi.fn()}
      >
        <button type="button">Log pages</button>
      </HabitQuantityPopover>,
    );

    expect(container.querySelectorAll("button button")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Log pages" }));

    expect(
      document.querySelector('[data-slot="drawer-content"]'),
    ).toBeInTheDocument();
    expect(mockUseBackNavigation).toHaveBeenCalledWith(
      true,
      expect.any(Function),
    );
  });

  it("keeps an anchored Popover on desktop viewports", () => {
    mockIsMobile = false;
    render(
      <HabitQuantityPopover
        stored={5}
        unit="pages"
        targetValue={10}
        onLog={vi.fn()}
        onClear={vi.fn()}
      >
        <button type="button">Log pages</button>
      </HabitQuantityPopover>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Log pages" }));

    expect(
      document.querySelector("[data-radix-popper-content-wrapper]"),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-slot="drawer-content"]')).toBeNull();
  });

  it("does not bubble outside-overlay click to parent card/row on mobile", () => {
    mockIsMobile = true;
    const onParentClick = vi.fn();
    render(
      <div onClick={onParentClick}>
        <HabitQuantityPopover
          stored={null}
          unit="pages"
          targetValue={10}
          onLog={vi.fn()}
          onClear={vi.fn()}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            Log pages
          </button>
        </HabitQuantityPopover>
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Log pages" }));
    const overlay = document.querySelector(".fixed.inset-0");
    expect(overlay).toBeInTheDocument();

    fireEvent.click(overlay!);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("shows an explicit Clear action when an entry exists and calls onClear", () => {
    mockIsMobile = false;
    const onClear = vi.fn();
    render(
      <HabitQuantityPopover
        stored={5}
        unit="pages"
        targetValue={10}
        onLog={vi.fn()}
        onClear={onClear}
      >
        <button type="button">Log pages</button>
      </HabitQuantityPopover>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Log pages" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
