"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Minus,
  Plus,
  Repeat,
  Timer,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type HabitWithEntries,
} from "@/lib/types/habit";
import {
  selectHabitsToday,
  type HabitsTodayItem,
} from "@/lib/utils/habits-today";
import {
  frequencyProgressLabel,
  showsFrequencyRing,
} from "@/lib/utils/habit-frequency-progress";
import { getContrastingColor } from "@/lib/utils/color";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";
import { useHabitCellActions } from "@/lib/hooks/useHabitCellActions";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { primeHabitFocus } from "@/lib/hooks/useStartTaskFocus";
import { CircularProgress } from "@/components/ui/circular-progress";
import { ReadableText } from "@/components/encryption/ReadableText";
import { HabitQuantityPopover } from "@/components/habits/HabitQuantityPopover";

interface HabitsTodayModuleProps {
  habits: HabitWithEntries[];
  variant?: "rail" | "popover";
  defaultCollapsed?: boolean;
}

export function HabitsTodayModule({
  habits,
  variant = "rail",
  defaultCollapsed = false,
}: HabitsTodayModuleProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const listId = useId();
  const currentTime = useCurrentTime(60_000);
  const todayKey = format(currentTime, "yyyy-MM-dd");
  const { items, doneCount, totalCount } = selectHabitsToday(
    habits,
    currentTime,
  );

  const countLabel = (
    <span
      data-testid="habits-today-count"
      className="type-micro font-mono tabular-nums text-muted-foreground"
    >
      {doneCount}/{totalCount}
    </span>
  );

  const body =
    items.length === 0 ? (
      <p className="type-micro text-muted-foreground py-1">
        No habits due today.
      </p>
    ) : (
      <ul
        id={listId}
        data-testid="habits-today-list"
        className={cn(
          "space-y-1.5",
          variant === "popover" && "max-h-72 overflow-y-auto pr-0.5",
        )}
      >
        {items.map((item) => (
          <HabitsTodayRow key={item.habit.id} item={item} todayKey={todayKey} />
        ))}
      </ul>
    );

  if (variant === "popover") {
    return (
      <div data-testid="habits-today-module" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Repeat
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span className="type-ui font-medium text-foreground">
              Habits Today
            </span>
            {countLabel}
          </div>
          <Link
            href="/habits"
            className="type-micro text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 transition-colors"
          >
            <span>Habits</span>
            <ArrowUpRight className="h-3 w-3" strokeWidth={2.25} />
          </Link>
        </div>
        {body}
      </div>
    );
  }

  return (
    <section
      data-testid="habits-today-module"
      aria-label="Habits Today"
      className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={listId}
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex items-center gap-1.5 type-ui font-medium text-foreground hover:text-foreground/80 transition-colors cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
          ) : (
            <ChevronDown
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
          )}
          <span>Habits Today</span>
          {countLabel}
        </button>
        <Link
          href="/habits"
          className="type-micro text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 transition-colors"
        >
          <span>Habits</span>
          <ArrowUpRight className="h-3 w-3" strokeWidth={2.25} />
        </Link>
      </div>

      {!collapsed && body}
    </section>
  );
}

interface HabitsTodayRowProps {
  item: HabitsTodayItem;
  todayKey: string;
}

