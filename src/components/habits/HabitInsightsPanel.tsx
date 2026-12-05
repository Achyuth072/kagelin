"use client";

import { createElement, useState } from "react";
import dynamic from "next/dynamic";
import { BarChart3, Download, Loader2 } from "lucide-react";
import { notify } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { InsightSection } from "@/components/ui/InsightSection";
import { CircularProgress } from "@/components/ui/circular-progress";
import { HabitOverviewCards } from "@/components/habits/insights/HabitOverviewCards";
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
import { useHaptic } from "@/lib/hooks/useHaptic";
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
import type { Habit, HabitWithEntries } from "@/lib/types/habit";

interface HabitInsightsPanelProps {
  habit: Habit;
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

export function HabitInsightsPanel({
  habit: habitProp,
}: HabitInsightsPanelProps) {
  const { data, isLoading } = useHabit(habitProp.id);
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
      <HabitOverviewCards habit={habit} entries={entries} />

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
