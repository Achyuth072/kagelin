import { describe, it, expect } from "vitest";
import {
  layoutDayRange,
  layoutAllDayRange,
  getMaxVisibleColumns,
  partitionOverflowEvents,
  MIN_EVENT_WIDTH_PX,
} from "@/lib/calendar/engine";
import { toCalendarEventUI } from "@/lib/types/calendar-event";
import type { CalendarEvent as DbCalendarEvent } from "@/lib/types/calendar-event";
import { HOUR_HEIGHT } from "@/lib/calendar/grid-constants";
import type { CalendarEvent } from "@/lib/calendar/types";

const DAY_PX = 24 * HOUR_HEIGHT;

function makeEvent(
  id: string,
  start: Date,
  end: Date,
  overrides: Partial<CalendarEvent> = {},
): CalendarEvent {
  return {
    id,
    title: `Event ${id}`,
    start,
    end,
    allDay: false,
    color: "#3b82f6",
    ...overrides,
  };
}

function local(year: number, month: number, day: number, hour = 0, min = 0) {
  return new Date(year, month - 1, day, hour, min, 0, 0);
}

describe("layoutDayRange — proportional timeline & overlap columns", () => {
  it("positions timed events proportionally from exact start to end", () => {
    const day = local(2026, 6, 10);
    const ev = makeEvent(
      "a",
      local(2026, 6, 10, 9, 30),
      local(2026, 6, 10, 12, 30),
    );

    const [col] = layoutDayRange([ev], [day]);
    expect(col.events).toHaveLength(1);

    const [placed] = col.events;
    // 9:30 = 570 min; 3h = 180 min
    expect((placed.top / 100) * DAY_PX).toBeCloseTo(9.5 * HOUR_HEIGHT, 2);
    expect((placed.height / 100) * DAY_PX).toBeCloseTo(3 * HOUR_HEIGHT, 2);
    expect(placed.left).toBe(0);
    expect(placed.width).toBe(100);
  });

  it("enforces a 24px minimum visual height for short or zero-duration events", () => {
    const day = local(2026, 6, 10);
    const shortEv = makeEvent(
      "s",
      local(2026, 6, 10, 10, 0),
      local(2026, 6, 10, 10, 5),
    );
    const zeroEv = makeEvent(
      "z",
      local(2026, 6, 10, 14, 0),
      local(2026, 6, 10, 14, 0),
    );

    const [col] = layoutDayRange([shortEv, zeroEv], [day]);
    expect(col.events).toHaveLength(2);

    for (const placed of col.events) {
      expect((placed.height / 100) * DAY_PX).toBeCloseTo(24, 2);
    }
    expect((col.events[0].top / 100) * DAY_PX).toBeCloseTo(10 * HOUR_HEIGHT, 2);
    expect((col.events[1].top / 100) * DAY_PX).toBeCloseTo(14 * HOUR_HEIGHT, 2);
  });

  it("lays out same-hour and cross-hour overlapping events side by side without shifting start times", () => {
    const day = local(2026, 6, 10);
    const a = makeEvent(
      "a",
      local(2026, 6, 10, 9, 0),
      local(2026, 6, 10, 11, 0),
    );
    const b = makeEvent(
      "b",
      local(2026, 6, 10, 9, 30),
      local(2026, 6, 10, 10, 30),
    );
    const c = makeEvent(
      "c",
      local(2026, 6, 10, 10, 15),
      local(2026, 6, 10, 11, 30),
    );

    const [col] = layoutDayRange([a, b, c], [day]);
    expect(col.events).toHaveLength(3);

    const byId = Object.fromEntries(col.events.map((e) => [e.id, e]));

    // Exact start times preserved (never shifted downward).
    expect((byId.a.top / 100) * DAY_PX).toBeCloseTo(9 * HOUR_HEIGHT, 2);
    expect((byId.b.top / 100) * DAY_PX).toBeCloseTo(9.5 * HOUR_HEIGHT, 2);
    expect((byId.c.top / 100) * DAY_PX).toBeCloseTo(10.25 * HOUR_HEIGHT, 2);

    // All three share the same connected overlap cluster and get 3 columns.
    expect(byId.a.columnSpan).toBe(3);
    expect(byId.b.columnSpan).toBe(3);
    expect(byId.c.columnSpan).toBe(3);

    // Distinct non-overlapping columns.
    const cols = new Set([byId.a.column, byId.b.column, byId.c.column]);
    expect(cols.size).toBe(3);
    for (const placed of col.events) {
      expect(placed.width).toBeCloseTo(100 / 3, 2);
      expect(placed.left).toBeCloseTo((placed.column * 100) / 3, 2);
    }
  });

  it("reuses freed columns for non-overlapping events within the same cluster", () => {
    const day = local(2026, 6, 10);
    const a = makeEvent(
      "a",
      local(2026, 6, 10, 9, 0),
      local(2026, 6, 10, 11, 0),
    );
    const b = makeEvent(
      "b",
      local(2026, 6, 10, 9, 0),
      local(2026, 6, 10, 9, 45),
    );
    const c = makeEvent(
      "c",
      local(2026, 6, 10, 10, 0),
      local(2026, 6, 10, 10, 45),
    );

    const [col] = layoutDayRange([a, b, c], [day]);
    const byId = Object.fromEntries(col.events.map((e) => [e.id, e]));

    // Only 2 columns needed because c starts after b ends.
    expect(byId.a.columnSpan).toBe(2);
    expect(byId.b.column).toBe(byId.c.column);
    expect(byId.a.column).not.toBe(byId.b.column);
    expect(byId.a.width).toBeCloseTo(50, 2);
  });

  it("renders multi-day timed events on every intermediate day clipped to [00:00, 24:00]", () => {
    const days = [local(2026, 6, 10), local(2026, 6, 11), local(2026, 6, 12)];
    const multi = makeEvent(
      "m",
      local(2026, 6, 10, 22, 0),
      local(2026, 6, 12, 9, 0),
    );

    const cols = layoutDayRange([multi], days);
    expect(cols).toHaveLength(3);

    // Day 1: 22:00 -> 24:00 (2h)
    expect(cols[0].events).toHaveLength(1);
    expect((cols[0].events[0].top / 100) * DAY_PX).toBeCloseTo(
      22 * HOUR_HEIGHT,
      2,
    );
    expect((cols[0].events[0].height / 100) * DAY_PX).toBeCloseTo(
      2 * HOUR_HEIGHT,
      2,
    );

    // Day 2 (intermediate): 00:00 -> 24:00 (24h)
    expect(cols[1].events).toHaveLength(1);
    expect(cols[1].events[0].top).toBeCloseTo(0, 2);
    expect(cols[1].events[0].height).toBeCloseTo(100, 2);

    // Day 3: 00:00 -> 09:00 (9h)
    expect(cols[2].events).toHaveLength(1);
    expect(cols[2].events[0].top).toBeCloseTo(0, 2);
    expect((cols[2].events[0].height / 100) * DAY_PX).toBeCloseTo(
      9 * HOUR_HEIGHT,
      2,
    );
  });

  it("excludes events ending exactly at midnight from the following day", () => {
    const days = [local(2026, 6, 10), local(2026, 6, 11)];
    const ev = makeEvent(
      "midnight",
      local(2026, 6, 10, 23, 0),
      local(2026, 6, 11, 0, 0),
    );

    const cols = layoutDayRange([ev], days);
    expect(cols[0].events).toHaveLength(1);
    expect((cols[0].events[0].height / 100) * DAY_PX).toBeCloseTo(
      HOUR_HEIGHT,
      2,
    );
    expect(cols[1].events).toHaveLength(0);
  });

  it("excludes all-day events from the timed grid", () => {
    const day = local(2026, 6, 10);
    const allDay = makeEvent(
      "ad",
      local(2026, 6, 10, 0, 0),
      new Date(2026, 5, 10, 23, 59, 59, 999),
      { allDay: true },
    );

    const [col] = layoutDayRange([allDay], [day]);
    expect(col.events).toHaveLength(0);
  });
});

