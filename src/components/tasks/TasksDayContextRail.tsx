"use client";

import { useContext } from "react";
import Link from "next/link";
import { QueryClientContext } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Calendar, Clock, Play, ArrowUpRight, Award } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/types/task";
import {
  deriveDayCapacitySummary,
  deriveDayContextSummary,
  formatDayCapacityLabel,
  formatFocusMinutes,
  formatTodayLimitLabel,
} from "@/lib/utils/dayContext";
import { useUiStore } from "@/lib/store/uiStore";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";
import { useDedicatedCalendarEventsQuery } from "@/lib/hooks/useCalendarEventsList";
import { useTodayFocusTotalSeconds } from "@/lib/hooks/useTodayFocusSessions";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useStartTaskFocus } from "@/lib/hooks/useStartTaskFocus";
import { useHabits } from "@/lib/hooks/useHabits";
import { HabitsTodayModule } from "@/components/habits/HabitsTodayModule";
import { LogWinPopover } from "@/components/tasks/LogWinPopover";
import { ReadableText } from "@/components/encryption/ReadableText";

function HabitsTodayRailSection() {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) {
    return <HabitsTodayModule habits={[]} variant="rail" />;
  }
  return <HabitsTodayRailSectionConnected />;
}

function HabitsTodayRailSectionConnected() {
  const { data: habits = [] } = useHabits();
  return <HabitsTodayModule habits={habits} variant="rail" />;
}

interface TasksDayContextRailProps {
  tasks: Task[];
  completedCount: number;
}

export function TasksDayContextRail({
  tasks,
  completedCount,
}: TasksDayContextRailProps) {
  const startFocus = useStartTaskFocus();
  const currentTime = useCurrentTime(60_000);
  const { formatTime } = useTimeFormat();
  const { data: events = [] } = useDedicatedCalendarEventsQuery(true);
  const { data: todayFocusSeconds = 0 } = useTodayFocusTotalSeconds();
  const todayLimit = useUiStore((state) => state.todayLimit);
  const dailyCapacityHours = useUiStore((state) => state.dailyCapacityHours);

  const { overdueCount, todayCount, upcomingTodayEvents } =
    deriveDayContextSummary(tasks, events, currentTime);
  const todayLimitLabel = formatTodayLimitLabel(todayCount, todayLimit);
  const dayCapacity = deriveDayCapacitySummary(
    events,
    currentTime,
    dailyCapacityHours,
  );
  const dayCapacityLabel = formatDayCapacityLabel(dayCapacity);

  const handleStartFocus = () => {
    startFocus();
  };

  return (
    <aside
      data-testid="tasks-day-context-rail"
      aria-label="Today's context"
      className="h-full w-[380px] 2xl:w-[440px] shrink-0 overflow-y-auto scrollbar-hide pt-2 pr-4 md:pr-6 pb-8 pl-2 flex flex-col gap-4"
    >
      {/* Day Summary */}
      <section
        aria-label="Today's summary"
        className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="type-ui font-medium text-foreground">
            {format(currentTime, "EEEE, MMM d")}
          </h2>
          {todayLimitLabel ? (
            <span
              data-testid="context-rail-today-limit"
              className="type-micro font-mono tabular-nums text-warning-surface-foreground"
            >
              {todayLimitLabel}
            </span>
          ) : (
            <span className="type-micro font-mono uppercase tracking-wider text-muted-foreground">
              TODAY
            </span>
          )}
        </div>

        <dl className="grid grid-cols-3 rounded-lg bg-secondary/30 border border-border/50 divide-x divide-border/40 text-center">
          <div className="py-2.5 px-2">
            <dd
              data-testid="context-rail-overdue-count"
              className={cn(
                "text-base font-mono font-semibold tabular-nums",
                overdueCount > 0
                  ? "text-warning-surface-foreground"
                  : "text-muted-foreground",
              )}
            >
              {overdueCount}
            </dd>
            <dt className="type-micro text-muted-foreground mt-1">Overdue</dt>
          </div>
          <div className="py-2.5 px-2">
            <dd
              data-testid="context-rail-today-count"
              className="text-base font-mono font-semibold tabular-nums text-foreground"
            >
              {todayCount}
            </dd>
            <dt className="type-micro text-muted-foreground mt-1">Today</dt>
          </div>
          <div className="py-2.5 px-2">
            <dd
              data-testid="context-rail-done-count"
              className="text-base font-mono font-semibold tabular-nums text-foreground"
            >
              {completedCount}
            </dd>
            <dt className="type-micro text-muted-foreground mt-1">Done</dt>
          </div>
        </dl>

        <LogWinPopover
          align="end"
          trigger={
            <button
              type="button"
              aria-label="Log a Win"
              className="w-full h-8 rounded-lg border border-border/80 bg-secondary/70 hover:bg-accent text-foreground text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Award
                className="h-3.5 w-3.5 text-brand-text"
                strokeWidth={2.25}
                aria-hidden="true"
              />
              <span>Log a Win</span>
            </button>
          }
        />
      </section>

      {/* Habits Today */}
      <HabitsTodayRailSection />

      {/* Today's Schedule */}
      <section
        aria-label="Today's schedule"
        className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 type-ui font-medium text-foreground">
            <Calendar
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span>Schedule</span>
          </h3>
          <Link
            href="/calendar"
            className="type-micro text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 transition-colors"
          >
            <span>Calendar</span>
            <ArrowUpRight className="h-3 w-3" strokeWidth={2.25} />
          </Link>
        </div>

        {dayCapacityLabel && (
          <p
            data-testid="context-rail-capacity"
            className={cn(
              "type-micro font-mono tabular-nums",
              dayCapacity.openMinutes === 0
                ? "text-destructive-surface-foreground"
                : "text-muted-foreground",
            )}
          >
            {dayCapacityLabel}
          </p>
        )}

        {upcomingTodayEvents.length === 0 ? (
          <p className="type-micro text-muted-foreground py-1">
            No upcoming events today.
          </p>
        ) : (
          <ul className="space-y-2">
            {upcomingTodayEvents.map((event) => {
              const startDate = parseISO(event.start_time);
              const timeLabel = event.all_day
                ? "All day"
                : Number.isNaN(startDate.getTime())
                  ? ""
                  : formatTime(startDate);
              return (
                <li
                  key={event.id}
                  className="flex items-center justify-between gap-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          event.color || "hsl(var(--muted-foreground))",
                      }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-foreground font-medium">
                      <ReadableText text={event.title} />
                    </span>
                  </div>
                  <span className="type-micro font-mono tabular-nums text-muted-foreground shrink-0">
                    {timeLabel}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Focus Quick-Launch */}
      <section
        aria-label="Focus session"
        className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 type-ui font-medium text-foreground">
            <Clock
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span>Focus</span>
          </h3>
          <span
            data-testid="context-rail-focus-sessions"
            className="type-micro font-mono tabular-nums text-muted-foreground"
          >
            {formatFocusMinutes(todayFocusSeconds)} today
          </span>
        </div>

        <button
          type="button"
          onClick={handleStartFocus}
          className="w-full h-9 rounded-lg border border-border/80 bg-secondary hover:bg-accent text-foreground text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Play
            className="h-3.5 w-3.5 fill-current text-brand-text"
            strokeWidth={2.25}
            aria-hidden="true"
          />
          <span>Start Focus Session</span>
        </button>
      </section>

      <p className="type-micro text-muted-foreground/80 px-1">
        Select a task to inspect details, or press{" "}
        <kbd className="font-mono text-foreground">N</kbd> to capture.
      </p>
    </aside>
  );
}
