"use client";

import { format, isSameDay } from "date-fns";
import { useDroppable } from "@dnd-kit/core";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { BookOpen, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  HOUR_HEIGHT,
  HEADER_HEIGHT,
  hours,
} from "@/lib/calendar/grid-constants";
import { partitionOverflowEvents } from "@/lib/calendar/engine";
import type {
  CalendarEvent,
  DayColumn as DayColumnData,
} from "@/lib/calendar/types";
import { CurrentTimeIndicator } from "./CurrentTimeIndicator";
import { EventOverflowPopover } from "./EventOverflowPopover";
import { ReadableText } from "@/components/encryption/ReadableText";
import {
  getCalendarEventChipStyle,
  isHabitBlockDone,
} from "./calendar-event-chip";

interface DayColumnProps {
  column: DayColumnData;
  columnWidth?: number;
  dragPreview?: {
    topPx: number;
    timeLabel: string;
    taskTitle: string;
  } | null;
  className?: string;
  style?: React.CSSProperties;
  hasDailyNote?: boolean;
  onDateNumberClick?: (date: Date) => void;
  onDailyNoteClick?: (date: Date) => void;
  onEventClick?: (event: CalendarEvent) => void;
}

export function DayColumn({
  column,
  columnWidth,
  dragPreview,
  className,
  style,
  hasDailyNote = false,
  onDateNumberClick,
  onDailyNoteClick,
  onEventClick,
}: DayColumnProps) {
  const { formatTime } = useTimeFormat();
  const isToday = isSameDay(column.date, new Date());
  const dateKey = format(column.date, "yyyy-MM-dd");
  const { visible: visibleEvents, overflowClusters } = partitionOverflowEvents(
    column.events,
    columnWidth,
  );
  const droppableId = `day-column:${dateKey}`;
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: droppableId,
    data: { type: "day-column", date: column.date },
  });

  return (
    <div
      data-testid="day-column"
      data-date={dateKey}
      data-today={isToday}
      className={cn("relative", isToday && "bg-brand/[0.09]", className)}
      style={style}
    >
      <div
        className="sticky top-0 z-40 bg-background border-b border-border flex flex-col items-center justify-center gap-1"
        style={{ height: `${HEADER_HEIGHT}px` }}
      >
        <div
          className={cn(
            "text-[10px] md:text-xs uppercase tracking-wider",
            isToday
              ? "text-brand-text font-bold"
              : "text-muted-foreground font-medium",
          )}
        >
          {format(column.date, "EEE")}
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDateNumberClick?.(column.date);
          }}
          className={cn(
            "text-lg md:text-xl font-mono tabular-nums font-bold inline-flex items-center justify-center transition-colors duration-150",
            "hover:bg-brand/10 rounded-lg w-9 h-9 md:w-11 md:h-11",
            isToday && "bg-brand text-white shadow-sm hover:bg-brand/90",
          )}
        >
          {format(column.date, "d")}
        </button>
        {onDailyNoteClick && (
          <button
            type="button"
            data-calendar-item="true"
            data-testid={`daily-note-trigger-${dateKey}`}
            data-daily-note-saved={hasDailyNote ? "true" : "false"}
            aria-label={
              hasDailyNote
                ? `Open daily note for ${dateKey}`
                : `Add daily note for ${dateKey}`
            }
            title={hasDailyNote ? "Open daily note" : "Add daily note"}
            onClick={(e) => {
              e.stopPropagation();
              onDailyNoteClick(column.date);
            }}
            className="absolute top-1 right-0.5 md:top-1.5 md:right-1.5 inline-flex h-6 w-6 md:h-7 md:w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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

      <div
        ref={setDropRef}
        data-testid="day-column-dropzone"
        className={cn(
          "relative transition-colors",
          isOver && "bg-brand/[0.06] ring-1 ring-inset ring-brand/30",
        )}
      >
        {hours.map((hour) => (
          <div
            key={hour}
            className="border-t border-border"
            style={{ height: `${HOUR_HEIGHT}px` }}
          />
        ))}
        {dragPreview && (
          <div
            data-testid="day-column-drag-preview"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-1 z-30 rounded-sm border border-dashed border-brand bg-brand/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-text overflow-hidden"
            style={{
              top: `${dragPreview.topPx}px`,
              height: `${HOUR_HEIGHT / 2}px`,
            }}
          >
            <div className="truncate leading-tight">
              <span className="font-mono tabular-nums">
                {dragPreview.timeLabel}
              </span>{" "}
              · {dragPreview.taskTitle}
            </div>
          </div>
        )}
      </div>

      {isToday && <CurrentTimeIndicator />}

      {visibleEvents.map((event) => {
        const topPx = (event.top / 100) * (24 * HOUR_HEIGHT);
        const heightPx = Math.max(
          (event.height / 100) * (24 * HOUR_HEIGHT),
          24,
        );
        const isTask = event.category === "task";
        const isHabit = event.category === "habit";
        const isHabitDone = isHabitBlockDone(event);
        const timeRangeText = `${formatTime(event.start)} – ${formatTime(event.end)}`;
        const titleText = event.title ?? "";

        return (
          <div
            key={event.id}
            data-calendar-item="true"
            role="button"
            tabIndex={0}
            aria-label={`${timeRangeText}: ${titleText}`}
            className={cn(
              "absolute rounded-sm px-1 md:px-2 py-1 text-[10px] md:text-xs cursor-pointer overflow-hidden flex flex-col gap-0.5",
              "z-10 hover:z-20 border-t border-r border-b border-border hover:border-border-strong active:scale-[0.98] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand text-foreground",
            )}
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
            style={{
              top: `${topPx + HEADER_HEIGHT}px`,
              height: `${heightPx}px`,
              left: `calc(${event.left}% + 1px)`,
              width: `calc(${event.width}% - 2px)`,
              ...getCalendarEventChipStyle({
                color: event.color,
                isTask,
                isHabit,
                borderLeftWidth: 4,
              }),
            }}
          >
            <div
              className={cn(
                "font-bold truncate text-[10px] md:text-[11px] leading-tight text-foreground flex items-center gap-1",
                isHabitDone && "line-through opacity-75",
              )}
            >
              {isHabitDone && (
                <Check className="h-3 w-3 shrink-0" strokeWidth={2.25} />
              )}
              <span className="truncate">
                <ReadableText text={event.title} />
              </span>
            </div>
            {heightPx > 40 && (
              <div className="text-[9px] md:text-[10px] font-mono tabular-nums leading-tight font-medium text-foreground/80 truncate">
                {timeRangeText}
              </div>
            )}
          </div>
        );
      })}

      {overflowClusters.map((cluster) => {
        const topPx = (cluster.top / 100) * (24 * HOUR_HEIGHT);
        return (
          <div
            key={cluster.id}
            data-testid="day-column-overflow-badge"
            className="absolute right-0.5 z-20"
            style={{ top: `${topPx + HEADER_HEIGHT + 2}px` }}
          >
            <EventOverflowPopover
              remainingEvents={cluster.events}
              day={column.date}
              onEventClick={onEventClick}
              compact
              triggerClassName="px-1.5 py-0.5 rounded-sm bg-background/95 border border-border shadow-xs text-[10px] font-bold leading-none text-foreground hover:bg-secondary"
            />
          </div>
        );
      })}
    </div>
  );
}