describe("layoutAllDayRange — multi-day all-day spans", () => {
  it("spans multi-day all-day events across every visible intermediate day and packs rows", () => {
    const days = [
      local(2026, 6, 10),
      local(2026, 6, 11),
      local(2026, 6, 12),
      local(2026, 6, 13),
    ];
    const trip = makeEvent(
      "trip",
      local(2026, 6, 10, 0, 0),
      new Date(2026, 5, 12, 23, 59, 59, 999),
      { allDay: true, title: "Trip" },
    );
    const single = makeEvent(
      "single",
      local(2026, 6, 13, 0, 0),
      new Date(2026, 5, 13, 23, 59, 59, 999),
      { allDay: true, title: "Meeting" },
    );
    const overlap = makeEvent(
      "overlap",
      local(2026, 6, 11, 0, 0),
      new Date(2026, 5, 11, 23, 59, 59, 999),
      { allDay: true, title: "Holiday" },
    );

    const { bars, rowCount } = layoutAllDayRange([trip, single, overlap], days);
    expect(rowCount).toBe(2);
    const byId = Object.fromEntries(bars.map((b) => [b.event.id, b]));
    expect(byId.trip).toMatchObject({ startIndex: 0, endIndex: 2, row: 0 });
    expect(byId.single).toMatchObject({ startIndex: 3, endIndex: 3, row: 0 });
    expect(byId.overlap).toMatchObject({ startIndex: 1, endIndex: 1, row: 1 });
  });
});

