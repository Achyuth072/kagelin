"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  CheckSquare2,
  ChevronDown,
  Repeat,
  Timer,
  WifiOff,
} from "lucide-react";
import { ReadableText } from "@/components/encryption/ReadableText";
import { CollapsibleReveal } from "@/components/ui/collapsible-reveal";
import { useDayLedger } from "@/lib/hooks/useDayLedger";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { formatDurationMinutes } from "@/lib/utils/dayContext";
import { cn } from "@/lib/utils";
import type { DayLedgerHabitState } from "@/lib/vault/day-ledger";

export interface DayLedgerPanelProps {
  startDate: string;
  endDate?: string;
  defaultOpen?: boolean;
  className?: string;
}

const HABIT_STATE_LABEL: Record<DayLedgerHabitState, string> = {
  done: "Done",
  not_done: "Not done",
  skipped: "Skipped",
  rest: "Rest",
  unknown: "Unlogged",
};

const HABIT_STATE_BADGE_CLASS: Record<DayLedgerHabitState, string> = {
  done: "bg-brand/10 text-brand-text border-brand/25",
  not_done: "bg-secondary/60 text-muted-foreground border-border/60",
  skipped:
    "bg-warning-surface text-warning-surface-foreground border-warning-surface-border",
  rest: "bg-secondary/40 text-muted-foreground border-border/60",
  unknown: "bg-transparent text-muted-foreground border-border/50",
};

function formatRangeBadge(startDate: string, endDate: string): string {
  if (startDate === endDate) return startDate;
  return `${startDate} – ${endDate}`;
}

