"use client";

import { format, startOfDay, addDays } from "date-fns";
import { useMemo, memo } from "react";
import { cn } from "@/lib/utils";
import type { CalendarEvent } from "@/lib/calendar/types";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { ReadableText } from "@/components/encryption/ReadableText";
import {
  getCalendarEventChipStyle,
  isHabitBlockDone,
} from "./calendar-event-chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { useCalendarStore } from "@/lib/calendar/store";
import { useUiStore } from "@/lib/store/uiStore";
import { useShortcutTips } from "@/lib/hooks/useShortcutTips";
import { CalendarDays, Check, Plus } from "lucide-react";

interface ScheduleViewProps {
  events: CalendarEvent[];
  startDate: Date;
  daysToShow?: number; // How many days ahead to show
  className?: string;
  onEventClick?: (event: CalendarEvent) => void;
}

const ScheduleView = memo(
  ({
    events,
    startDate,
    daysToShow = 30,
    className,
    onEventClick,
  }: ScheduleViewProps) => {
    const { formatTime } = useTimeFormat();
    const density = useUiStore((s) => s.density);
    const isCompact = density === "compact";
    const openCreateEvent = useCalendarStore((s) => s.openCreateEvent);
    const { recordMouseAction } = useShortcutTips();
    const startOfToday = startOfDay(startDate);
    const rangeEndDay = addDays(startOfToday, Math.max(daysToShow - 1, 0));

    // Memoize date range generation
    const dateRange = useMemo(
      () =>
        Array.from({ length: daysToShow }).map((_, i) =>
          addDays(startOfToday, i),
        ),
      [startOfToday, daysToShow],
    );

    // Memoize event grouping by day
    const eventsByDay = useMemo(() => {
      const map = new Map<string, CalendarEvent[]>();
      if (daysToShow <= 0) return map;

      const sorted = [...events].sort(
        (a, b) => a.start.getTime() - b.start.getTime(),
      );

      for (const event of sorted) {
        const eventStartDay = startOfDay(event.start);
        // Subtract 1ms when end > start so events ending at 00:00 don't spill into the next day.
        const eventEndDay =
          event.end && event.end.getTime() > event.start.getTime()
            ? startOfDay(new Date(event.end.getTime() - 1))
            : eventStartDay;

        if (eventEndDay < startOfToday || eventStartDay > rangeEndDay) {
          continue;
        }

        const firstDay =
          eventStartDay > startOfToday ? eventStartDay : startOfToday;
        const lastDay = eventEndDay < rangeEndDay ? eventEndDay : rangeEndDay;

        for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
          const dayKey = format(day, "yyyy-MM-dd");
          let list = map.get(dayKey);
          if (!list) {
            list = [];
            map.set(dayKey, list);
          }
          list.push(event);
        }
      }

      return map;
    }, [events, startOfToday, rangeEndDay, daysToShow]);

    const todayStr = format(new Date(), "yyyy-MM-dd");

    if (eventsByDay.size === 0) {
      return (
        <div className={cn("h-full overflow-auto p-6", className)}>
          <EmptyState
            icon={CalendarDays}
            description="See your events and dated tasks together, day by day."
            action={{
              label: "Add event",
              onClick: () => {
                recordMouseAction("newEvent");
                openCreateEvent();
              },
              icon: Plus,
              shortcut: "E",
            }}
          />
        </div>
      );
    }

    return (
      <section
        aria-label="Schedule agenda"
        className={cn("h-full overflow-auto p-6", className)}
      >
        <div className="max-w-3xl mx-auto space-y-6">
          {dateRange.map((date) => {
            const dayKey = format(date, "yyyy-MM-dd");
            const dayEvents = eventsByDay.get(dayKey) || [];
            const isToday = dayKey === todayStr;

            return (
              <div key={dayKey} className="space-y-2">
                {/* Date Header */}
                <h2
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "sticky top-0 z-10 bg-background",
                    isCompact ? "py-2" : "py-4",
                    "border-b border-border",
                  )}
                >
                  <div className="flex items-baseline gap-3">
                    <div
                      className={cn(
                        "text-3xl font-mono tabular-nums font-bold px-2 rounded-lg min-w-[2.5rem] h-10 flex items-center justify-center",
                        isToday && "text-white bg-brand shadow-sm",
                      )}
                    >
                      {format(date, "d")}
                    </div>
                    <div className="flex flex-col">
                      <div
                        className={cn(
                          "text-sm font-medium",
                          isToday && "text-brand-text",
                        )}
                      >
                        {format(date, "EEEE")}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-muted-foreground">
                        {format(date, "MMMM yyyy")}
                      </div>
                    </div>
                  </div>
                </h2>

                {/* Events for this day */}
                <ul
                  className={cn(
                    "list-none m-0",
                    isCompact ? "space-y-1.5 pl-2" : "space-y-2 pl-2",
                  )}
                >
                  {dayEvents.length > 0 ? (
                    dayEvents.map((event) => {
                      const isTask =
                        Boolean(event.metadata?.taskId) ||
                        event.category === "task";
                      const isHabit = event.category === "habit";
                      const isHabitDone = isHabitBlockDone(event);
                      return (
                        <li key={event.id}>
                          <div
                            data-calendar-item="true"
                            role={onEventClick ? "button" : undefined}
                            tabIndex={onEventClick ? 0 : undefined}
                            onClick={
                              onEventClick
                                ? () => onEventClick(event)
                                : undefined
                            }
                            onKeyDown={
                              onEventClick
                                ? (e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      onEventClick(event);
                                    }
                                  }
                                : undefined
                            }
                            className={cn(
                              "flex rounded-xl cursor-pointer transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.99] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                              isCompact
                                ? "gap-3 p-2.5 mb-1.5"
                                : "gap-4 p-4 mb-2",
                              "border-t border-r border-b border-border hover:border-border-strong text-foreground",
                            )}
                            style={getCalendarEventChipStyle({
                              color: event.color,
                              isTask,
                              isHabit,
                              borderLeftWidth: 3,
                            })}
                          >
                            {/* Time */}
                            <div className="shrink-0 w-16 sm:w-20 text-sm text-foreground/80">
                              {event.allDay ? (
                                "All day"
                              ) : (
                                <div className="font-mono tabular-nums">
                                  <div>{formatTime(event.start)}</div>
                                  {event.end && (
                                    <div className="text-xs">
                                      {formatTime(event.end)}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div
                                className={cn(
                                  "font-semibold truncate text-foreground flex items-center gap-1.5",
                                  isHabitDone && "line-through opacity-75",
                                )}
                              >
                                {isHabitDone && (
                                  <Check
                                    className="h-3.5 w-3.5 shrink-0"
                                    strokeWidth={2.25}
                                  />
                                )}
                                <span className="truncate">
                                  <ReadableText text={event.title} />
                                </span>
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })
                  ) : (
                    <li className="text-center py-4 text-muted-foreground text-sm">
                      No events
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    );
  },
);

ScheduleView.displayName = "ScheduleView";

export { ScheduleView };
