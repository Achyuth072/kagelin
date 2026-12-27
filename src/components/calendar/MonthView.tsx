"use client";

import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
  isSameMonth,
  isToday,
} from "date-fns";
import { useMemo, memo } from "react";
import { BookOpen, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CalendarEvent } from "@/lib/calendar/types";
import {
  getCalendarEventChipStyle,
  isHabitBlockDone,
} from "./calendar-event-chip";
import { EventOverflowPopover } from "./EventOverflowPopover";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useSwipe } from "@/lib/hooks/useSwipe";
import { useCalendarStore } from "@/lib/calendar/store";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import {
  ReadableText,
  UNREADABLE_LABEL,
} from "@/components/encryption/ReadableText";

interface MonthViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  savedDailyNoteDates?: ReadonlySet<string>;
  onDateClick?: (date: Date) => void;
  onDateNumberClick?: (date: Date) => void;
  onDailyNoteClick?: (date: Date) => void;
  onEventClick?: (event: CalendarEvent) => void;
  className?: string;
  "data-testid"?: string;
}

interface MonthDayCellProps {
  day: Date;
  dayKey: string;
  dayEvents: CalendarEvent[];
  isCurrentMonth: boolean;
  isCurrentDay: boolean;
  isCompact?: boolean;
  hasDailyNote?: boolean;
  onDateClick?: (date: Date) => void;
  onDateNumberClick?: (date: Date) => void;
  onDailyNoteClick?: (date: Date) => void;
  onEventClick?: (event: CalendarEvent) => void;
}

