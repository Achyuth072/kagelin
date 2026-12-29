"use client";

import { memo } from "react";
import { format } from "date-fns";
import { Check, MapPin } from "lucide-react";
import type { CalendarEvent } from "@/lib/calendar/types";
import {
  getCalendarEventChipStyle,
  isHabitBlockDone,
} from "./calendar-event-chip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { cn } from "@/lib/utils";
import { ReadableText } from "@/components/encryption/ReadableText";
import { isUnreadable } from "@/lib/crypto/unreadable";

interface EventOverflowPopoverProps {
  remainingEvents: CalendarEvent[];
  day: Date;
  onEventClick?: (event: CalendarEvent) => void;
  compact?: boolean;
  triggerClassName?: string;
}

export const EventOverflowPopover = memo(
  ({
    remainingEvents,
    day,
    onEventClick,
    compact = false,
    triggerClassName,
  }: EventOverflowPopoverProps) => {
    const { trigger } = useHaptic();
    const { formatTime } = useTimeFormat();
    const isMobile = useIsMobile();
    const headingId = `event-overflow-heading-${format(day, "yyyy-MM-dd")}`;

    if (remainingEvents.length === 0) return null;

    return (
      <Popover modal={true}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`+${remainingEvents.length} more ${remainingEvents.length === 1 ? "event" : "events"} on ${format(day, "EEEE, MMMM d")}`}
            onClick={(e) => {
              e.stopPropagation();
              trigger("toggle"); // Toggle haptic
            }}
            className={cn(
              "relative before:absolute before:-inset-2 md:before:hidden text-[10px] md:text-xs font-mono tabular-nums text-muted-foreground px-1 md:px-2 hover:text-foreground transition-colors text-left whitespace-nowrap rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              triggerClassName,
            )}
          >
            +{remainingEvents.length}
            {compact || isMobile ? "" : " more"}
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-labelledby={headingId}
          className="w-64 p-3 bg-popover border-border/80"
          align="start"
          collisionPadding={16}
          onEscapeKeyDown={(e) => e.stopPropagation()}
          onPointerDownOutside={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-3">
            <h4
              id={headingId}
              className="text-xs font-mono tabular-nums font-bold text-muted-foreground uppercase tracking-widest border-b border-border pb-2"
            >
              {format(day, "EEE, MMM d")}
            </h4>
            <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1 scrollbar-hide">
              {remainingEvents.map((event) => {
                const isTask = event.category === "task";
                const isHabit = event.category === "habit";
                const isHabitDone = isHabitBlockDone(event);
                const timeText = formatTime(event.start);
                const titleText = event.title ?? "";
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
                      "group flex flex-col gap-0.5 p-2 rounded-lg transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                      "border-t border-r border-b border-border hover:border-border-strong",
                    )}
                    style={getCalendarEventChipStyle({
                      color: event.color,
                      isTask,
                      isHabit,
                      borderLeftWidth: 3,
                    })}
                  >
                    <span
                      className={cn(
                        "text-[11px] font-bold truncate text-foreground flex items-center gap-1",
                        isHabitDone && "line-through opacity-75",
                      )}
                    >
                      {isHabitDone && (
                        <Check
                          className="h-3 w-3 shrink-0"
                          strokeWidth={2.25}
                        />
                      )}
                      <span className="truncate">
                        <ReadableText text={event.title} />
                      </span>
                    </span>
                    <div className="flex items-center justify-between gap-2 overflow-hidden">
                      <span className="text-[10px] font-mono tabular-nums font-medium shrink-0 text-foreground/80">
                        {formatTime(event.start)}
                      </span>
                      {(event.location || isUnreadable(event, "location")) && (
                        <span className="text-[9px] truncate flex items-center gap-0.5 text-foreground/80">
                          <MapPin
                            className="h-2.5 w-2.5 shrink-0"
                            strokeWidth={2.25}
                          />
                          <ReadableText text={event.location ?? null} />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    );
  },
);

EventOverflowPopover.displayName = "EventOverflowPopover";
