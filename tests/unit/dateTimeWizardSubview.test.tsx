import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useScrollIsolation", () => ({
  useScrollIsolation: vi.fn(),
}));

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatTime: () => "12:00 PM",
    formatDateWithTime: () => "Dec 7, 12:00 PM",
    timeFormat: "12h",
  }),
}));

import { DateTimeWizardSubView } from "@/components/ui/date-time-wizard";

describe("DateTimeWizardSubView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders iOS nav-bar with Back, live preview, and Done, and auto-closes on quick preset click", () => {
    const setDate = vi.fn();
    const onBack = vi.fn();
    const onClose = vi.fn();

    render(
      <DateTimeWizardSubView
        headerLabel="Do Date"
        backAriaLabel="Back to task form"
        onBack={onBack}
        title="Set Do Date"
        description="Operational schedule"
        date={undefined}
        setDate={setDate}
        onClose={onClose}
        showTime={true}
        allowClear={true}
      />,
    );

    expect(screen.getByRole("button", { name: /^done$/i })).toBeInTheDocument();
    expect(screen.getByText("Do Date")).toBeInTheDocument();
    expect(screen.getByTestId("date-time-preview")).toHaveTextContent(
      "No date",
    );
    expect(screen.queryByText("Set Do Date")).toBeNull();

    // Selecting Today immediately commits and auto-closes in 1 tap
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(setDate).toHaveBeenCalledTimes(1);
    expect(setDate.mock.calls[0][0]).toBeInstanceOf(Date);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("updates live preview on date selection and commits on Done without auto-closing when showTime is true", () => {
    const setDate = vi.fn();
    const onBack = vi.fn();
    const onClose = vi.fn();
    const initial = new Date(2026, 11, 7, 12, 0);

    render(
      <DateTimeWizardSubView
        headerLabel="Do Date"
        backAriaLabel="Back to task form"
        onBack={onBack}
        date={initial}
        setDate={setDate}
        onClose={onClose}
        showTime={true}
        allowPastDates={true}
      />,
    );

    expect(screen.getByTestId("date-time-preview")).toHaveTextContent(
      "Mon, Dec 7 · 12:00 PM",
    );

    // Click day 15 in the calendar
    const day15 = screen.getByRole("button", { name: /december 15/i });
    fireEvent.click(day15);

    expect(screen.getByTestId("date-time-preview")).toHaveTextContent(
      "Tue, Dec 15 · 12:00 PM",
    );
    // Still open so user can adjust time before tapping Done
    expect(setDate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    expect(setDate).toHaveBeenCalledTimes(1);
    expect(setDate.mock.calls[0][0].getDate()).toBe(15);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("auto-closes immediately on calendar day tap when showTime is false", () => {
    const setDate = vi.fn();
    const onClose = vi.fn();
    const initial = new Date(2026, 11, 7, 12, 0);

    render(
      <DateTimeWizardSubView
        headerLabel="Start date"
        backAriaLabel="Back to event form"
        onBack={onClose}
        date={initial}
        setDate={setDate}
        onClose={onClose}
        showTime={false}
        allowPastDates={true}
      />,
    );

    expect(screen.getByTestId("date-time-preview")).toHaveTextContent(
      "Mon, Dec 7",
    );

    const day15 = screen.getByRole("button", { name: /december 15/i });
    fireEvent.click(day15);

    expect(setDate).toHaveBeenCalledTimes(1);
    expect(setDate.mock.calls[0][0].getDate()).toBe(15);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders Clear date action when allowClear is true and date is set, clearing and closing on click", () => {
    const setDate = vi.fn();
    const onBack = vi.fn();

    render(
      <DateTimeWizardSubView
        headerLabel="Due Date"
        backAriaLabel="Back to task form"
        onBack={onBack}
        date={new Date(2026, 11, 7, 12, 0)}
        setDate={setDate}
        onClose={onBack}
        allowClear={true}
      />,
    );

    const clearBtn = screen.getByRole("button", { name: /clear date/i });
    fireEvent.click(clearBtn);

    expect(setDate).toHaveBeenCalledWith(undefined);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("intercepts Escape key to call onBack without bubbling to parent modal", () => {
    const onBack = vi.fn();
    const parentEscapeSpy = vi.fn();

    render(
      <div onKeyDown={parentEscapeSpy}>
        <DateTimeWizardSubView
          headerLabel="Do Date"
          backAriaLabel="Back to task form"
          onBack={onBack}
          date={undefined}
          setDate={vi.fn()}
          onClose={onBack}
        />
      </div>,
    );

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(parentEscapeSpy).not.toHaveBeenCalled();
  });
});
