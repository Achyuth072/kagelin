// Pure event-positioning/overlap layout; see docs/CALENDAR.md for the architecture.

import { startOfDay, endOfDay, max, min, addDays } from "date-fns";
import { HOUR_HEIGHT } from "./grid-constants";
import type { CalendarEvent, PositionedEvent, DayColumn } from "./types";

const MINUTES_PER_DAY = 1440;
const MIN_EVENT_HEIGHT_PX = 24;
const MIN_EVENT_MINUTES = (MIN_EVENT_HEIGHT_PX / HOUR_HEIGHT) * 60;

export interface PositionedAllDayEvent {
  event: CalendarEvent;
  startIndex: number;
  endIndex: number; // inclusive index in days[]
  row: number;
}

export const MIN_EVENT_WIDTH_PX = 56;

export interface OverflowCluster {
  id: string;
  top: number; // % of day height (0-100)
  events: PositionedEvent[];
}

export function getMaxVisibleColumns(
  columnWidthPx: number | null | undefined,
): number | null {
  if (columnWidthPx == null || columnWidthPx <= 0) return null;
  return Math.max(1, Math.floor(columnWidthPx / MIN_EVENT_WIDTH_PX));
}

export function partitionOverflowEvents(
  events: PositionedEvent[],
  columnWidthPx: number | null | undefined,
): { visible: PositionedEvent[]; overflowClusters: OverflowCluster[] } {
  const maxCols = getMaxVisibleColumns(columnWidthPx);
  if (maxCols === null) {
    return { visible: events, overflowClusters: [] };
  }

  const visible: PositionedEvent[] = [];
  const hidden: PositionedEvent[] = [];

  for (const event of events) {
    if (event.columnSpan <= maxCols) {
      visible.push(event);
    } else if (event.column < maxCols) {
      const width = 100 / maxCols;
      visible.push({
        ...event,
        left: event.column * width,
        width,
        columnSpan: maxCols,
      });
    } else {
      hidden.push(event);
    }
  }

  if (hidden.length === 0) {
    return { visible, overflowClusters: [] };
  }

  const sortedHidden = [...hidden].sort((a, b) => {
    if (a.top !== b.top) return a.top - b.top;
    return a.id.localeCompare(b.id);
  });

  const overflowClusters: OverflowCluster[] = [];
  let current: PositionedEvent[] = [];
  let clusterEnd = -1;

  const flush = () => {
    if (current.length === 0) return;
    overflowClusters.push({
      id: current.map((e) => e.id).join(":"),
      top: current[0].top,
      events: current,
    });
    current = [];
    clusterEnd = -1;
  };

  for (const event of sortedHidden) {
    if (current.length > 0 && event.top >= clusterEnd) {
      flush();
    }
    current.push(event);
    clusterEnd = Math.max(clusterEnd, event.top + event.height);
  }
  flush();

  return { visible, overflowClusters };
}

function eventSpansDay(
  event: CalendarEvent,
  dayStart: Date,
  dayEnd: Date,
): boolean {
  const startMs = event.start.getTime();
  const endMs = event.end.getTime();
  if (startMs > dayEnd.getTime() || endMs < dayStart.getTime()) return false;
  // Timed events ending exactly at midnight belong only to the preceding day.
  if (
    !event.allDay &&
    endMs === dayStart.getTime() &&
    startMs < dayStart.getTime()
  ) {
    return false;
  }
  return true;
}

function clampToDay(event: CalendarEvent, dayStart: Date, dayEnd: Date) {
  const clampedStart = max([event.start, dayStart]);
  const clampedEnd = min([event.end, dayEnd]);
  const rawStartMin = (clampedStart.getTime() - dayStart.getTime()) / 60_000;
  const rawEndMin =
    clampedEnd.getTime() >= dayEnd.getTime()
      ? MINUTES_PER_DAY
      : (clampedEnd.getTime() - dayStart.getTime()) / 60_000;
  const startMin = Math.max(0, Math.min(MINUTES_PER_DAY, rawStartMin));
  const endMin = Math.max(startMin, Math.min(MINUTES_PER_DAY, rawEndMin));
  const visualEndMin = Math.min(
    MINUTES_PER_DAY,
    Math.max(endMin, startMin + MIN_EVENT_MINUTES),
  );

  return {
    event: {
      ...event,
      start: clampedStart,
      end: clampedEnd,
    },
    startMin,
    endMin,
    visualEndMin,
  };
}

