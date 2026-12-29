"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { Card } from "@/components/ui/card";
import { HabitHeatmap } from "./HabitHeatmap";
import { HabitQuantityPopover } from "./HabitQuantityPopover";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useHabitCellActions } from "@/lib/hooks/useHabitCellActions";
import type { HabitWithEntries } from "@/lib/hooks/useHabits";
import { BarChart2, Check, Pause, Plus, LucideIcon } from "lucide-react";
import { format } from "date-fns";
import { useHorizontalScroll } from "@/lib/hooks/useHorizontalScroll";
import { getCurrentStreak } from "@/lib/utils/habit-streak";
import { getContrastingColor } from "@/lib/utils/color";
import { dayValue } from "@/lib/utils/habit-score";
import { ENTRY_VALUE_REST, ENTRY_VALUE_SKIPPED } from "@/lib/types/habit";
import { entryStateName } from "@/lib/utils/habit-entry-cycle";
import { useEntryAnnouncement } from "@/lib/hooks/useEntryAnnouncement";
import {
  getFrequencyProgress,
  frequencyProgressLabel,
  showsFrequencyRing,
  isOnceEveryDDays,
  getLastDoneNext,
  lastDoneNextLabel,
} from "@/lib/utils/habit-frequency-progress";
import { CircularProgress } from "@/components/ui/circular-progress";
import { ReadableText } from "@/components/encryption/ReadableText";
import { isUnreadable } from "@/lib/crypto/unreadable";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useUiStore } from "@/lib/store/uiStore";
import { cn } from "@/lib/utils";

interface HabitCardProps {
  habit: HabitWithEntries;
  icon?: LucideIcon;
  onToggle?: () => void;
  onEdit?: () => void;
  onViewInsights?: () => void;
}

