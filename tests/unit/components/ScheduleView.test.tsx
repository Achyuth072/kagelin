import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ScheduleView } from "@/components/calendar/ScheduleView";
import type { CalendarEvent } from "@/lib/calendar/types";

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatTime: (date: Date) =>
      `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
  }),
}));

vi.mock("@/lib/hooks/useShortcutTips", () => ({
  useShortcutTips: () => ({
    recordMouseAction: vi.fn(),
  }),
}));

describe("ScheduleView", () => {
  const startDate = new Date(2026, 11, 18, 9, 0, 0); // 2026-12-18

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes ongoing multi-day events that started before startDate", () => {
    const events: CalendarEvent[] = [
      {
        id: "ongoing-1",
        title: "Multi-day conference",
        start: new Date(2026, 11, 16, 10, 0, 0),
        end: new Date(2026, 11, 20, 17, 0, 0),
        allDay: false,
        color: "#4B6CB7",
        category: "event",
      },
    ];

    render(
      <ScheduleView events={events} startDate={startDate} daysToShow={5} />,
    );

    expect(
      screen.queryByText(
        "See your events and dated tasks together, day by day.",
      ),
    ).not.toBeInTheDocument();
    // Should appear on Dec 18, Dec 19, and Dec 20 (3 days)
    expect(screen.getAllByText("Multi-day conference")).toHaveLength(3);
  });

  it("renders a multi-day event starting on startDate across all spanned days", () => {
    const events: CalendarEvent[] = [
      {
        id: "future-multi",
        title: "Weekend retreat",
        start: new Date(2026, 11, 18, 8, 0, 0),
        end: new Date(2026, 11, 20, 18, 0, 0),
        allDay: false,
        color: "#4B6CB7",
        category: "event",
      },
    ];

    render(
      <ScheduleView events={events} startDate={startDate} daysToShow={5} />,
    );

    expect(screen.getAllByText("Weekend retreat")).toHaveLength(3);
  });

  it("includes single-day zero-duration / all-day events on startDate", () => {
    const events: CalendarEvent[] = [
      {
        id: "task-1",
        title: "Submit report",
        start: new Date(2026, 11, 18, 0, 0, 0),
        end: new Date(2026, 11, 18, 0, 0, 0),
        allDay: true,
        color: "#4B6CB7",
        category: "task",
      },
    ];

    render(
      <ScheduleView events={events} startDate={startDate} daysToShow={3} />,
    );

    expect(screen.getAllByText("Submit report")).toHaveLength(1);
  });

  it("excludes events that ended before startDate (including midnight end)", () => {
    const events: CalendarEvent[] = [
      {
        id: "past-1",
        title: "Yesterday event",
        start: new Date(2026, 11, 17, 10, 0, 0),
        end: new Date(2026, 11, 17, 11, 0, 0),
        allDay: false,
        color: "#4B6CB7",
        category: "event",
      },
      {
        id: "midnight-end",
        title: "Ended at midnight",
        start: new Date(2026, 11, 17, 22, 0, 0),
        end: new Date(2026, 11, 18, 0, 0, 0),
        allDay: false,
        color: "#4B6CB7",
        category: "event",
      },
    ];

    render(
      <ScheduleView events={events} startDate={startDate} daysToShow={3} />,
    );

    expect(
      screen.getByText("See your events and dated tasks together, day by day."),
    ).toBeInTheDocument();
  });
});
