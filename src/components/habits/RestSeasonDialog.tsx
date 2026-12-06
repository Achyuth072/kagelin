"use client";

import { useState } from "react";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import {
  Calendar as CalendarIcon,
  ChevronDown,
  Pause,
  Trash2,
} from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Calendar } from "@/components/ui/calendar";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { useApplyRestSeason } from "@/lib/hooks/useHabitMutations";
import { useHaptic } from "@/lib/hooks/useHaptic";
import type { HabitWithEntries } from "@/lib/hooks/useHabits";
import {
  MAX_REST_SEASON_DAYS,
  REST_SEASON_PRESETS,
  expandRestSeasonDates,
} from "@/lib/utils/habit-rest-season";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";

interface RestSeasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  habits: HabitWithEntries[];
}

function getDefaultDateRange() {
  const today = new Date();
  return {
    startDate: format(today, "yyyy-MM-dd"),
    endDate: format(addDays(today, 6), "yyyy-MM-dd"),
  };
}

export function RestSeasonDialog({
  open,
  onOpenChange,
  habits,
}: RestSeasonDialogProps) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(
    () => getDefaultDateRange().startDate,
  );
  const [endDate, setEndDate] = useState(() => getDefaultDateRange().endDate);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [customNote, setCustomNote] = useState("");

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const defaults = getDefaultDateRange();
      setStartDate(defaults.startDate);
      setEndDate(defaults.endDate);
      setCalendarOpen(false);
    }
  }

  const applyRestSeason = useApplyRestSeason();
  const { trigger } = useHaptic();

  const expandedDates = expandRestSeasonDates(startDate, endDate);
  const dayCount = expandedDates.length;
  const rawSpanDays =
    startDate && endDate
      ? differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) + 1
      : 0;
  const isRangeTooLong = rawSpanDays > MAX_REST_SEASON_DAYS;
  const isRangeInvalid = !startDate || !endDate || dayCount === 0;

  const habitIdSet = new Set(habits.map((h) => h.id));
  const targetHabitIds =
    scope === "all"
      ? habits.map((h) => h.id)
      : selectedIds.filter((id) => habitIdSet.has(id));

  const canSubmit =
    !isRangeInvalid &&
    !isRangeTooLong &&
    targetHabitIds.length > 0 &&
    !applyRestSeason.isPending;

  const selectedRange: DateRange | undefined = startDate
    ? {
        from: parseISO(startDate),
        to: endDate ? parseISO(endDate) : undefined,
      }
    : undefined;

  const handleRangeSelect = (range: DateRange | undefined) => {
    trigger("tick");
    if (!range?.from) {
      setStartDate("");
      setEndDate("");
      return;
    }
    const nextStart = format(range.from, "yyyy-MM-dd");
    const nextEnd = range.to ? format(range.to, "yyyy-MM-dd") : nextStart;
    setStartDate(nextStart);
    setEndDate(nextEnd);
  };

  const toggleHabitId = (id: string) => {
    trigger("toggle");
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const resolvedReason = customNote.trim() || selectedPreset || undefined;

  const handleAction = async (mode: "apply" | "clear") => {
    if (!canSubmit) return;
    trigger(mode === "clear" ? "thud" : "success");
    try {
      await applyRestSeason.mutateAsync({
        habitIds: targetHabitIds,
        startDate,
        endDate,
        reason: mode === "apply" ? resolvedReason : undefined,
        mode,
      });
      notify.success(
        mode === "apply"
          ? `Rest season applied (${dayCount} ${dayCount === 1 ? "day" : "days"})`
          : `Rest entries cleared (${dayCount} ${dayCount === 1 ? "day" : "days"})`,
      );
      onOpenChange(false);
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Failed to update rest season",
      );
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-md bg-card border border-border rounded-xl p-0 overflow-hidden gap-0">
        <div className="px-5 pt-5 pb-4 border-b border-border/80">
          <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-mono uppercase tracking-wider font-semibold text-brand">
            <Pause className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
            <span>REST SEASON · ANTI-GUILT PAUSE</span>
          </div>
          <ResponsiveDialogTitle className="mt-1.5 text-lg font-semibold tracking-tight text-foreground">
            Pause without breaking cadence.
          </ResponsiveDialogTitle>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto max-h-[65dvh]">
          {/* Scope Selector */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Applies to
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-secondary border border-border">
              <button
                type="button"
                onClick={() => {
                  trigger("toggle");
                  setScope("all");
                }}
                className={cn(
                  "h-8 rounded-md text-xs font-medium transition-seijaku-fast",
                  scope === "all"
                    ? "bg-card text-foreground font-semibold shadow-xs border border-border/80"
                    : "text-muted-foreground hover:text-foreground border border-transparent",
                )}
              >
                All habits ({habits.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  trigger("toggle");
                  setScope("selected");
                }}
                className={cn(
                  "h-8 rounded-md text-xs font-medium transition-seijaku-fast",
                  scope === "selected"
                    ? "bg-card text-foreground font-semibold shadow-xs border border-border/80"
                    : "text-muted-foreground hover:text-foreground border border-transparent",
                )}
              >
                Selected habits
              </button>
            </div>

            {scope === "selected" && (
              <div className="flex flex-wrap gap-1.5 pt-1 max-h-28 overflow-y-auto">
                {habits.map((habit) => {
                  const active = selectedIds.includes(habit.id);
                  return (
                    <button
                      key={habit.id}
                      type="button"
                      onClick={() => toggleHabitId(habit.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-seijaku-fast",
                        active
                          ? "bg-accent border-border-strong text-foreground"
                          : "bg-secondary border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: habit.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate max-w-[140px]">
                        {habit.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Date Range */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Date range
              </span>
              <span
                className={cn(
                  "text-[11px] font-mono px-2 py-0.5 rounded-md border",
                  isRangeInvalid || isRangeTooLong
                    ? "bg-destructive-surface border-destructive-surface-border text-destructive-surface-foreground"
                    : "bg-secondary border-border text-muted-foreground",
                )}
              >
                {isRangeTooLong
                  ? `Max ${MAX_REST_SEASON_DAYS} days`
                  : `${dayCount} ${dayCount === 1 ? "day" : "days"}`}
              </span>
            </div>
            <button
              type="button"
              aria-expanded={calendarOpen}
              aria-label="Select rest season date range"
              onClick={() => {
                trigger("toggle");
                setCalendarOpen((prev) => !prev);
              }}
              className="w-full flex items-center justify-between gap-2 bg-secondary border border-border hover:border-border-strong rounded-lg h-10 px-3 text-sm font-mono tabular-nums text-foreground transition-seijaku-fast focus:outline-none focus:border-border-strong"
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <CalendarIcon
                  className="h-4 w-4 text-muted-foreground shrink-0"
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {startDate && endDate
                    ? `${format(parseISO(startDate), "MMM d, yyyy")} – ${format(parseISO(endDate), "MMM d, yyyy")}`
                    : "Select dates"}
                </span>
              </span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-muted-foreground shrink-0 transition-transform duration-150",
                  calendarOpen && "rotate-180",
                )}
                strokeWidth={2.25}
                aria-hidden="true"
              />
            </button>

            {calendarOpen && (
              <div className="bg-card border border-border rounded-lg p-1.5 flex justify-center">
                <Calendar
                  mode="range"
                  selected={selectedRange}
                  onSelect={handleRangeSelect}
                  defaultMonth={selectedRange?.from}
                  captionLayout="label"
                  className="w-full flex justify-center p-0"
                  classNames={{
                    month: "space-y-2 w-full",
                    month_grid: "w-full border-collapse",
                    weekdays: "flex w-full justify-between",
                    week: "flex w-full justify-between mt-1",
                    day: "p-0 font-normal",
                    weekday:
                      "text-muted-foreground rounded-md w-9 font-normal text-[0.8rem] text-center",
                  }}
                />
              </div>
            )}
          </div>

          {/* Reason Presets */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Reason (optional)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {REST_SEASON_PRESETS.map((preset) => {
                const active = selectedPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSelectedPreset(active ? null : preset)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-xs font-medium border transition-seijaku-fast",
                      active
                        ? "bg-accent border-border-strong text-foreground"
                        : "bg-secondary border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Optional note (e.g. travel, recovery week)"
              maxLength={80}
              className="w-full bg-transparent border-b border-border/60 focus:border-border-strong pb-1.5 pt-1 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition-colors"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={!canSubmit}
            onClick={() => handleAction("clear")}
            className="h-9 px-3 rounded-lg shadow-sm shadow-destructive/10 inline-flex items-center gap-1.5 font-medium"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span>Clear range</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => handleAction("apply")}
            className="h-9 px-4 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none shadow-sm shadow-brand/10 font-semibold"
          >
            Apply rest
          </Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