/**
 * Positions timed events proportionally from exact start to end (with a 24px
 * minimum visual height) and assigns non-overlapping side-by-side columns
 * within each connected overlap cluster.
 */
function layoutDayEvents(
  events: CalendarEvent[],
  day: Date,
): PositionedEvent[] {
  const dayStart = startOfDay(day);
  const dayEnd = endOfDay(day);

  const items = events
    .filter((e) => !e.allDay && eventSpansDay(e, dayStart, dayEnd))
    .map((e) => clampToDay(e, dayStart, dayEnd))
    .sort((a, b) => {
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      if (a.visualEndMin !== b.visualEndMin) {
        return b.visualEndMin - a.visualEndMin;
      }
      return a.event.id.localeCompare(b.event.id);
    });

  if (items.length === 0) return [];

  const positioned: PositionedEvent[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const columnEnds: number[] = [];
    const assigned = cluster.map((item) => {
      let col = columnEnds.findIndex((end) => end <= item.startMin);
      if (col === -1) {
        col = columnEnds.length;
        columnEnds.push(item.visualEndMin);
      } else {
        columnEnds[col] = item.visualEndMin;
      }
      return { item, col };
    });

    const totalColumns = columnEnds.length;
    const width = 100 / totalColumns;

    for (const { item, col } of assigned) {
      const durationMin = Math.max(
        item.endMin - item.startMin,
        MIN_EVENT_MINUTES,
      );
      positioned.push({
        ...item.event,
        top: (item.startMin / MINUTES_PER_DAY) * 100,
        height: (durationMin / MINUTES_PER_DAY) * 100,
        left: col * width,
        width,
        column: col,
        columnSpan: totalColumns,
      });
    }

    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.visualEndMin);
  }
  flushCluster();

  return positioned;
}

export function getDayRange(start: Date, days: number): Date[] {
  return Array.from({ length: days }).map((_, i) => addDays(start, i));
}

/** Layout for the Week / 3-Day / 4-Day views, one column per day. */
export function layoutDayRange(
  events: CalendarEvent[],
  days: Date[],
): DayColumn[] {
  return days.map((day) => ({
    date: day,
    events: layoutDayEvents(events, day),
  }));
}

/**
 * Packs all-day events overlapping `days` into horizontal spanning rows so
 * non-overlapping bars share a track.
 */
export function layoutAllDayRange(
  events: CalendarEvent[],
  days: Date[],
): { bars: PositionedAllDayEvent[]; rowCount: number } {
  if (days.length === 0) return { bars: [], rowCount: 0 };

  const rangeStart = startOfDay(days[0]);
  const rangeEnd = endOfDay(days[days.length - 1]);

  const spans = events
    .filter(
      (e) =>
        e.allDay &&
        e.start.getTime() <= rangeEnd.getTime() &&
        e.end.getTime() >= rangeStart.getTime(),
    )
    .map((event) => {
      let startIndex = -1;
      let endIndex = -1;
      for (let i = 0; i < days.length; i++) {
        if (eventSpansDay(event, startOfDay(days[i]), endOfDay(days[i]))) {
          if (startIndex === -1) startIndex = i;
          endIndex = i;
        }
      }
      return { event, startIndex, endIndex };
    })
    .filter((s) => s.startIndex !== -1)
    .sort((a, b) => {
      if (a.startIndex !== b.startIndex) return a.startIndex - b.startIndex;
      const lenA = a.endIndex - a.startIndex;
      const lenB = b.endIndex - b.startIndex;
      if (lenA !== lenB) return lenB - lenA;
      return (a.event.title ?? "").localeCompare(b.event.title ?? "");
    });

  const rowEnds: number[] = [];
  const bars: PositionedAllDayEvent[] = [];

  for (const span of spans) {
    let row = rowEnds.findIndex((endIdx) => endIdx < span.startIndex);
    if (row === -1) {
      row = rowEnds.length;
      rowEnds.push(span.endIndex);
    } else {
      rowEnds[row] = span.endIndex;
    }
    bars.push({ ...span, row });
  }

  return { bars, rowCount: rowEnds.length };
}
