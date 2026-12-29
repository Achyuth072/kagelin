"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { layoutAllDayRange } from "@/lib/calendar/engine";
import type { CalendarEvent } from "@/lib/calendar/types";
import { ReadableText } from "@/components/encryption/ReadableText";
import {
  getCalendarEventChipStyle,
  isHabitBlockDone,
} from "./calendar-event-chip";

const MAX_COLLAPSED_ROWS = 2;

interface AllDayStripProps {
  days: Date[];
  events: CalendarEvent[];
  onEventClick?: (event: CalendarEvent) => void;
  /** Fixed pixel width per column (used by MobileWeekGrid horizontal scroller). */
  columnWidth?: number;
  className?: string;
}

export function AllDayStrip({
  days,
  events,
  onEventClick,
  columnWidth,
  className,
}: AllDayStripProps) {
  const [expanded, setExpanded] = useState(false);

  const { bars, rowCount } = useMemo(
    () => layoutAllDayRange(events, days),
    [events, days],
  );

  if (bars.length === 0) return null;

  const hasOverflow = rowCount > MAX_COLLAPSED_ROWS;
  const visibleBars =
    expanded || !hasOverflow
      ? bars
      : bars.filter((bar) => bar.row < MAX_COLLAPSED_ROWS);
  const hiddenCount = bars.length - visibleBars.length;

  const gridStyle: React.CSSProperties = columnWidth
    ? {
        gridTemplateColumns: `repeat(${days.length}, ${columnWidth}px)`,
        width: `${days.length * columnWidth}px`,
      }
    : {
        gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
      };

  return (
    <div
      role="region"
      aria-label="All-day events"
      data-testid="all-day-strip"
      className={cn(
        "flex items-stretch bg-background border-b border-border shrink-0",
        className,
      )}
    >
      <div className="w-12 md:w-16 shrink-0 sticky left-0 z-20 bg-background border-r border-border flex flex-col items-end justify-start pr-2 md:pr-3 pt-1.5 pb-1 gap-1">
        <span className="text-[9px] md:text-[10px] font-mono uppercase tracking-wider text-muted-foreground leading-tight text-right">
          All day
        </span>
      </div>

      <div className="flex-1 min-w-0 py-1">
        <div
          className="grid gap-y-1 gap-x-0.5 px-0.5"
          style={{
            ...gridStyle,
            gridAutoRows: "22px",
          }}
        >
          {visibleBars.map(({ event, startIndex, endIndex, row }) => {
            const isTask = event.category === "task";
            const isHabit = event.category === "habit";
            const isHabitDone = isHabitBlockDone(event);
            const titleText = event.title ?? "";

            return (
              <div
                key={event.id}
                data-all-day-item="true"
                role="button"
                tabIndex={0}
                aria-label={`All day: ${titleText}`}
                className={cn(
                  "rounded-sm px-1.5 py-0.5 text-[10px] md:text-[11px] font-medium cursor-pointer overflow-hidden flex items-center gap-1 min-w-0",
                  "border-t border-r border-b border-border hover:border-border-strong transition-colors",
                  "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand text-foreground",
                  isHabitDone && "line-through opacity-75",
                )}
                style={{
                  gridColumn: `${startIndex + 1} / ${endIndex + 2}`,
                  gridRow: row + 1,
                  ...getCalendarEventChipStyle({
                    color: event.color,
                    isTask,
                    isHabit,
                    borderLeftWidth: 3,
                  }),
                }}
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
              >
                <span className="truncate leading-tight">
                  <ReadableText text={event.title} />
                </span>
              </div>
            );
          })}
        </div>

        {hasOverflow && (
          <div className="px-1 pt-1">
            <button
              type="button"
              aria-expanded={expanded}
              data-testid="all-day-strip-toggle"
              onClick={() => setExpanded((prev) => !prev)}
              className="relative before:absolute before:-inset-y-2 before:inset-x-0 md:before:hidden inline-flex items-center gap-1 text-[10px] md:text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors rounded-sm px-1 py-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {expanded ? (
                <>
                  <ChevronUp className="h-3 w-3" strokeWidth={2.25} />
                  <span>Show less</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" strokeWidth={2.25} />
                  <span className="font-mono tabular-nums">
                    +{hiddenCount} more
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