const MonthDayCell = memo(
  ({
    day,
    dayKey,
    dayEvents,
    isCurrentMonth,
    isCurrentDay,
    isCompact,
    hasDailyNote = false,
    onDateClick,
    onDateNumberClick,
    onDailyNoteClick,
    onEventClick,
  }: MonthDayCellProps) => {
    const isMobile = useIsMobile();
    const { formatTime } = useTimeFormat();
    // Dynamic limit based on available vertical space
    const maxLimit = isMobile ? (isCompact ? 2 : 3) : isCompact ? 3 : 4;

    // Ensure total items (events + overflow label) does not exceed maxLimit
    const maxVisible = dayEvents.length > maxLimit ? maxLimit - 1 : maxLimit;

    const visibleEvents = dayEvents.slice(0, maxVisible);
    const remainingCount = dayEvents.length - maxVisible;

    return (
      <div
        role="gridcell"
        tabIndex={0}
        aria-label={format(day, "EEEE, MMMM d, yyyy")}
        aria-selected={isCurrentDay}
        onClick={() => onDateClick?.(day)}
        onKeyDown={(e) => {
          if (
            e.target === e.currentTarget &&
            (e.key === "Enter" || e.key === " ")
          ) {
            e.preventDefault();
            onDateClick?.(day);
          }
        }}
        className={cn(
          "relative p-0.5 pb-0.5 md:p-2 md:pb-1 flex flex-col h-full min-h-16 md:min-h-21",
          "cursor-pointer transition-colors overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:z-20",
          isCompact && "p-0.5 md:p-1 md:pb-0.5",
          !isCurrentMonth && "bg-secondary/50",
          isCurrentDay ? "bg-brand/10" : "hover:bg-accent/30",
        )}
      >
        {/* Date number */}
        <div className="flex items-center justify-between mb-1 md:mb-1.5 shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDateNumberClick?.(day);
            }}
            className={cn(
              "text-xs md:text-sm font-mono tabular-nums font-bold transition-colors duration-150 hover:bg-brand/10",
              "w-6 h-6 md:w-8 md:h-8 flex items-center justify-center rounded-lg",
              isCompact && "w-5 h-5 md:w-6 md:h-6 text-[10px] md:text-xs",
              isCurrentDay && "bg-brand text-white shadow-sm hover:bg-brand/90",
              !isCurrentMonth && "text-muted-foreground",
            )}
          >
            {format(day, "d")}
          </button>
          {onDailyNoteClick && (
            <button
              type="button"
              data-calendar-item="true"
              data-testid={`daily-note-trigger-${dayKey}`}
              data-daily-note-saved={hasDailyNote ? "true" : "false"}
              aria-label={
                hasDailyNote
                  ? `Open daily note for ${dayKey}`
                  : `Add daily note for ${dayKey}`
              }
              title={hasDailyNote ? "Open daily note" : "Add daily note"}
              onClick={(e) => {
                e.stopPropagation();
                onDailyNoteClick(day);
              }}
              className="relative inline-flex h-6 w-6 md:h-7 md:w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <BookOpen
                aria-hidden="true"
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  hasDailyNote && "text-brand-text",
                )}
                strokeWidth={2.25}
              />
              {hasDailyNote && (
                <span
                  data-testid="daily-note-saved-dot"
                  aria-hidden="true"
                  className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-brand shrink-0"
                />
              )}
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 relative z-10 flex flex-col">
          <div
            className={cn(
              "space-y-0.5 md:space-y-1 overflow-hidden shrink min-h-0",
              isMobile && "space-y-[1px]",
            )}
          >
            {visibleEvents.map((event) => {
              const isTask = event.category === "task";
              const isHabit = event.category === "habit";
              const isHabitDone = isHabitBlockDone(event);
              const titleText = event.title ?? UNREADABLE_LABEL;
              const timeText = formatTime(event.start);
              return (
                <div
                  key={event.id}
                  data-calendar-item="true"
                  role="button"
                  tabIndex={0}
                  aria-label={`${timeText}: ${titleText}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEventClick?.(event);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.stopPropagation();
                      onEventClick?.(event);
                    }
                  }}
                  className={cn(
                    "text-[10px] md:text-[11px] px-1 md:px-2 py-0.5 mx-[1px] md:mx-0 rounded-sm truncate font-semibold leading-tight cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                    "border-t border-r border-b border-border hover:border-border-strong transition-colors text-foreground",
                    isHabitDone && "line-through opacity-75",
                  )}
                  style={getCalendarEventChipStyle({
                    color: event.color,
                    isTask,
                    isHabit,
                    borderLeftWidth: 3,
                  })}
                  title={titleText}
                >
                  {isHabitDone && (
                    <Check
                      className="inline h-2.5 w-2.5 mr-0.5 align-middle"
                      strokeWidth={2.25}
                    />
                  )}
                  <span className="hidden md:inline font-mono tabular-nums text-foreground/80">
                    {timeText}{" "}
                  </span>
                  <ReadableText text={event.title} />
                </div>
              );
            })}
          </div>
          {remainingCount > 0 && (
            <div className={cn("shrink-0", isMobile ? "mt-0.5" : "mt-1")}>
              <EventOverflowPopover
                remainingEvents={dayEvents.slice(maxVisible)}
                day={day}
                onEventClick={onEventClick}
              />
            </div>
          )}
        </div>
      </div>
    );
  },
);

MonthDayCell.displayName = "MonthDayCell";

const MonthView = memo(
  ({
    currentDate,
    events,
    savedDailyNoteDates,
    onDateClick,
    onDateNumberClick,
    onDailyNoteClick,
    onEventClick,
    className,
    "data-testid": testId,
  }: MonthViewProps) => {
    const { next, prev } = useCalendarStore();
    const swipeHandlers = useSwipe({
      onSwipeLeft: () => next(),
      onSwipeRight: () => prev(),
    });

    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const calendarStart = startOfWeek(monthStart);
    const calendarEnd = endOfWeek(monthEnd);

    const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd });
    const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    // Calculate number of weeks (rows) needed
    const numWeeks = Math.ceil(days.length / 7);

    // Memoize event grouping to avoid recalculating on every render
    const eventsByDay = useMemo(() => {
      const map = new Map<string, CalendarEvent[]>();
      events.forEach((event) => {
        const dayKey = format(event.start, "yyyy-MM-dd");
        if (!map.has(dayKey)) {
          map.set(dayKey, []);
        }
        map.get(dayKey)!.push(event);
      });
      return map;
    }, [events]);

    return (
      <div
        data-testid={testId}
        {...swipeHandlers}
        className={cn(
          "h-full flex flex-col overflow-hidden bg-background",
          className,
        )}
      >
        {/* Week day headers */}
        <div role="row" className="grid grid-cols-7 border-b border-border">
          {weekDays.map((day) => (
            <div
              key={day}
              role="columnheader"
              aria-label={day}
              className="p-3 text-center text-[11px] font-bold text-muted-foreground uppercase tracking-widest"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar grid */}
        <div
          role="grid"
          aria-label={format(currentDate, "MMMM yyyy")}
          className={cn(
            "flex-1 min-h-0 grid grid-cols-7 overflow-y-auto divide-x divide-border divide-y divide-border border-b border-r border-border",
          )}
          style={{ gridTemplateRows: `repeat(${numWeeks}, 1fr)` }}
        >
          {days.map((day) => {
            const dayKey = format(day, "yyyy-MM-dd");
            return (
              <MonthDayCell
                key={dayKey}
                day={day}
                dayKey={dayKey}
                dayEvents={eventsByDay.get(dayKey) || []}
                isCurrentMonth={isSameMonth(day, currentDate)}
                isCurrentDay={isToday(day)}
                isCompact={numWeeks === 6}
                hasDailyNote={Boolean(savedDailyNoteDates?.has(dayKey))}
                onDateClick={onDateClick}
                onDateNumberClick={onDateNumberClick}
                onDailyNoteClick={onDailyNoteClick}
                onEventClick={onEventClick}
              />
            );
          })}
        </div>
      </div>
    );
  },
);

MonthView.displayName = "MonthView";

export { MonthView };
