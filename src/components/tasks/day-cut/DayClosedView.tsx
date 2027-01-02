"use client";

import { useState } from "react";
import * as m from "motion/react-m";
import { useReducedMotion } from "motion/react";
import { format } from "date-fns";
import { ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveDialogTitle } from "@/components/ui/responsive-dialog";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { CollapsibleReveal } from "@/components/ui/collapsible-reveal";
import { ReadableText } from "@/components/encryption/ReadableText";
import { SEIJAKU_SPRING } from "@/lib/motion";
import type { Task } from "@/lib/types/task";
import { cn } from "@/lib/utils";

function formatFocusDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

export interface DayClosedViewProps {
  now: Date;
  completedCount: number;
  focusMinutes: number;
  habitsDone: number;
  habitsTotal: number;
  anchors: Task[];
  lingeringCount: number;
  fullCanvas: boolean;
  onEditAnchors: () => void;
  onTriageNew: () => void;
  onRerunRitual: () => void;
  onDone: () => void;
}

function DayClosedSeal({
  size,
  animate,
}: {
  size: "md" | "lg";
  animate: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = animate && !prefersReducedMotion;

  return (
    <m.div
      initial={shouldAnimate ? { scale: 0.92, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      transition={SEIJAKU_SPRING}
      className={cn(
        "mx-auto flex items-center justify-center rounded-full border border-border-strong bg-secondary",
        size === "lg" ? "h-14 w-14" : "h-11 w-11",
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        className={cn("text-brand-text", size === "lg" ? "h-6 w-6" : "h-5 w-5")}
      >
        <m.path
          d="M5 12.5 9.5 17 19 7.5"
          stroke="currentColor"
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={shouldAnimate ? { pathLength: 0, opacity: 0 } : false}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ ...SEIJAKU_SPRING, delay: 0.08 }}
        />
      </svg>
    </m.div>
  );
}

export function DayClosedView({
  now,
  completedCount,
  focusMinutes,
  habitsDone,
  habitsTotal,
  anchors,
  lingeringCount,
  fullCanvas,
  onEditAnchors,
  onTriageNew,
  onRerunRitual,
  onDone,
}: DayClosedViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [actionsOpen, setActionsOpen] = useState(false);

  if (fullCanvas) {
    const fullDate = format(now, "EEEE, MMMM d").toUpperCase();
    return (
      <div
        data-testid="day-closed-full-canvas"
        onClick={onDone}
        className="relative flex min-h-full w-full flex-col items-center justify-center px-6 pt-[calc(3rem+env(safe-area-inset-top))] pb-[calc(3rem+env(safe-area-inset-bottom))]"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDone();
          }}
          aria-label="Close"
          className="absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors duration-150"
        >
          <X className="h-4 w-4" strokeWidth={2.25} />
        </button>

        <m.div
          onClick={(e) => e.stopPropagation()}
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: 12, scale: 0.98 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ ...SEIJAKU_SPRING, delay: 0.04 }}
          className="w-full max-w-md text-center"
        >
          <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-muted-foreground">
            {fullDate} · DAY CLOSED
          </p>

          <div className="mt-7">
            <DayClosedSeal size="lg" animate={true} />
          </div>

          <ResponsiveDialogTitle className="mt-6 type-h1 text-foreground">
            You&apos;re done for today.
          </ResponsiveDialogTitle>
          <p className="mt-2 text-sm text-muted-foreground">
            {anchors.length > 0
              ? "Everything unfinished has a home. Tomorrow is already set."
              : "Everything unfinished has a home."}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-y border-border py-4 font-mono text-xs tabular-nums text-muted-foreground">
            <span>
              <AnimatedNumber
                value={completedCount}
                className="text-foreground font-medium"
              />{" "}
              completed
            </span>
            <span>
              <strong className="text-foreground font-medium">
                {formatFocusDuration(focusMinutes)}
              </strong>{" "}
              focus
            </span>
            {habitsTotal > 0 && (
              <span>
                <strong className="text-foreground font-medium">
                  {habitsDone}/{habitsTotal}
                </strong>{" "}
                habits
              </span>
            )}
          </div>

          <div className="mt-8 text-left rounded-xl border border-border bg-card p-5 space-y-3">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] font-semibold text-muted-foreground">
              Tomorrow&apos;s anchors
            </p>
            {anchors.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No anchors picked for tomorrow.
              </p>
            ) : (
              <ol className="space-y-2.5">
                {anchors.map((task, idx) => (
                  <li
                    key={task.id}
                    className="flex items-center gap-3 text-sm text-foreground"
                  >
                    <span className="h-5 w-5 shrink-0 rounded-full border border-border-strong bg-secondary text-brand-text inline-flex items-center justify-center font-mono text-[10px] tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="truncate font-medium">
                      <ReadableText text={task.content} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="mt-8 flex flex-col items-center gap-3">
            <Button
              type="button"
              onClick={onDone}
              className="min-h-11 sm:min-h-9 px-6 text-xs"
            >
              Return to workspace
            </Button>
            <div className="flex flex-wrap items-center justify-center gap-x-4 sm:gap-x-2 gap-y-0 text-xs text-muted-foreground">
              {lingeringCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={onTriageNew}
                    className="min-h-11 sm:min-h-0 px-1.5 hover:text-foreground transition-colors"
                  >
                    Triage {lingeringCount} new
                  </button>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                </>
              )}
              <button
                type="button"
                onClick={onEditAnchors}
                className="min-h-11 sm:min-h-0 px-1.5 hover:text-foreground transition-colors"
              >
                Edit tomorrow&apos;s anchors
              </button>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <button
                type="button"
                onClick={onRerunRitual}
                className="min-h-11 sm:min-h-0 px-1.5 hover:text-foreground transition-colors"
              >
                Re-run ritual
              </button>
            </div>
            <p className="hidden sm:block text-[11px] font-mono text-muted-foreground mt-1">
              Press Enter or Esc to dismiss
            </p>
          </div>
        </m.div>
      </div>
    );
  }

  const shortStamp = format(now, "EEE · MMM d").toUpperCase();

  return (
    <div data-testid="day-closed-folio">
      <div className="px-7 pt-8 pb-6 text-center max-h-[65dvh] overflow-y-auto">
        <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-muted-foreground">
          {shortStamp} · CLOSED
        </p>

        <div className="mt-5">
          <DayClosedSeal size="md" animate={false} />
        </div>

        <ResponsiveDialogTitle className="mt-4 type-h2 text-foreground">
          Day closed.
        </ResponsiveDialogTitle>
        <p className="mt-1 text-xs text-muted-foreground">
          {anchors.length > 0
            ? "Tomorrow's first step is ready."
            : "Everything's wrapped for today."}
        </p>

        <div
          className={cn(
            "mt-6 grid divide-x divide-border border-y border-border py-3 font-mono tabular-nums",
            habitsTotal > 0 ? "grid-cols-3" : "grid-cols-2",
          )}
        >
          <div>
            <p className="text-base font-medium text-foreground">
              <AnimatedNumber value={completedCount} />
            </p>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">
              Completed
            </p>
          </div>
          <div>
            <p className="text-base font-medium text-foreground">
              {formatFocusDuration(focusMinutes)}
            </p>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">
              Focus
            </p>
          </div>
          {habitsTotal > 0 && (
            <div>
              <p className="text-base font-medium text-foreground">
                {habitsDone}/{habitsTotal}
              </p>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">
                Habits
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 text-left border-l-2 border-brand/40 pl-3.5 space-y-2">
          <p className="text-[10px] font-mono uppercase tracking-wider font-semibold text-muted-foreground">
            Tomorrow&apos;s anchors
          </p>
          {anchors.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No anchors picked for tomorrow.
            </p>
          ) : (
            <ol className="space-y-1.5">
              {anchors.map((task, idx) => (
                <li
                  key={task.id}
                  className="flex items-baseline gap-2 text-xs text-foreground"
                >
                  <span className="font-mono text-[10px] text-brand-text tabular-nums">
                    0{idx + 1}
                  </span>
                  <span className="truncate font-medium">
                    <ReadableText text={task.content} />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="border-t border-border/80 bg-background px-7 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={actionsOpen}
            onClick={() => setActionsOpen((prev) => !prev)}
            className="min-h-11 sm:min-h-0 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <span>Edit or re-run</span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform duration-150",
                actionsOpen && "rotate-180",
              )}
              strokeWidth={2.25}
            />
          </button>
          <Button
            type="button"
            onClick={onDone}
            className="min-h-11 sm:min-h-9 text-xs px-5"
          >
            Done
          </Button>
        </div>

        <CollapsibleReveal open={actionsOpen}>
          <div className="mt-2.5 pt-2.5 border-t border-border/80 flex flex-col sm:flex-row sm:flex-wrap gap-0.5 sm:gap-2">
            {lingeringCount > 0 && (
              <button
                type="button"
                onClick={onTriageNew}
                className="flex h-11 sm:h-7 w-full sm:w-auto items-center justify-between sm:justify-center rounded-lg sm:rounded-md px-2.5 -mx-2.5 sm:mx-0 sm:border sm:border-border sm:bg-card text-xs font-medium text-foreground hover:bg-accent transition-colors duration-150"
              >
                <span>Triage {lingeringCount} new</span>
                <span
                  aria-hidden="true"
                  className="font-mono text-[10px] text-muted-foreground sm:hidden"
                >
                  Step 2
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onEditAnchors}
              className="flex h-11 sm:h-7 w-full sm:w-auto items-center justify-between sm:justify-center rounded-lg sm:rounded-md px-2.5 -mx-2.5 sm:mx-0 sm:border sm:border-border sm:bg-card text-xs font-medium text-foreground hover:bg-accent transition-colors duration-150"
            >
              <span>Edit tomorrow&apos;s anchors</span>
              <span
                aria-hidden="true"
                className="font-mono text-[10px] text-muted-foreground sm:hidden"
              >
                Step 3
              </span>
            </button>
            <button
              type="button"
              onClick={onRerunRitual}
              className="flex h-11 sm:h-7 w-full sm:w-auto items-center justify-between sm:justify-center rounded-lg sm:rounded-md px-2.5 -mx-2.5 sm:mx-0 sm:border sm:border-border sm:bg-card text-xs font-medium text-foreground hover:bg-accent transition-colors duration-150"
            >
              <span>Re-run ritual</span>
              <span
                aria-hidden="true"
                className="font-mono text-[10px] text-muted-foreground sm:hidden"
              >
                Step 1
              </span>
            </button>
          </div>
        </CollapsibleReveal>
      </div>
    </div>
  );
}