export const HabitCard = React.memo(function HabitCard({
  habit,
  icon: Icon,
  onToggle,
  onEdit,
  onViewInsights,
}: HabitCardProps) {
  const isMobile = useIsMobile();
  const density = useUiStore((s) => s.density);
  const {
    onToggle: toggleDate,
    onLogValue,
    onClearValue,
  } = useHabitCellActions(habit);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const horizontalScrollRef = useHorizontalScroll();
  const hasAutoScrolled = useRef(false);

  const setScrollRef = useCallback((node: HTMLDivElement | null) => {
    (
      scrollContainerRef as React.MutableRefObject<HTMLDivElement | null>
    ).current = node;
  }, []);

  useEffect(() => {
    const node = scrollContainerRef.current;
    if (!node) return;
    if (!isMobile) {
      horizontalScrollRef(node);
      return () => horizontalScrollRef(null);
    }
  }, [isMobile, horizontalScrollRef]);

  useLayoutEffect(() => {
    if (hasAutoScrolled.current) return;

    const frame = requestAnimationFrame(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollLeft =
          scrollContainerRef.current.scrollWidth;
        hasAutoScrolled.current = true;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [habit.entries]);

  const now = new Date();
  const today = format(now, "yyyy-MM-dd");
  const todayStored =
    habit.entries.find((e) => e.date === today)?.value ?? null;
  const isMeasurable = habit.habit_type === "measurable";
  const isCompletedToday =
    todayStored !== null && dayValue(todayStored, habit) >= 1;
  const isSkippedToday = todayStored === ENTRY_VALUE_SKIPPED;
  const isRestToday = todayStored === ENTRY_VALUE_REST;
  const todayStateText = entryStateName(todayStored, habit);
  const todayLabel = `Today, ${format(now, "EEEE MMM d")}, ${todayStateText}${isMeasurable ? " — log amount" : ""}`;
  const { liveRegion, onActivate } = useEntryAnnouncement(
    todayStored,
    todayStateText,
  );

  const totalCompletions = habit.entries.filter(
    (e) => dayValue(e.value, habit) >= 1,
  ).length;
  const currentStreak = getCurrentStreak(habit, habit.entries);

  const showLastDoneNext = isOnceEveryDDays(habit);
  const showFrequencyRing = showsFrequencyRing(habit);
  const frequencyProgress = showFrequencyRing
    ? getFrequencyProgress(habit, habit.entries)
    : null;
  const lastDoneNext = showLastDoneNext
    ? getLastDoneNext(habit, habit.entries)
    : null;

  const handleToggle = () => {
    if (onToggle) {
      onToggle();
      return;
    }

    toggleDate(today);
  };

  // before:-inset-1 widens the 36px button to a 44px tap target.
  const renderTodayButton = (
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void,
  ) => (
    <button
      onClick={onClick}
      className={`relative h-9 w-9 rounded-lg flex items-center justify-center transition-seijaku-fast active:scale-95 shrink-0 before:absolute before:-inset-1 before:content-[''] ${
        isCompletedToday
          ? "bg-primary text-primary-foreground"
          : isRestToday
            ? "bg-secondary border-2 border-dashed border-border-strong text-muted-foreground hover:bg-secondary/80"
            : "bg-secondary border-2 border-border hover:border-foreground hover:bg-secondary/80 text-muted-foreground hover:text-foreground"
      }`}
      style={isCompletedToday ? { backgroundColor: habit.color } : undefined}
      aria-label={todayLabel}
      title={isRestToday ? "Resting" : todayStateText}
    >
      {isCompletedToday ? (
        <Check
          className="w-5 h-5"
          strokeWidth={2.25}
          style={{ color: getContrastingColor(habit.color) }}
        />
      ) : isRestToday || isSkippedToday ? (
        <Pause className="w-4 h-4" strokeWidth={2.25} />
      ) : (
        <Plus className="w-5 h-5" strokeWidth={2.25} />
      )}
    </button>
  );

  return (
    <Card
      onClick={onEdit}
      className={cn(
        "bg-card border border-border rounded-xl overflow-hidden shadow-none transition-seijaku-fast hover:border-border-strong hover:shadow-sm cursor-pointer active:scale-[0.995] min-w-0",
        density === "compact" ? "p-3 sm:p-3.5" : "p-4 sm:p-5",
      )}
    >
      <div
        className={cn(
          "flex flex-col",
          density === "compact" ? "gap-2.5" : "gap-4",
        )}
      >
        <div
          className={cn(
            "flex flex-col",
            density === "compact" ? "gap-2" : "gap-3",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold tracking-tight text-foreground flex items-center gap-2.5 min-w-0">
                {Icon && (
                  <Icon
                    className="w-5 h-5 shrink-0"
                    strokeWidth={2.25}
                    style={{ color: habit.color }}
                  />
                )}
                <span className="truncate">
                  <ReadableText text={habit.name} />
                </span>
              </h3>
              {(habit.description || isUnreadable(habit, "description")) && (
                <p className="text-[13px] text-muted-foreground mt-1 truncate leading-relaxed font-medium">
                  <ReadableText text={habit.description} />
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onViewInsights && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onViewInsights();
                  }}
                  className="relative w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-muted-foreground hover:bg-secondary/60 hover:text-foreground transition-seijaku-fast active:scale-95 before:absolute before:-inset-1 before:content-['']"
                  aria-label="View insights"
                >
                  <BarChart2 className="w-4 h-4" strokeWidth={2.25} />
                </button>
              )}
              {isMeasurable ? (
                <HabitQuantityPopover
                  stored={todayStored}
                  unit={habit.unit}
                  targetValue={habit.target_value}
                  onLog={(value) => onLogValue(today, value)}
                  onClear={() => onClearValue(today)}
                >
                  {renderTodayButton((e) => {
                    e.stopPropagation();
                    onActivate();
                  })}
                </HabitQuantityPopover>
              ) : (
                renderTodayButton((e) => {
                  e.stopPropagation();
                  onActivate();
                  handleToggle();
                })
              )}
              {liveRegion}
            </div>
          </div>

          <div className="flex items-center gap-2 text-[13px] font-medium tabular-nums text-muted-foreground">
            {lastDoneNext ? (
              <>
                <span className="font-medium text-foreground/70">
                  {lastDoneNextLabel(lastDoneNext)}
                </span>
                <span className="text-foreground/25" aria-hidden="true">
                  ·
                </span>
              </>
            ) : (
              frequencyProgress && (
                <>
                  <span className="flex items-center gap-1.5">
                    <CircularProgress
                      value={frequencyProgress.completed}
                      max={frequencyProgress.target}
                      size={18}
                      strokeWidth={2.5}
                      color={habit.color}
                      label={frequencyProgressLabel(frequencyProgress)}
                    />
                    <span className="font-semibold text-foreground/90">
                      {frequencyProgress.completed}/{frequencyProgress.target}
                    </span>
                  </span>
                  <span className="text-foreground/25" aria-hidden="true">
                    ·
                  </span>
                </>
              )
            )}
            <span>
              <span className="font-semibold text-foreground/90">
                <AnimatedNumber value={currentStreak} />
              </span>{" "}
              streak
            </span>
            <span className="text-foreground/25" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="font-semibold text-foreground/90">
                {totalCompletions}
              </span>{" "}
              total
            </span>
          </div>
        </div>

        <div
          ref={setScrollRef}
          tabIndex={0}
          role="region"
          aria-label="Habit completion heatmap"
          className="w-full overflow-x-auto pb-1 scrollbar-hide min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          <HabitHeatmap
            entries={habit.entries}
            color={habit.color}
            blockSize={isMobile ? 10 : 14}
            blockMargin={2}
            startDate={habit.start_date ?? undefined}
            habit={habit}
          />
        </div>
      </div>
    </Card>
  );
});