export function DayLedgerPanel({
  startDate,
  endDate = startDate,
  defaultOpen = false,
  className,
}: DayLedgerPanelProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const { trigger } = useHaptic();
  const { formatTime } = useTimeFormat();
  const { ledger, isLoading, isOfflineCacheMiss } = useDayLedger({
    startDate,
    endDate,
  });

  const hasContent =
    ledger.completedTasks.length > 0 ||
    ledger.postponedTasks.length > 0 ||
    ledger.habits.length > 0 ||
    ledger.events.length > 0 ||
    ledger.totalFocusSeconds > 0;

  return (
    <section
      aria-label="Day Ledger"
      data-testid="day-ledger-panel"
      className={cn(
        "rounded-xl border border-border/80 bg-card text-card-foreground",
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          trigger("toggle");
          setIsOpen((prev) => !prev);
        }}
        className="flex min-h-[44px] sm:min-h-0 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="type-ui text-sm font-medium text-foreground">
            Day Ledger
          </span>
          <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground sm:inline">
            {formatRangeBadge(ledger.range.startDate, ledger.range.endDate)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span
            className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-secondary/40 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
            title="Completed tasks"
          >
            <CheckSquare2
              className="h-3 w-3 shrink-0"
              aria-hidden
              strokeWidth={2.25}
            />
            {ledger.completedTasks.length}
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-secondary/40 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
            title="Habits done"
          >
            <Repeat
              className="h-3 w-3 shrink-0"
              aria-hidden
              strokeWidth={2.25}
            />
            {ledger.isRange
              ? ledger.habitCounts.done
              : `${ledger.habitCounts.done}/${ledger.habits.length}`}
          </span>
          {ledger.capacity.meetingMinutes > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-secondary/40 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
              title="Meeting load"
            >
              <Calendar
                className="h-3 w-3 shrink-0"
                aria-hidden
                strokeWidth={2.25}
              />
              {ledger.meetingLoadLabel}
            </span>
          )}
          {ledger.totalFocusSeconds > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-secondary/40 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
              title="Focus time"
            >
              <Timer
                className="h-3 w-3 shrink-0"
                aria-hidden
                strokeWidth={2.25}
              />
              {ledger.focusLabel}
            </span>
          )}
          <ChevronDown
            className={cn(
              "ml-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
              isOpen && "rotate-180",
            )}
            aria-hidden
            strokeWidth={2.25}
          />
        </div>
      </button>

      {isOfflineCacheMiss && (
        <div
          data-testid="day-ledger-offline-notice"
          role="status"
          className="mx-3.5 mb-2.5 flex items-center gap-1.5 rounded-lg border border-border/60 bg-secondary/40 px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          <WifiOff
            className="h-3.5 w-3.5 shrink-0"
            aria-hidden
            strokeWidth={2.25}
          />
          <span>Offline — showing cached data where available.</span>
        </div>
      )}

      <CollapsibleReveal open={isOpen}>
        <div className="space-y-4 border-t border-border/60 px-3.5 py-3 text-sm">
          {isLoading && !hasContent ? (
            <p className="text-xs text-muted-foreground">
              Loading ledger summary…
            </p>
          ) : !hasContent ? (
            <p className="text-xs text-muted-foreground">
              {ledger.isRange
                ? "No recorded activity for this range."
                : "No recorded activity for this day."}
            </p>
          ) : null}

          {ledger.completedTasks.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Completed tasks
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {ledger.completedTasks.length}
                </span>
              </div>
              <ul className="space-y-1">
                {ledger.completedTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-start gap-2 text-xs text-foreground"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-text"
                      aria-hidden
                      strokeWidth={2.25}
                    />
                    <span className="min-w-0 break-words">
                      <ReadableText text={task.content} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ledger.postponedTasks.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Postponed tasks
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {ledger.postponedTasks.length}
                </span>
              </div>
              <ul className="space-y-1">
                {ledger.postponedTasks.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-start justify-between gap-2 text-xs text-foreground"
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      <ArrowRight
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-surface-foreground"
                        aria-hidden
                        strokeWidth={2.25}
                      />
                      <span className="min-w-0 break-words">
                        <ReadableText text={task.content} />
                      </span>
                    </span>
                    <span className="shrink-0 rounded-md border border-warning-surface-border bg-warning-surface px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-warning-surface-foreground">
                      ×{task.postpone_count ?? 1}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ledger.habits.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Habits
                </h3>
                <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                  <span>{ledger.habitCounts.done} done</span>
                  {ledger.habitCounts.skipped > 0 && (
                    <span>· {ledger.habitCounts.skipped} skipped</span>
                  )}
                  {ledger.habitCounts.rest > 0 && (
                    <span>· {ledger.habitCounts.rest} rest</span>
                  )}
                </div>
              </div>
              <ul className="space-y-1.5">
                {ledger.habits.map((item) => (
                  <li
                    key={`${item.habitId}:${item.date}`}
                    className="space-y-0.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 text-foreground">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: item.habitColor }}
                          aria-hidden
                        />
                        <span className="min-w-0 truncate">
                          <ReadableText text={item.habitName} />
                        </span>
                        {ledger.isRange && (
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                            {item.date}
                          </span>
                        )}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.habitType === "measurable" &&
                          item.value !== null &&
                          item.state !== "skipped" &&
                          item.state !== "rest" && (
                            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                              {item.value}
                              {item.unit ? ` ${item.unit}` : ""}
                            </span>
                          )}
                        <span
                          className={cn(
                            "rounded-md border px-1.5 py-0.5 font-mono text-[10px]",
                            HABIT_STATE_BADGE_CLASS[item.state],
                          )}
                        >
                          {HABIT_STATE_LABEL[item.state]}
                        </span>
                      </div>
                    </div>
                    {(item.notesUnreadable || item.notes) && (
                      <p className="pl-4 text-[11px] text-muted-foreground">
                        {item.notesUnreadable ? (
                          <ReadableText text={null} />
                        ) : (
                          item.notes
                        )}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(ledger.events.length > 0 || ledger.capacity.meetingMinutes > 0) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Calendar
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {ledger.meetingLoadLabel}
                  {ledger.capacity.capacityMinutes > 0
                    ? ` · ${formatDurationMinutes(ledger.capacity.openMinutes)} open`
                    : ""}
                </span>
              </div>
              <ul className="space-y-1">
                {ledger.events.map((event) => {
                  const start = parseISO(event.start_time);
                  const end = parseISO(event.end_time);
                  const timeLabel =
                    Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())
                      ? ""
                      : ledger.isRange
                        ? `${format(start, "MM-dd")} ${formatTime(start)}–${formatTime(end)}`
                        : `${formatTime(start)}–${formatTime(end)}`;
                  return (
                    <li
                      key={event.id}
                      className="flex items-baseline justify-between gap-2 text-xs text-foreground"
                    >
                      <span className="flex min-w-0 items-baseline gap-2">
                        {timeLabel && (
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                            {timeLabel}
                          </span>
                        )}
                        <span className="min-w-0 truncate">
                          <ReadableText text={event.title} />
                        </span>
                      </span>
                      {event.is_archived && (
                        <span className="shrink-0 rounded-md border border-border/60 bg-secondary/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          Archived
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {ledger.totalFocusSeconds > 0 && (
            <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-2.5">
              <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <Timer
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden
                  strokeWidth={2.25}
                />
                Focus
              </span>
              <span className="font-mono text-xs tabular-nums text-foreground">
                {ledger.focusLabel}{" "}
                <span className="text-muted-foreground">
                  ({ledger.focusLogs.length}{" "}
                  {ledger.focusLogs.length === 1 ? "session" : "sessions"})
                </span>
              </span>
            </div>
          )}
        </div>
      </CollapsibleReveal>
    </section>
  );
}
