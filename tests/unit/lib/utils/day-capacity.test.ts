import { describe, it, expect, beforeEach } from "vitest";
import {
  deriveDayCapacitySummary,
  formatDayCapacityLabel,
  getDailyCapacityWarningMessage,
  getTodayLimitWarningMessage,
} from "@/lib/utils/dayContext";
import { useUiStore } from "@/lib/store/uiStore";
import type { CalendarEvent } from "@/lib/types/calendar-event";

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: overrides.id ?? "evt-1",
    user_id: "u1",
    title: "Meeting",
    description: null,
    location: null,
    start_time: new Date(2026, 4, 15, 9, 0, 0).toISOString(),
    end_time: new Date(2026, 4, 15, 10, 0, 0).toISOString(),
    all_day: false,
    color: "#3b82f6",
    category: null,
    recurrence_rule: null,
    remote_id: null,
    remote_calendar_id: null,
    etag: null,
    ics_uid: null,
    sync_state: null,
    is_archived: false,
    metadata: null,
    created_at: new Date(2026, 4, 1, 0, 0, 0).toISOString(),
    updated_at: new Date(2026, 4, 1, 0, 0, 0).toISOString(),
    ...overrides,
  };
}

const NOW = new Date(2026, 4, 15, 12, 0, 0);

describe("deriveDayCapacitySummary", () => {
  it("returns zero meetingMinutes when there are no events", () => {
    const summary = deriveDayCapacitySummary([], NOW, 8);
    expect(summary).toEqual({
      meetingMinutes: 0,
      openMinutes: 480,
      capacityMinutes: 480,
    });
    expect(formatDayCapacityLabel(summary)).toBeNull();
  });

  it("hides capacity label when dailyCapacityHours is 0", () => {
    const events = [makeEvent()];
    const summary = deriveDayCapacitySummary(events, NOW, 0);
    expect(summary).toEqual({
      meetingMinutes: 60,
      openMinutes: 0,
      capacityMinutes: 0,
    });
    expect(formatDayCapacityLabel(summary)).toBeNull();
  });

  it("excludes all-day and archived events", () => {
    const events = [
      makeEvent({
        id: "allday",
        all_day: true,
        start_time: new Date(2026, 4, 15, 0, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 23, 59, 59).toISOString(),
      }),
      makeEvent({
        id: "archived",
        is_archived: true,
        start_time: new Date(2026, 4, 15, 10, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 12, 0, 0).toISOString(),
      }),
    ];
    const summary = deriveDayCapacitySummary(events, NOW, 8);
    expect(summary.meetingMinutes).toBe(0);
    expect(summary.openMinutes).toBe(480);
    expect(formatDayCapacityLabel(summary)).toBeNull();
  });

  it("merges overlapping and nested timed meetings without double-counting", () => {
    const events = [
      makeEvent({
        id: "a",
        start_time: new Date(2026, 4, 15, 9, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 10, 30, 0).toISOString(),
      }),
      makeEvent({
        id: "b",
        start_time: new Date(2026, 4, 15, 10, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 11, 0, 0).toISOString(),
      }),
      makeEvent({
        id: "c",
        start_time: new Date(2026, 4, 15, 9, 15, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 9, 45, 0).toISOString(),
      }),
      makeEvent({
        id: "d",
        start_time: new Date(2026, 4, 15, 14, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 14, 30, 0).toISOString(),
      }),
    ];
    // Union: [09:00, 11:00] (120m) + [14:00, 14:30] (30m) = 150m
    const summary = deriveDayCapacitySummary(events, NOW, 8);
    expect(summary.meetingMinutes).toBe(150);
    expect(summary.openMinutes).toBe(330);
    expect(formatDayCapacityLabel(summary)).toBe(
      "2h 30m meetings · 5h 30m open",
    );
  });

  it("clips meetings crossing midnight to today's local [00:00, 24:00]", () => {
    const events = [
      makeEvent({
        id: "from-yesterday",
        start_time: new Date(2026, 4, 14, 22, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 1, 30, 0).toISOString(),
      }),
      makeEvent({
        id: "to-tomorrow",
        start_time: new Date(2026, 4, 15, 23, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 16, 2, 0, 0).toISOString(),
      }),
      makeEvent({
        id: "yesterday-only",
        start_time: new Date(2026, 4, 14, 9, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 14, 10, 0, 0).toISOString(),
      }),
    ];
    // [00:00, 01:30] (90m) + [23:00, 24:00] (60m) = 150m
    const summary = deriveDayCapacitySummary(events, NOW, 8);
    expect(summary.meetingMinutes).toBe(150);
    expect(summary.openMinutes).toBe(330);
  });

  it("clamps openMinutes to 0 when meetings meet or exceed daily capacity", () => {
    const events = [
      makeEvent({
        id: "long",
        start_time: new Date(2026, 4, 15, 8, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 17, 30, 0).toISOString(),
      }),
    ];
    const summary = deriveDayCapacitySummary(events, NOW, 8);
    expect(summary).toEqual({
      meetingMinutes: 570,
      openMinutes: 0,
      capacityMinutes: 480,
    });
    expect(formatDayCapacityLabel(summary)).toBe("9h 30m meetings · 0m open");
  });

  it("ignores invalid or zero/negative duration events", () => {
    const events = [
      makeEvent({ id: "bad", start_time: "not-a-date", end_time: "also-bad" }),
      makeEvent({
        id: "zero",
        start_time: new Date(2026, 4, 15, 10, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 10, 0, 0).toISOString(),
      }),
      makeEvent({
        id: "reversed",
        start_time: new Date(2026, 4, 15, 11, 0, 0).toISOString(),
        end_time: new Date(2026, 4, 15, 10, 0, 0).toISOString(),
      }),
    ];
    const summary = deriveDayCapacitySummary(events, NOW, 8);
    expect(summary.meetingMinutes).toBe(0);
    expect(formatDayCapacityLabel(summary)).toBeNull();
  });
});

