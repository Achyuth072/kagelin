"use client";

import { useEffect, useMemo, useRef } from "react";
import { format } from "date-fns";
import { useSwipe } from "@/lib/hooks/useSwipe";
import { useWindowGeometry } from "@/lib/hooks/useWindowGeometry";
import { useCalendarStore } from "@/lib/calendar/store";
import { cn } from "@/lib/utils";
import { getDayRange, layoutDayRange } from "@/lib/calendar/engine";
import { scrollTopForNow } from "@/lib/calendar/grid-constants";
import type { CalendarEvent } from "@/lib/calendar/types";
import { TimeGutter } from "./TimeGutter";
import { DayColumn } from "./DayColumn";
import { AllDayStrip } from "./AllDayStrip";
import type { TimeblockDragPreview } from "./CalendarClient";

interface TimeGridProps {
  startDate: Date;
  daysToShow: number | "auto";
  events: CalendarEvent[];
  dragPreview?: TimeblockDragPreview | null;
  savedDailyNoteDates?: ReadonlySet<string>;
  onDateNumberClick?: (date: Date) => void;
  onDailyNoteClick?: (date: Date) => void;
  onEventClick?: (event: CalendarEvent) => void;
  className?: string;
  "data-testid"?: string;
}

export function TimeGrid({
  startDate,
  daysToShow,
  events,
  dragPreview,
  savedDailyNoteDates,
  onDateNumberClick,
  onDailyNoteClick,
  onEventClick,
  className,
  "data-testid": testId,
}: TimeGridProps) {
  const { next, prev, todayNonce } = useCalendarStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const isAuto = daysToShow === "auto";
  const { visibleDays, colWidth: columnWidth } = useWindowGeometry(
    containerRef,
    gutterRef,
    { fixedDays: isAuto ? undefined : daysToShow },
  );
  const numDays = isAuto ? visibleDays : daysToShow;
  const overrideDays = isAuto ? numDays : undefined;

  const swipeHandlers = useSwipe({
    onSwipeLeft: () => next(overrideDays),
    onSwipeRight: () => prev(overrideDays),
  });

  const dates = useMemo(
    () => getDayRange(startDate, numDays),
    [startDate, numDays],
  );
  const columns = useMemo(() => layoutDayRange(events, dates), [events, dates]);
  const allDayEvents = useMemo(() => events.filter((e) => e.allDay), [events]);

  const gridTemplateColumns = `repeat(${numDays}, 1fr)`;

  const scrollRef = useRef<HTMLDivElement>(null);

  // Duplicated in MobileWeekGrid.tsx — a shared hook trips the compiler's mutation check.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = scrollTopForNow(el.clientHeight);
  }, [todayNonce]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Calendar timeline"
      {...swipeHandlers}
      data-testid={testId || "time-grid"}
      className={cn("h-full flex flex-col", className)}
    >
      <AllDayStrip
        days={dates}
        events={allDayEvents}
        onEventClick={onEventClick}
      />
      <div
        ref={scrollRef}
        className={cn(
          "flex flex-1 min-h-0 overflow-auto bg-background custom-scrollbar",
          "touch-pan-y overscroll-contain",
        )}
      >
        <TimeGutter ref={gutterRef} />
        <div
          className="flex-1 grid divide-x divide-border/40 h-fit"
          style={{ gridTemplateColumns }}
        >
          {columns.map((column) => {
            const columnDateKey = format(column.date, "yyyy-MM-dd");
            const columnDragPreview =
              dragPreview && dragPreview.dateKey === columnDateKey
                ? dragPreview
                : null;
            return (
              <DayColumn
                key={column.date.toString()}
                column={column}
                columnWidth={columnWidth}
                dragPreview={columnDragPreview}
                className="min-w-0"
                hasDailyNote={Boolean(savedDailyNoteDates?.has(columnDateKey))}
                onDateNumberClick={onDateNumberClick}
                onDailyNoteClick={onDailyNoteClick}
                onEventClick={onEventClick}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
