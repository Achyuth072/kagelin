"use client";

import { useState } from "react";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  Pause,
  Trash2,
} from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApplyRestSeason } from "@/lib/hooks/useHabitMutations";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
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

const DURATION_PRESETS = [
  { label: "3 days", days: 3 },
  { label: "1 week", days: 7 },
  { label: "2 weeks", days: 14 },
  { label: "1 month", days: 30 },
] as const;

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
  const [activeField, setActiveField] = useState<"start" | "end" | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [customNote, setCustomNote] = useState("");

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const defaults = getDefaultDateRange();
      setStartDate(defaults.startDate);
      setEndDate(defaults.endDate);
      setActiveField(null);
    }
  }

  const applyRestSeason = useApplyRestSeason();
  const { trigger } = useHaptic();
  const isMobile = useMediaQuery("(max-width: 640px)");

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

  const activeDate =
    activeField === "start"
      ? startDate
        ? parseISO(startDate)
        : undefined
      : endDate
        ? parseISO(endDate)
        : undefined;

  const handleDateSelect = (date: Date | undefined) => {
    if (!date || !activeField) return;
    trigger("tick");
    const picked = format(date, "yyyy-MM-dd");

    if (activeField === "start") {
      setStartDate(picked);
      const currentSpan = endDate
        ? differenceInCalendarDays(parseISO(endDate), date) + 1
        : 0;
      if (!endDate || picked > endDate || currentSpan > MAX_REST_SEASON_DAYS) {
        setEndDate(picked);
      }
      setActiveField("end");
      return;
    }

    setEndDate(picked);
    setActiveField(null);
  };

  const handleDurationSelect = (days: number) => {
    trigger("tick");
    const base = startDate ? parseISO(startDate) : new Date();
    if (!startDate) {
      setStartDate(format(base, "yyyy-MM-dd"));
    }
    setEndDate(format(addDays(base, days - 1), "yyyy-MM-dd"));
    setActiveField(null);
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
        <div className="px-5 pt-4 pb-3 sm:pt-5 sm:pb-4 border-b border-border/80">
          <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-mono uppercase tracking-wider font-semibold text-brand-text">
            <Pause className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
            <span>REST SEASON · ANTI-GUILT PAUSE</span>
          </div>
          <ResponsiveDialogTitle className="mt-1 text-base sm:text-lg font-semibold tracking-tight text-foreground">
            Pause without breaking cadence.
          </ResponsiveDialogTitle>
        </div>

        {isMobile && activeField !== null ? (
          <>
            <div className="px-4 py-2.5 sm:px-5 sm:py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    trigger("toggle");
                    setActiveField(null);
                  }}
                  aria-label="Back to rest season form"
                  className="inline-flex items-center gap-1.5 min-h-9 sm:min-h-7 px-1 -ml-1 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.25} />
                  <span>Back</span>
                </button>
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

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-secondary border border-border">
                <button
                  type="button"
                  aria-pressed={activeField === "start"}
                  onClick={() => {
                    trigger("toggle");
                    setActiveField("start");
                  }}
                  className={cn(
                    "flex flex-col items-start px-2.5 py-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast",
                    activeField === "start"
                      ? "bg-card text-foreground shadow-xs border border-border/80"
                      : "text-muted-foreground hover:text-foreground border border-transparent",
                  )}
                >
                  <span
                    className={cn(
                      "text-[10px] font-medium",
                      activeField === "start"
                        ? "text-brand-text"
                        : "text-muted-foreground",
                    )}
                  >
                    Start
                  </span>
                  <span className="text-xs font-mono tabular-nums text-foreground">
                    {startDate
                      ? format(parseISO(startDate), "MMM d, yyyy")
                      : "Pick date"}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={activeField === "end"}
                  onClick={() => {
                    trigger("toggle");
                    setActiveField("end");
                  }}
                  className={cn(
                    "flex flex-col items-start px-2.5 py-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast",
                    activeField === "end"
                      ? "bg-card text-foreground shadow-xs border border-border/80"
                      : "text-muted-foreground hover:text-foreground border border-transparent",
                  )}
                >
                  <span
                    className={cn(
                      "text-[10px] font-medium",
                      activeField === "end"
                        ? "text-brand-text"
                        : "text-muted-foreground",
                    )}
                  >
                    End
                  </span>
                  <span className="text-xs font-mono tabular-nums text-foreground">
                    {endDate
                      ? format(parseISO(endDate), "MMM d, yyyy")
                      : "Pick date"}
                  </span>
                </button>
              </div>

              <div className="bg-background border border-border rounded-lg p-2">
                <Calendar
                  key={activeField}
                  mode="single"
                  required
                  selected={activeDate}
                  onSelect={handleDateSelect}
                  defaultMonth={activeDate}
                  disabled={
                    activeField === "end" && startDate
                      ? {
                          before: parseISO(startDate),
                          after: addDays(
                            parseISO(startDate),
                            MAX_REST_SEASON_DAYS - 1,
                          ),
                        }
                      : undefined
                  }
                  captionLayout="label"
                  className="w-full p-0 bg-transparent [--cell-size:2.25rem]"
                  classNames={{
                    root: "w-full",
                    months: "relative flex flex-col gap-2 w-full",
                    month: "flex w-full flex-col gap-2",
                    week: "mt-1 flex w-full",
                    day: "aspect-auto flex-1 flex items-center justify-center p-0 select-none",
                    weekday:
                      "text-muted-foreground flex-1 select-none rounded-md text-[0.8rem] font-normal text-center",
                  }}
                />
              </div>
            </div>

            <div className="px-4 py-2.5 sm:px-5 sm:py-3 pb-[calc(0.625rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {activeField === "start"
                  ? "Select start date"
                  : `Max ${MAX_REST_SEASON_DAYS} days`}
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => setActiveField(null)}
                className="h-10 sm:h-9 px-4 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none shadow-sm shadow-brand/10 font-semibold"
              >
                Done
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="px-5 py-4 space-y-4 overflow-y-auto max-h-[65dvh]">
              {/* Scope Selector */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Applies to
                </span>
                <Tabs
                  value={scope}
                  onValueChange={(val) => {
                    if (val === "all" || val === "selected") {
                      trigger("toggle");
                      setScope(val);
                    }
                  }}
                  className="w-full"
                >
                  <TabsList className="grid grid-cols-2 w-full h-auto gap-1.5">
                    <TabsTrigger
                      value="all"
                      className="h-10 sm:h-8 text-xs data-[state=active]:font-semibold"
                    >
                      All habits ({habits.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="selected"
                      className="h-10 sm:h-8 text-xs data-[state=active]:font-semibold"
                    >
                      Selected habits
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                {scope === "selected" && (
                  <div
                    role="group"
                    aria-label="Select habits"
                    className="flex flex-wrap gap-1.5 pt-1 max-h-28 overflow-y-auto"
                  >
                    {habits.map((habit) => {
                      const active = selectedIds.includes(habit.id);
                      return (
                        <button
                          key={habit.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleHabitId(habit.id)}
                          className={cn(
                            "inline-flex items-center gap-1.5 min-h-9 sm:min-h-7 px-2.5 py-1 rounded-md text-xs font-medium border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast",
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
                <div className="grid grid-cols-2 gap-2">
                  {isMobile ? (
                    <>
                      <button
                        type="button"
                        aria-label="Select start date"
                        onClick={() => {
                          trigger("toggle");
                          setActiveField("start");
                        }}
                        className="flex flex-col items-start gap-0.5 min-h-11 rounded-lg border px-3 py-2 text-left transition-seijaku-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring bg-secondary border-border hover:border-border-strong"
                      >
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Start
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-foreground">
                          <CalendarIcon
                            className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                            strokeWidth={2.25}
                            aria-hidden="true"
                          />
                          <span>
                            {startDate
                              ? format(parseISO(startDate), "MMM d, yyyy")
                              : "Pick date"}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-label="Select end date"
                        onClick={() => {
                          trigger("toggle");
                          setActiveField("end");
                        }}
                        className="flex flex-col items-start gap-0.5 min-h-11 rounded-lg border px-3 py-2 text-left transition-seijaku-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring bg-secondary border-border hover:border-border-strong"
                      >
                        <span className="text-[11px] font-medium text-muted-foreground">
                          End
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-foreground">
                          <CalendarIcon
                            className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                            strokeWidth={2.25}
                            aria-hidden="true"
                          />
                          <span>
                            {endDate
                              ? format(parseISO(endDate), "MMM d, yyyy")
                              : "Pick date"}
                          </span>
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <Popover
                        open={activeField === "start"}
                        onOpenChange={(nextOpen) => {
                          if (nextOpen) {
                            trigger("toggle");
                            setActiveField("start");
                          } else {
                            setActiveField((prev) =>
                              prev === "start" ? null : prev,
                            );
                          }
                        }}
                      >
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label="Select start date"
                            className={cn(
                              "flex flex-col items-start gap-0.5 min-h-11 rounded-lg border px-3 py-2 text-left transition-seijaku-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring bg-secondary hover:border-border-strong",
                              activeField === "start"
                                ? "border-border-strong"
                                : "border-border",
                            )}
                          >
                            <span className="text-[11px] font-medium text-muted-foreground">
                              Start
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-foreground">
                              <CalendarIcon
                                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                                strokeWidth={2.25}
                                aria-hidden="true"
                              />
                              <span>
                                {startDate
                                  ? format(parseISO(startDate), "MMM d, yyyy")
                                  : "Pick date"}
                              </span>
                            </span>
                          </button>
                        </PopoverTrigger>
                        <PopoverContent
                          className="w-auto p-2 bg-card border border-border rounded-xl"
                          align="start"
                          collisionPadding={16}
                        >
                          <Calendar
                            mode="single"
                            required
                            selected={
                              startDate ? parseISO(startDate) : undefined
                            }
                            onSelect={handleDateSelect}
                            defaultMonth={
                              startDate ? parseISO(startDate) : undefined
                            }
                            captionLayout="label"
                            className="p-0 bg-transparent"
                          />
                        </PopoverContent>
                      </Popover>

                      <Popover
                        open={activeField === "end"}
                        onOpenChange={(nextOpen) => {
                          if (nextOpen) {
                            trigger("toggle");
                            setActiveField("end");
                          } else {
                            setActiveField((prev) =>
                              prev === "end" ? null : prev,
                            );
                          }
                        }}
                      >
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label="Select end date"
                            className={cn(
                              "flex flex-col items-start gap-0.5 min-h-11 rounded-lg border px-3 py-2 text-left transition-seijaku-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring bg-secondary hover:border-border-strong",
                              activeField === "end"
                                ? "border-border-strong"
                                : "border-border",
                            )}
                          >
                            <span className="text-[11px] font-medium text-muted-foreground">
                              End
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-foreground">
                              <CalendarIcon
                                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                                strokeWidth={2.25}
                                aria-hidden="true"
                              />
                              <span>
                                {endDate
                                  ? format(parseISO(endDate), "MMM d, yyyy")
                                  : "Pick date"}
                              </span>
                            </span>
                          </button>
                        </PopoverTrigger>
                        <PopoverContent
                          className="w-auto p-2 bg-card border border-border rounded-xl"
                          align="end"
                          collisionPadding={16}
                        >
                          <Calendar
                            mode="single"
                            required
                            selected={endDate ? parseISO(endDate) : undefined}
                            onSelect={handleDateSelect}
                            defaultMonth={
                              endDate ? parseISO(endDate) : undefined
                            }
                            disabled={
                              startDate
                                ? {
                                    before: parseISO(startDate),
                                    after: addDays(
                                      parseISO(startDate),
                                      MAX_REST_SEASON_DAYS - 1,
                                    ),
                                  }
                                : undefined
                            }
                            captionLayout="label"
                            className="p-0 bg-transparent"
                          />
                        </PopoverContent>
                      </Popover>
                    </>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="Quick duration presets"
                  className="flex flex-wrap gap-1.5"
                >
                  {DURATION_PRESETS.map((preset) => {
                    const active =
                      !isRangeInvalid &&
                      !isRangeTooLong &&
                      dayCount === preset.days;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleDurationSelect(preset.days)}
                        className={cn(
                          "min-h-9 sm:min-h-7 px-2.5 py-1 rounded-md text-xs font-medium border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast",
                          active
                            ? "bg-accent border-border-strong text-foreground"
                            : "bg-secondary border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Reason Presets */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Reason (optional)
                </span>
                <div
                  role="group"
                  aria-label="Reason presets"
                  className="flex flex-wrap gap-1.5"
                >
                  {REST_SEASON_PRESETS.map((preset) => {
                    const active = selectedPreset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setSelectedPreset(active ? null : preset)
                        }
                        className={cn(
                          "min-h-9 sm:min-h-7 px-2.5 py-1 rounded-md text-xs font-medium border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast",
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
                  aria-label="Optional rest season note"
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
                className="h-11 sm:h-9 px-3 rounded-lg shadow-sm shadow-destructive/10 inline-flex items-center gap-1.5 font-medium"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2.25} />
                <span>Clear range</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!canSubmit}
                onClick={() => handleAction("apply")}
                className="h-11 sm:h-9 px-4 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none shadow-sm shadow-brand/10 font-semibold"
              >
                Apply rest
              </Button>
            </div>
          </>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