describe("limit warning message helpers", () => {
  it("formats Today Limit warning only when active count increases past a positive limit", () => {
    expect(
      getTodayLimitWarningMessage({
        beforeCount: 5,
        afterCount: 6,
        todayLimit: 0,
      }),
    ).toBeNull();
    expect(
      getTodayLimitWarningMessage({
        beforeCount: 4,
        afterCount: 5,
        todayLimit: 5,
      }),
    ).toBeNull();
    expect(
      getTodayLimitWarningMessage({
        beforeCount: 6,
        afterCount: 6,
        todayLimit: 5,
      }),
    ).toBeNull();
    expect(
      getTodayLimitWarningMessage({
        beforeCount: 5,
        afterCount: 6,
        todayLimit: 5,
      }),
    ).toBe("Today limit reached (6 / 5 active)");
  });

  it("formats Daily capacity warning when meetings increase to reach or exceed capacity", () => {
    expect(
      getDailyCapacityWarningMessage({
        beforeMeetingMinutes: 120,
        afterMeetingMinutes: 180,
        dailyCapacityHours: 0,
      }),
    ).toBeNull();
    expect(
      getDailyCapacityWarningMessage({
        beforeMeetingMinutes: 60,
        afterMeetingMinutes: 119,
        dailyCapacityHours: 2,
      }),
    ).toBeNull();
    expect(
      getDailyCapacityWarningMessage({
        beforeMeetingMinutes: 120,
        afterMeetingMinutes: 120,
        dailyCapacityHours: 2,
      }),
    ).toBeNull();
    expect(
      getDailyCapacityWarningMessage({
        beforeMeetingMinutes: 60,
        afterMeetingMinutes: 120,
        dailyCapacityHours: 2,
      }),
    ).toBe("Daily capacity reached (2h / 2h)");
    expect(
      getDailyCapacityWarningMessage({
        beforeMeetingMinutes: 120,
        afterMeetingMinutes: 150,
        dailyCapacityHours: 2,
      }),
    ).toBe("Daily capacity exceeded (2h 30m / 2h)");
  });
});

describe("useUiStore todayLimit and dailyCapacityHours", () => {
  beforeEach(() => {
    useUiStore.setState({ todayLimit: 0, dailyCapacityHours: 0 });
  });

  it("defaults todayLimit to 0 and clamps negative/NaN values to 0", () => {
    const store = useUiStore.getState();
    expect(store.todayLimit).toBe(0);

    store.setTodayLimit(5);
    expect(useUiStore.getState().todayLimit).toBe(5);

    store.setTodayLimit(-3);
    expect(useUiStore.getState().todayLimit).toBe(0);

    store.setTodayLimit(12);
    expect(useUiStore.getState().todayLimit).toBe(12);

    store.setTodayLimit(Number.NaN);
    expect(useUiStore.getState().todayLimit).toBe(0);
  });

  it("defaults dailyCapacityHours to 0 and clamps values to 0–24", () => {
    const store = useUiStore.getState();
    expect(store.dailyCapacityHours).toBe(0);

    store.setDailyCapacityHours(8);
    expect(useUiStore.getState().dailyCapacityHours).toBe(8);

    store.setDailyCapacityHours(-5);
    expect(useUiStore.getState().dailyCapacityHours).toBe(0);

    store.setDailyCapacityHours(30);
    expect(useUiStore.getState().dailyCapacityHours).toBe(24);

    store.setDailyCapacityHours(Number.NaN);
    expect(useUiStore.getState().dailyCapacityHours).toBe(0);
  });
});