function HabitsTodayRow({ item, todayKey }: HabitsTodayRowProps) {
  const { habit, completedToday, todayEntry, progress } = item;
  const { onToggle, onLogValue, onClearValue } = useHabitCellActions(habit);
  const { trigger } = useHaptic();

  const stored = todayEntry?.value ?? null;
  const isMeasurable = habit.habit_type === "measurable";
  const isSkippedOrRest =
    stored === ENTRY_VALUE_SKIPPED || stored === ENTRY_VALUE_REST;
  const showRing = showsFrequencyRing(habit);
  const habitLabel = habit.name ?? "Habit";

  const currentNumericValue = stored !== null && stored >= 0 ? stored : 0;
  const measurableDisplay =
    stored === ENTRY_VALUE_SKIPPED
      ? "Skipped"
      : stored !== null && stored >= 0
        ? habit.target_value != null
          ? `${stored}/${habit.target_value}${habit.unit ? ` ${habit.unit}` : ""}`
          : `${stored}${habit.unit ? ` ${habit.unit}` : ""}`
        : habit.target_value != null
          ? `0/${habit.target_value}${habit.unit ? ` ${habit.unit}` : ""}`
          : "Log";

  return (
    <li
      data-testid={`habits-today-row-${habit.id}`}
      className="flex items-center justify-between gap-2 py-1 px-1.5 -mx-1.5 rounded-lg hover:bg-secondary/40 transition-colors"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {isMeasurable ? (
          <span
            className={cn(
              "h-5 w-5 rounded-full shrink-0 inline-flex items-center justify-center border",
              completedToday
                ? "border-transparent"
                : "border-border-strong bg-transparent",
            )}
            style={
              completedToday
                ? {
                    backgroundColor: habit.color,
                    color: getContrastingColor(habit.color),
                  }
                : { borderColor: habit.color }
            }
            aria-hidden="true"
          >
            {completedToday ? (
              <Check className="h-3 w-3" strokeWidth={2.25} />
            ) : (
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: habit.color }}
              />
            )}
          </span>
        ) : (
          <button
            type="button"
            aria-label={
              completedToday
                ? `Mark ${habitLabel} incomplete`
                : `Complete ${habitLabel}`
            }
            aria-pressed={completedToday}
            onClick={() => onToggle(todayKey)}
            className={cn(
              "h-5 w-5 rounded-full shrink-0 inline-flex items-center justify-center border transition-colors cursor-pointer",
              completedToday
                ? "border-transparent"
                : isSkippedOrRest
                  ? "border-border bg-secondary text-muted-foreground"
                  : "border-border-strong hover:border-foreground/60 bg-transparent",
            )}
            style={
              completedToday
                ? {
                    backgroundColor: habit.color,
                    color: getContrastingColor(habit.color),
                  }
                : undefined
            }
          >
            {completedToday ? (
              <Check className="h-3 w-3" strokeWidth={2.25} />
            ) : isSkippedOrRest ? (
              <Minus className="h-3 w-3" strokeWidth={2.25} />
            ) : null}
          </button>
        )}

        <span
          className={cn(
            "truncate text-xs font-medium",
            completedToday ? "text-muted-foreground" : "text-foreground",
          )}
        >
          <ReadableText text={habit.name} />
        </span>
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
            className="h-6 w-6 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center transition-colors shrink-0"
          >
            <Timer className="h-3 w-3" strokeWidth={2.25} />
          </Link>
        )}

        {showRing && (
          <CircularProgress
            value={progress.completed}
            max={progress.target}
            size={16}
            strokeWidth={2.25}
            color={habit.color}
            label={frequencyProgressLabel(progress)}
          />
        )}

        {isMeasurable && (
          <>
            <HabitQuantityPopover
              stored={stored}
              unit={habit.unit}
              targetValue={habit.target_value}
              onLog={(val) => onLogValue(todayKey, val)}
              onClear={() => onClearValue(todayKey)}
            >
              <button
                type="button"
                aria-label={`Log ${habitLabel}`}
                className={cn(
                  "h-6 px-2 rounded-md border text-[11px] font-mono tabular-nums transition-colors cursor-pointer",
                  completedToday
                    ? "border-border/60 bg-secondary/50 text-foreground"
                    : "border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground",
                )}
              >
                {measurableDisplay}
              </button>
            </HabitQuantityPopover>
            <button
              type="button"
              aria-label={`Increment ${habitLabel}`}
              onClick={() => {
                onLogValue(todayKey, currentNumericValue + 1);
                trigger("success");
              }}
              className="h-6 w-6 rounded-md border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Plus className="h-3 w-3" strokeWidth={2.25} />
            </button>
          </>
        )}
      </div>
    </li>
  );
}
