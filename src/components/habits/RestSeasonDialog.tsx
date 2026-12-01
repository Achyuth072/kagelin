"use client";

import { useState } from "react";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { Pause } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useApplyRestSeason } from "@/lib/hooks/useHabitMutations";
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

export function RestSeasonDialog({
  open,
  onOpenChange,
  habits,
}: RestSeasonDialogProps) {
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const defaultEndStr = format(addDays(new Date(), 6), "yyyy-MM-dd");

  const [scope, setScope] = useState<"all" | "selected">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(defaultEndStr);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [customNote, setCustomNote] = useState("");

  const applyRestSeason = useApplyRestSeason();

  const expandedDates = expandRestSeasonDates(startDate, endDate);
  const dayCount = expandedDates.length;
  const rawSpanDays =
    startDate && endDate
      ? differenceInCalendarDays(parseISO(endDate), parseISO(startDate)) + 1
      : 0;
  const isRangeTooLong = rawSpanDays > MAX_REST_SEASON_DAYS;
  const isRangeInvalid = !startDate || !endDate || dayCount === 0;

  const targetHabitIds =
    scope === "all" ? habits.map((h) => h.id) : selectedIds;

  const canSubmit =
    !isRangeInvalid &&
    !isRangeTooLong &&
    targetHabitIds.length > 0 &&
    !applyRestSeason.isPending;

  const toggleHabitId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const resolvedReason = customNote.trim() || selectedPreset || undefined;

  const handleAction = async (mode: "apply" | "clear") => {
    if (!canSubmit) return;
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card border border-border rounded-xl p-0 overflow-hidden gap-0">
        <div className="px-5 pt-5 pb-4 border-b border-border">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
            <Pause className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
            <span>REST SEASON · ANTI-GUILT PAUSE</span>
          </div>
          <DialogTitle className="mt-1.5 text-lg font-semibold tracking-tight text-foreground">
            Pause without breaking cadence.
          </DialogTitle>
        </div>

        <div className="px-5 py-4 space-y-4">
          {/* Scope Selector */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Applies to
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-secondary border border-border">
              <button
                type="button"
                onClick={() => setScope("all")}
                className={cn(
                  "h-8 rounded-md text-xs font-medium transition-seijaku-fast",
                  scope === "all"
                    ? "bg-card text-foreground border border-border"
                    : "text-muted-foreground hover:text-foreground border border-transparent",
                )}
              >
                All habits ({habits.length})
              </button>
              <button
                type="button"
                onClick={() => setScope("selected")}
                className={cn(
                  "h-8 rounded-md text-xs font-medium transition-seijaku-fast",
                  scope === "selected"
                    ? "bg-card text-foreground border border-border"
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
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground block">
                  Start
                </span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full bg-secondary border border-border rounded-lg h-9 px-2.5 text-base sm:text-sm font-mono text-foreground focus:outline-none focus:border-border-strong"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground block">
                  End
                </span>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full bg-secondary border border-border rounded-lg h-9 px-2.5 text-base sm:text-sm font-mono text-foreground focus:outline-none focus:border-border-strong"
                />
              </label>
            </div>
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
              placeholder="Optional note (e.g. Diwali break)"
              maxLength={80}
              className="w-full bg-secondary border border-border rounded-lg h-9 px-2.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border-strong"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-border/80 bg-background flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canSubmit}
            onClick={() => handleAction("clear")}
            className="h-9 rounded-lg bg-secondary border border-border text-muted-foreground hover:text-foreground hover:bg-accent"
          >
            Clear range
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => handleAction("apply")}
            className="h-9 px-4 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none font-semibold"
          >
            Apply rest
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
