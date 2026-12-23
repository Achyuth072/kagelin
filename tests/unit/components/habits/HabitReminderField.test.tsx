import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { HabitReminderField } from "@/components/habits/shared/HabitReminderField";
import { useAuth } from "@/components/AuthProvider";

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/components/AuthProvider");

const mockIsMobile = vi.hoisted(() => ({ value: false }));
vi.mock("@/components/ui/responsive-dialog", () => ({
  useIsDrawer: () => mockIsMobile.value,
}));

describe("HabitReminderField", () => {
  beforeEach(() => {
    (useAuth as Mock).mockReturnValue({ isGuestMode: false });
    mockIsMobile.value = false;
  });

  it("renders Off and hides the time/day chips when there is no reminder time", () => {
    render(
      <HabitReminderField
        reminderTime={null}
        onReminderTimeChange={vi.fn()}
        reminderDays={127}
        onReminderDaysChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Reminder · Off")).toBeInTheDocument();
    expect(screen.queryByLabelText("Reminder time")).not.toBeInTheDocument();
  });

  it("turns on with a default time when the toggle is clicked", () => {
    const onReminderTimeChange = vi.fn();
    render(
      <HabitReminderField
        reminderTime={null}
        onReminderTimeChange={onReminderTimeChange}
        reminderDays={127}
        onReminderDaysChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("Reminder · Off"));
    expect(onReminderTimeChange).toHaveBeenCalledWith("09:00");
  });

  it("shows the time trigger and day chips once a reminder time is set", () => {
    render(
      <HabitReminderField
        reminderTime="08:30"
        onReminderTimeChange={vi.fn()}
        reminderDays={127}
        onReminderDaysChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Reminder time")).toHaveTextContent(/8:30/);
    const sundayBtn = screen.getByLabelText("Sunday");
    expect(sundayBtn).toBeInTheDocument();
    expect(sundayBtn).toHaveClass("h-8", "w-8");
    expect(sundayBtn).toHaveClass("before:absolute", "before:-inset-1");
    expect(sundayBtn.parentElement).toHaveClass("gap-2");
    expect(screen.getByLabelText("Saturday")).toBeInTheDocument();
  });

  it("writes the picked time back as HH:mm", () => {
    const onReminderTimeChange = vi.fn();
    render(
      <HabitReminderField
        reminderTime="08:30"
        onReminderTimeChange={onReminderTimeChange}
        reminderDays={127}
        onReminderDaysChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText("Reminder time"));
    fireEvent.keyDown(screen.getByLabelText("Adjust Hours"), {
      key: "ArrowUp",
    });
    expect(onReminderTimeChange).toHaveBeenCalledWith("09:30");
  });

  describe("on mobile", () => {
    beforeEach(() => {
      mockIsMobile.value = true;
    });

    const renderMobile = (onReminderTimeChange = vi.fn()) =>
      render(
        <HabitReminderField
          reminderTime="08:30"
          onReminderTimeChange={onReminderTimeChange}
          reminderDays={127}
          onReminderDaysChange={vi.fn()}
        />,
      );

    it("expands the picker inline instead of opening a floating popover", () => {
      renderMobile();
      expect(screen.queryByLabelText("Adjust Hours")).not.toBeInTheDocument();
      fireEvent.click(screen.getByLabelText("Reminder time"));
      const hours = screen.getByLabelText("Adjust Hours");
      expect(screen.getByLabelText("Reminder time")).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(hours.closest("[role=dialog]")).toBeNull();
    });

    it("collapses the inline picker when the time is tapped again", () => {
      renderMobile();
      fireEvent.click(screen.getByLabelText("Reminder time"));
      fireEvent.click(screen.getByLabelText("Reminder time"));
      expect(screen.queryByLabelText("Adjust Hours")).not.toBeInTheDocument();
    });

    it("still writes the picked time back as HH:mm", () => {
      const onReminderTimeChange = vi.fn();
      renderMobile(onReminderTimeChange);
      fireEvent.click(screen.getByLabelText("Reminder time"));
      fireEvent.keyDown(screen.getByLabelText("Adjust Hours"), {
        key: "ArrowUp",
      });
      expect(onReminderTimeChange).toHaveBeenCalledWith("09:30");
    });
  });

  it("toggles a day's bit off when its chip is clicked", () => {
    const onReminderDaysChange = vi.fn();
    render(
      <HabitReminderField
        reminderTime="08:30"
        onReminderTimeChange={vi.fn()}
        reminderDays={127}
        onReminderDaysChange={onReminderDaysChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("Sunday"));
    expect(onReminderDaysChange).toHaveBeenCalledWith(126);
  });

  it("toggles a day's bit on when its chip is clicked from an unset mask", () => {
    const onReminderDaysChange = vi.fn();
    render(
      <HabitReminderField
        reminderTime="08:30"
        onReminderTimeChange={vi.fn()}
        reminderDays={0}
        onReminderDaysChange={onReminderDaysChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("Monday"));
    expect(onReminderDaysChange).toHaveBeenCalledWith(2);
  });

  describe("Guest hint", () => {
    const renderField = (onReminderTimeChange = vi.fn()) =>
      render(
        <HabitReminderField
          reminderTime="08:30"
          onReminderTimeChange={onReminderTimeChange}
          reminderDays={127}
          onReminderDaysChange={vi.fn()}
        />,
      );

    it("tells a Guest the reminder is saved but needs an account to arrive", () => {
      (useAuth as Mock).mockReturnValue({ isGuestMode: true });
      renderField();
      expect(
        screen.getByText(/only delivered once you sign in/i),
      ).toBeVisible();
    });

    it("keeps the field usable for a Guest", () => {
      (useAuth as Mock).mockReturnValue({ isGuestMode: true });
      const onReminderTimeChange = vi.fn();
      renderField(onReminderTimeChange);
      fireEvent.click(screen.getByText("Reminder · On"));
      expect(onReminderTimeChange).toHaveBeenCalledWith(null);
    });

    it("still shows a Guest the hint while the reminder is off", () => {
      (useAuth as Mock).mockReturnValue({ isGuestMode: true });
      render(
        <HabitReminderField
          reminderTime={null}
          onReminderTimeChange={vi.fn()}
          reminderDays={127}
          onReminderDaysChange={vi.fn()}
        />,
      );
      expect(
        screen.getByText(/only delivered once you sign in/i),
      ).toBeVisible();
    });

    it("shows no hint for a registered user", () => {
      renderField();
      expect(
        screen.queryByText(/only delivered once you sign in/i),
      ).not.toBeInTheDocument();
    });
  });
});