describe("toCalendarEventUI — all-day local date normalization", () => {
  function makeDbEvent(
    overrides: Partial<DbCalendarEvent> = {},
  ): DbCalendarEvent {
    return {
      id: "evt-1",
      user_id: "user-1",
      title: "Google All-Day",
      description: null,
      location: null,
      start_time: "2026-06-06T00:00:00Z",
      end_time: "2026-06-08T23:59:59Z",
      all_day: true,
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
      created_at: "2026-05-01T00:00:00Z",
      updated_at: "2026-05-01T00:00:00Z",
      ...overrides,
    };
  }

  it("parses UTC-midnight all-day events onto exact local YYYY-MM-DD calendar dates", () => {
    const ui = toCalendarEventUI(makeDbEvent());
    expect(ui.start.getFullYear()).toBe(2026);
    expect(ui.start.getMonth()).toBe(5); // June (0-indexed)
    expect(ui.start.getDate()).toBe(6);
    expect(ui.start.getHours()).toBe(0);
    expect(ui.start.getMinutes()).toBe(0);

    expect(ui.end.getFullYear()).toBe(2026);
    expect(ui.end.getMonth()).toBe(5);
    expect(ui.end.getDate()).toBe(8);
    expect(ui.end.getHours()).toBe(23);
    expect(ui.end.getMinutes()).toBe(59);
  });

  it("keeps timed events parsed as exact instants", () => {
    const iso = "2026-06-06T14:30:00Z";
    const ui = toCalendarEventUI(
      makeDbEvent({
        all_day: false,
        start_time: iso,
        end_time: "2026-06-06T15:30:00Z",
      }),
    );
    expect(ui.start.toISOString()).toBe(new Date(iso).toISOString());
  });
});

describe("partitionOverflowEvents — hybrid mobile overlap layout", () => {
  it("computes max visible columns from MIN_EVENT_WIDTH_PX", () => {
    expect(getMaxVisibleColumns(undefined)).toBeNull();
    expect(getMaxVisibleColumns(0)).toBeNull();
    expect(getMaxVisibleColumns(104)).toBe(1);
    expect(getMaxVisibleColumns(MIN_EVENT_WIDTH_PX * 2)).toBe(2);
    expect(getMaxVisibleColumns(312)).toBe(5);
  });

  it("keeps all events side-by-side when column width allows", () => {
    const day = local(2026, 6, 10);
    const events = [
      makeEvent("a", local(2026, 6, 10, 9, 0), local(2026, 6, 10, 10, 0)),
      makeEvent("b", local(2026, 6, 10, 9, 0), local(2026, 6, 10, 10, 0)),
    ];
    const [col] = layoutDayRange(events, [day]);
    const result = partitionOverflowEvents(col.events, 180);
    expect(result.visible).toHaveLength(2);
    expect(result.overflowClusters).toHaveLength(0);
    expect(result.visible[0].width).toBeCloseTo(50, 2);
  });

  it("widens primary events and clusters hidden overlaps on narrow columns", () => {
    const day = local(2026, 6, 10);
    const events = [
      makeEvent("a", local(2026, 6, 10, 9, 0), local(2026, 6, 10, 11, 0)),
      makeEvent("b", local(2026, 6, 10, 9, 0), local(2026, 6, 10, 10, 0)),
      makeEvent("c", local(2026, 6, 10, 9, 30), local(2026, 6, 10, 10, 30)),
    ];
    const [col] = layoutDayRange(events, [day]);
    const result = partitionOverflowEvents(col.events, 104);

    expect(result.visible).toHaveLength(1);
    expect(result.visible[0].id).toBe("a");
    expect(result.visible[0].left).toBe(0);
    expect(result.visible[0].width).toBe(100);

    expect(result.overflowClusters).toHaveLength(1);
    expect(result.overflowClusters[0].events.map((e) => e.id)).toEqual([
      "b",
      "c",
    ]);
  });

  it("separates non-overlapping overflow windows into distinct +N badges", () => {
    const day = local(2026, 6, 10);
    const events = [
      makeEvent("a", local(2026, 6, 10, 9, 0), local(2026, 6, 10, 12, 0)),
      makeEvent("b", local(2026, 6, 10, 9, 0), local(2026, 6, 10, 10, 0)),
      makeEvent("c", local(2026, 6, 10, 11, 0), local(2026, 6, 10, 12, 0)),
    ];
    const [col] = layoutDayRange(events, [day]);
    const result = partitionOverflowEvents(col.events, 104);

    expect(result.visible).toHaveLength(1);
    expect(result.overflowClusters).toHaveLength(2);
    expect(result.overflowClusters.map((cl) => cl.events.length)).toEqual([
      1, 1,
    ]);
  });
});
