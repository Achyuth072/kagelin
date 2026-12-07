import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { DateTimeWizard } from "@/components/ui/date-time-wizard";
import React from "react";

// Mock Haptic hook
vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

// Mock scroll isolation
vi.mock("@/lib/hooks/useScrollIsolation", () => ({
  useScrollIsolation: vi.fn(),
}));

describe("DateTimeWizard", () => {
  it("renders contextual title when provided", () => {
    render(
      <DateTimeWizard
        title="Set Start Date"
        date={undefined}
        setDate={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("Set Start Date")).toBeDefined();
  });

  it("renders Clear button and clears date when clicked", async () => {
    const setDate = vi.fn();
    const onClose = vi.fn();
    const testDate = new Date("2026-11-20T12:00:00Z");
    const { fireEvent } = await import("@testing-library/react");

    render(
      <DateTimeWizard
        title="Set Due Date"
        date={testDate}
        setDate={setDate}
        onClose={onClose}
        allowClear={true}
      />,
    );

    const clearButton = screen.getByRole("button", { name: /clear/i });
    expect(clearButton).toBeInTheDocument();

    fireEvent.click(clearButton);
    expect(setDate).toHaveBeenCalledWith(undefined);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not render Clear button when allowClear is false or date is unset", () => {
    const { unmount } = render(
      <DateTimeWizard
        title="Set Start Date"
        date={new Date()}
        setDate={vi.fn()}
        onClose={vi.fn()}
        allowClear={false}
      />,
    );

    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
    unmount();

    render(
      <DateTimeWizard
        title="Set Start Date"
        date={undefined}
        setDate={vi.fn()}
        onClose={vi.fn()}
        allowClear={true}
      />,
    );

    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
  });

  it("renders inline time picker immediately when showTime is true even when date is undefined", () => {
    render(
      <DateTimeWizard
        title="Set Due Date"
        date={undefined}
        setDate={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("spinbutton", { name: "Adjust Hours" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("spinbutton", { name: "Adjust Minutes" }),
    ).toBeInTheDocument();
  });

  it("hides inline time picker when showTime is false", () => {
    render(
      <DateTimeWizard
        title="Set Due Date"
        date={undefined}
        setDate={vi.fn()}
        onClose={vi.fn()}
        showTime={false}
      />,
    );

    expect(
      screen.queryByRole("spinbutton", { name: "Adjust Hours" }),
    ).toBeNull();
  });

  it("hides quick date presets when showQuickDates is false", () => {
    render(
      <DateTimeWizard
        date={new Date(2026, 5, 10, 12, 0)}
        setDate={vi.fn()}
        onClose={vi.fn()}
        showQuickDates={false}
      />,
    );

    expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tomorrow" })).toBeNull();
    expect(screen.queryByRole("button", { name: "+1 Week" })).toBeNull();
  });

  it("hides Done footer and commits date/time changes live when showFooter is false", () => {
    const setDate = vi.fn();
    const onClose = vi.fn();
    render(
      <DateTimeWizard
        date={new Date(2027, 5, 10, 12, 0)}
        setDate={setDate}
        onClose={onClose}
        showFooter={false}
        compact
      />,
    );

    expect(screen.queryByRole("button", { name: /done/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /june 12/i }));
    expect(setDate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});
