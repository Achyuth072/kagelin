"use client";

import { createElement, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { format, parseISO } from "date-fns";
import {
  BarChart3,
  Check,
  Download,
  Loader2,
  Minus,
  Plus,
  Timer,
} from "lucide-react";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { InsightSection } from "@/components/ui/InsightSection";
import { CircularProgress } from "@/components/ui/circular-progress";
import { HabitOverviewCards } from "@/components/habits/insights/HabitOverviewCards";
import { HabitQuantityPopover } from "@/components/habits/HabitQuantityPopover";
const HabitScoreChart = dynamic(
  () =>
    import("@/components/habits/insights/HabitScoreChart").then(
      (m) => m.HabitScoreChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-4" data-testid="habit-score-chart-skeleton">
        <div className="h-8 w-44 rounded-lg bg-muted" />
        <div className="h-[200px] w-full rounded-lg bg-muted border border-border" />
      </div>
    ),
  },
);
import { HabitMonthGrid } from "@/components/habits/insights/HabitMonthGrid";
import { HabitBestStreaksCard } from "@/components/habits/insights/HabitBestStreaksCard";
import { HabitFrequencyGrid } from "@/components/habits/insights/HabitFrequencyGrid";
import { getHabitIcon } from "@/components/habits/shared/HabitIconPicker";
import { useHabit } from "@/lib/hooks/useHabits";
import { useHabitCellActions } from "@/lib/hooks/useHabitCellActions";
import {
  useHabitFocusSummary,
  type HabitFocusSummary,
} from "@/lib/hooks/useHabitFocusSummary";
import { primeHabitFocus } from "@/lib/hooks/useStartTaskFocus";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { getContrastingColor } from "@/lib/utils/color";
import { dayValue } from "@/lib/utils/habit-score";
import {
  getFrequencyProgress,
  frequencyProgressLabel,
  hasFrequencyTarget,
} from "@/lib/utils/habit-frequency-progress";
import { formatHabitFrequencyLabel } from "@/lib/utils/habit-trends";
import {
  analyticsFilename,
  habitHistoryToCsv,
  triggerDownload,
} from "@/lib/utils/stats-export";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type Habit,
  type HabitWithEntries,
} from "@/lib/types/habit";

interface HabitInsightsPanelProps {
  habit: Habit;
  entryDate?: string;
}

interface HabitIdentityHeaderProps {
  habit: Habit;
}

function HabitIdentityHeader({ habit }: HabitIdentityHeaderProps) {
  const frequencyLabel = formatHabitFrequencyLabel(habit);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div
          className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border border-border/60 shadow-xs"
          style={{
            backgroundColor: habit.color?.startsWith("#")
              ? `${habit.color.slice(0, 7)}15`
              : habit.color,
          }}
        >
          {createElement(getHabitIcon(habit.icon), {
            className: "h-5 w-5",
            strokeWidth: 2.25,
            style: { color: habit.color },
          })}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground truncate">
              {habit.name || "Untitled Habit"}
            </h2>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-secondary text-muted-foreground border border-border/40 shrink-0">
              {frequencyLabel}
            </span>
          </div>
        </div>
      </div>
      <div
        data-testid="habit-identity-accent-line"
        className="h-0.5 w-full bg-brand/20 rounded-full"
      />
    </div>
  );
}

