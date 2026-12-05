"use client";

import Link from "next/link";
import { format } from "date-fns";
import { ArrowUpRight, CheckCircle2, Flame, Moon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HabitWithEntries } from "@/lib/types/habit";
import { deriveHabitsContextSummary } from "@/lib/utils/habitContext";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";
import { ReadableText } from "@/components/encryption/ReadableText";

interface HabitsContextRailProps {
  habits: HabitWithEntries[];
  onSelectHabit?: (habit: HabitWithEntries) => void;
}

const MAX_PENDING_VISIBLE = 6;
const MAX_STREAKS_VISIBLE = 5;

export function HabitsContextRail({
  habits,
  onSelectHabit,
}: HabitsContextRailProps) {
  const currentTime = useCurrentTime(60_000);
  const {
    pendingHabits,
    doneTodayCount,
    averageScore,
    topStreaks,
    activeRestSeason,
  } = deriveHabitsContextSummary(habits, currentTime);

  const visiblePending = pendingHabits.slice(0, MAX_PENDING_VISIBLE);
  const remainingPending = Math.max(
    0,
    pendingHabits.length - visiblePending.length,
  );
  const visibleStreaks = topStreaks.slice(0, MAX_STREAKS_VISIBLE);

  return (
    <aside
      data-testid="habits-context-rail"
      aria-label="Today's habits context"
      className="h-full w-[380px] 2xl:w-[440px] shrink-0 overflow-y-auto scrollbar-hide pt-2 pr-4 md:pr-6 pb-8 pl-2 flex flex-col gap-4"
    >
      {/* Today's Summary */}
      <section
        aria-label="Today's summary"
        className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="type-ui font-medium text-foreground">
            {format(currentTime, "EEEE, MMM d")}
          </h2>
          <span className="type-micro font-mono uppercase tracking-wider text-muted-foreground">
            TODAY
          </span>
        </div>

        <dl className="grid grid-cols-3 rounded-lg bg-secondary/30 border border-border/50 divide-x divide-border/40 text-center">
          <div className="py-2.5 px-2">
            <dd
              data-testid="habits-rail-pending-count"
              className={cn(
                "text-base font-mono font-semibold tabular-nums",
                pendingHabits.length > 0
                  ? "text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {pendingHabits.length}
            </dd>
            <dt className="type-micro text-muted-foreground mt-1">Pending</dt>
          </div>
          <div className="py-2.5 px-2">
            <dd
              data-testid="habits-rail-done-count"
              className="text-base font-mono font-semibold tabular-nums text-foreground"
            >
              {doneTodayCount}
            </dd>
            <dt className="type-micro text-muted-foreground mt-1">Done</dt>
          </div>
          <div className="py-2.5 px-2">
            <dd
              data-testid="habits-rail-avg-score"
              className="text-base font-mono font-semibold tabular-nums text-foreground"
            >
              {averageScore}%
            </dd>
            <dt className="type-micro text-muted-foreground mt-1">Avg Score</dt>
          </div>
        </dl>
      </section>

      {/* Pending Today */}
      <section
        aria-label="Pending today"
        className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 type-ui font-medium text-foreground">
            <CheckCircle2
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span>Pending Today</span>
          </h3>
          <span className="type-micro font-mono tabular-nums text-muted-foreground">
            {pendingHabits.length}
          </span>
        </div>

        {activeRestSeason.isActive && (
          <div
            data-testid="habits-rail-rest-season"
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-border/60 bg-secondary/40 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Moon
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
                aria-hidden="true"
              />
              <span className="truncate font-medium text-foreground">
                Rest season
                {activeRestSeason.note ? ` · ${activeRestSeason.note}` : ""}
              </span>
            </div>
            <span className="type-micro font-mono tabular-nums text-muted-foreground shrink-0">
              {activeRestSeason.count} resting
            </span>
          </div>
        )}

        {visiblePending.length === 0 ? (
          <p className="type-micro text-muted-foreground py-1">
            {activeRestSeason.isActive
              ? "Resting today."
              : "All caught up for today."}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {visiblePending.map((habit) => {
              const content = (
                <>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        habit.color || "hsl(var(--muted-foreground))",
                    }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-foreground font-medium">
                    <ReadableText text={habit.name} />
                  </span>
                </>
              );

              return (
                <li key={habit.id}>
                  {onSelectHabit ? (
                    <button
                      type="button"
                      onClick={() => onSelectHabit(habit)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 -mx-2 rounded-lg text-xs text-left hover:bg-accent transition-colors cursor-pointer"
                    >
                      {content}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 py-1 text-xs">
                      {content}
                    </div>
                  )}
                </li>
              );
            })}
            {remainingPending > 0 && (
              <li className="type-micro font-mono tabular-nums text-muted-foreground pt-1">
                +{remainingPending} more pending
              </li>
            )}
          </ul>
        )}
      </section>

      {/* Active Streaks */}
      <section
        aria-label="Active streaks"
        className="p-4 rounded-xl border border-border/80 bg-card space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 type-ui font-medium text-foreground">
            <Flame
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span>Active Streaks</span>
          </h3>
          <Link
            href="/stats"
            className="type-micro text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 transition-colors"
          >
            <span>Stats</span>
            <ArrowUpRight className="h-3 w-3" strokeWidth={2.25} />
          </Link>
        </div>

        {visibleStreaks.length === 0 ? (
          <p className="type-micro text-muted-foreground py-1">
            Complete a habit to start a streak.
          </p>
        ) : (
          <ul className="space-y-2">
            {visibleStreaks.map(({ habit, streak }) => (
              <li
                key={habit.id}
                className="flex items-center justify-between gap-2.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        habit.color || "hsl(var(--muted-foreground))",
                    }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-foreground font-medium">
                    <ReadableText text={habit.name} />
                  </span>
                </div>
                <span className="type-micro font-mono tabular-nums text-muted-foreground shrink-0">
                  {streak}d
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="type-micro text-muted-foreground/80 px-1">
        Select a habit to inspect, or press{" "}
        <kbd className="font-mono text-foreground">H</kbd> to add one.
      </p>
    </aside>
  );
}