function HabitQuickLogBar({
  habit,
  entryDate,
}: {
  habit: HabitWithEntries;
  entryDate?: string;
}) {
  const { onToggle, onLogValue, onClearValue } = useHabitCellActions(habit);
  const { trigger } = useHaptic();
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const targetDate =
    entryDate &&
    entryDate <= todayKey &&
    (!habit.start_date || entryDate >= habit.start_date)
      ? entryDate
      : todayKey;
  const dateLabel =
    targetDate === todayKey
      ? "Today"
      : format(parseISO(targetDate), "EEE, MMM d");
  const entry = habit.entries.find((e) => e.date === targetDate) ?? null;
  const stored = entry?.value ?? null;
  const isDone = entry !== null && dayValue(entry.value, habit) >= 1;
  const isMeasurable = habit.habit_type === "measurable";
  const isSkipped = stored === ENTRY_VALUE_SKIPPED;
  const isRest = stored === ENTRY_VALUE_REST;
  const currentNumericValue = stored !== null && stored >= 0 ? stored : 0;
  const habitLabel = habit.name || "Habit";

  const statusText = isDone
    ? "Done"
    : isSkipped
      ? "Skipped"
      : isRest
        ? "Rest day"
        : "Not logged";

  const measurableDisplay = isSkipped
    ? "Skipped"
    : stored !== null && stored >= 0
      ? habit.target_value != null
        ? `${stored}/${habit.target_value}${habit.unit ? ` ${habit.unit}` : ""}`
        : `${stored}${habit.unit ? ` ${habit.unit}` : ""}`
      : habit.target_value != null
        ? `0/${habit.target_value}${habit.unit ? ` ${habit.unit}` : ""}`
        : "Log";

  return (
    <div
      data-testid="habit-quick-log-bar"
      className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-secondary/40 px-3 py-2.5"
    >
      <div className="min-w-0">
        <div className="type-ui text-foreground truncate">{dateLabel}</div>
        <div className="type-micro text-muted-foreground">{statusText}</div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {habit.allow_focus_timer && (
          <Link
            href="/focus"
            onClick={() => {
              trigger("thud");
              primeHabitFocus(habit);
            }}
            aria-label={`Start focus for ${habitLabel}`}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-border bg-background hover:bg-accent text-xs font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <Timer className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span>Focus</span>
          </Link>
        )}

        {isMeasurable ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <HabitQuantityPopover
              stored={stored}
              unit={habit.unit}
              targetValue={habit.target_value}
              onLog={(val) => onLogValue(targetDate, val)}
              onClear={() => onClearValue(targetDate)}
            >
              <button
                type="button"
                data-testid="habit-quick-log-quantity"
                aria-label={`Log ${habitLabel} for ${dateLabel}`}
                className={cn(
                  "h-7 px-2.5 rounded-md border text-xs font-mono tabular-nums transition-colors cursor-pointer",
                  isDone
                    ? "border-border/60 bg-card text-foreground"
                    : "border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground",
                )}
              >
                {measurableDisplay}
              </button>
            </HabitQuantityPopover>
            <button
              type="button"
              data-testid="habit-quick-log-increment"
              aria-label={`Increment ${habitLabel} for ${dateLabel}`}
              onClick={() => {
                onLogValue(targetDate, currentNumericValue + 1);
                trigger("success");
              }}
              className="h-7 w-7 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.25} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="habit-quick-log-toggle"
            aria-label={
              isDone
                ? `Mark ${habitLabel} incomplete for ${dateLabel}`
                : `Log ${habitLabel} for ${dateLabel}`
            }
            aria-pressed={isDone}
            onClick={() => onToggle(targetDate)}
            className={cn(
              "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer shrink-0",
              isDone
                ? "border-transparent"
                : isSkipped || isRest
                  ? "border-border bg-secondary text-muted-foreground hover:text-foreground"
                  : "border-border bg-background hover:bg-accent text-foreground",
            )}
            style={
              isDone
                ? {
                    backgroundColor: habit.color,
                    color: getContrastingColor(habit.color),
                  }
                : undefined
            }
          >
            {isDone ? (
              <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
            ) : isSkipped || isRest ? (
              <Minus className="h-3.5 w-3.5" strokeWidth={2.25} />
            ) : (
              <span className="h-2.5 w-2.5 rounded-full border border-border-strong" />
            )}
            <span>{isDone ? "Done" : isSkipped ? "Skipped" : "Mark done"}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function formatFocusDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours}h`;
}

function HabitFocusSummaryRow({
  habit,
  summary,
}: {
  habit: Habit;
  summary: HabitFocusSummary;
}) {
  if (!habit.allow_focus_timer && summary.totalMinutes <= 0) {
    return null;
  }

  return (
    <div
      data-testid="habit-focus-summary"
      className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-2.5"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Timer
          className="h-4 w-4 text-muted-foreground shrink-0"
          strokeWidth={2.25}
        />
        <div className="min-w-0">
          <div className="type-ui text-foreground">Focus time</div>
          <div className="type-micro text-muted-foreground tabular-nums">
            {summary.sessionCount > 0
              ? `${summary.sessionCount} ${summary.sessionCount === 1 ? "session" : "sessions"} · ${formatFocusDuration(summary.last30DaysMinutes)} in 30d`
              : "No timed sessions yet"}
          </div>
        </div>
      </div>
      <span className="text-sm font-semibold tabular-nums text-foreground shrink-0">
        {formatFocusDuration(summary.totalMinutes)}
      </span>
    </div>
  );
}

export function HabitInsightsPanel({
  habit: habitProp,
  entryDate,
}: HabitInsightsPanelProps) {
  const { data, isLoading } = useHabit(habitProp.id);
  const focusSummary = useHabitFocusSummary(habitProp.id);
  const { trigger } = useHaptic();
  const [isExporting, setIsExporting] = useState(false);

  if (isLoading) {
    return (
      <div className="px-4 pt-4 pb-4 md:px-6 space-y-4 contain-layout">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-xl border border-border/80 bg-card animate-pulse motion-reduce:animate-none"
          />
        ))}
      </div>
    );
  }

  const habit: HabitWithEntries = data ?? { ...habitProp, entries: [] };
  const entries = habit.entries;

  const handleExportHistory = () => {
    trigger("toggle");
    setIsExporting(true);
    try {
      const csv = habitHistoryToCsv(habit, entries);
      triggerDownload(
        analyticsFilename("habit", "csv", { habitId: habit.id }),
        csv,
        "text/csv",
      );
      notify.success("Habit history exported as CSV");
      trigger("success");
    } catch (err) {
      console.error("Habit history export failed:", err);
      notify.error("Failed to export habit history");
      trigger("thud");
    } finally {
      setIsExporting(false);
    }
  };

  const showFrequencyRing =
    habit.habit_type !== "measurable" && hasFrequencyTarget(habit);
  const frequencyProgress = showFrequencyRing
    ? getFrequencyProgress(habit, entries)
    : null;

  if (entries.length === 0) {
    return (
      <div className="px-4 pt-4 pb-4 md:px-6 space-y-4 contain-layout">
        <HabitIdentityHeader habit={habit} />
        <HabitQuickLogBar habit={habit} entryDate={entryDate} />
        <HabitFocusSummaryRow habit={habit} summary={focusSummary} />
        <EmptyState
          icon={BarChart3}
          title="No data yet"
          description="Log this habit to see insights."
          className="py-12 gap-3"
        />
      </div>
    );
  }

  return (
    <div className="px-4 pt-4 pb-4 md:px-6 space-y-4 contain-layout">
      <HabitIdentityHeader habit={habit} />
      <HabitQuickLogBar habit={habit} entryDate={entryDate} />
      <HabitOverviewCards habit={habit} entries={entries} />
      <HabitFocusSummaryRow habit={habit} summary={focusSummary} />

      <InsightSection title="Score">
        <HabitScoreChart habit={habit} entries={entries} />
      </InsightSection>

      <InsightSection
        title="History & Log"
        description="Tap any date to record or update past entries."
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={handleExportHistory}
            disabled={isExporting || entries.length === 0}
            className="gap-1.5 h-7 text-xs text-muted-foreground hover:text-brand transition-colors -my-1"
          >
            {isExporting ? (
              <Loader2
                className="h-3.5 w-3.5 animate-spin"
                strokeWidth={2.25}
              />
            ) : (
              <Download className="h-3.5 w-3.5" strokeWidth={2.25} />
            )}
            Export history
          </Button>
        }
      >
        <HabitMonthGrid habit={habit} />
      </InsightSection>

      {/* Best Streaks is a day-counting metric — Boolean Habits only (CONTEXT.md). */}
      {habit.habit_type !== "measurable" && (
        <InsightSection title="Best Streaks">
          <HabitBestStreaksCard habit={habit} entries={entries} />
        </InsightSection>
      )}

      <InsightSection title="Frequency">
        {frequencyProgress && (
          <div className="flex items-center gap-4 pb-1">
            <CircularProgress
              value={frequencyProgress.completed}
              max={frequencyProgress.target}
              size={64}
              strokeWidth={6}
              color={habit.color}
              label={frequencyProgressLabel(frequencyProgress)}
            >
              <span className="text-sm font-bold text-foreground tabular-nums">
                {frequencyProgress.completed}/{frequencyProgress.target}
              </span>
            </CircularProgress>
            <p className="text-sm text-muted-foreground">
              {frequencyProgressLabel(frequencyProgress)}
            </p>
          </div>
        )}
        <HabitFrequencyGrid habit={habit} entries={entries} />
      </InsightSection>
    </div>
  );
}
