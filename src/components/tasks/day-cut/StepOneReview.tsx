"use client";

import React from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Plus,
  Repeat,
  Sparkles,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CollapsibleReveal } from "@/components/ui/collapsible-reveal";
import { NoteView } from "@/components/notes/NoteView";
import { ReadableText } from "@/components/encryption/ReadableText";
import { dailyNotePath } from "@/lib/vault/paths";
import type { selectHabitsToday } from "@/lib/utils/habits-today";
import type { Task } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";
import { cn } from "@/lib/utils";

export interface StepOneReviewProps {
  todayKey: string;
  completedToday: Task[];
  loggedWins: string[];
  focusMinutes: number;
  pendingHabits: ReturnType<typeof selectHabitsToday>["items"];
  winInput: string;
  reflectionOpen: boolean;
  onToggleReflection: () => void;
  onWinInputChange: (value: string) => void;
  onLogWinSubmit: (e: React.FormEvent) => void;
  onCheckOffHabit: (habit: HabitWithEntries) => void;
  onContinue: () => void;
}

export function StepOneReview({
  todayKey,
  completedToday,
  loggedWins,
  focusMinutes,
  pendingHabits,
  winInput,
  reflectionOpen,
  onToggleReflection,
  onWinInputChange,
  onLogWinSubmit,
  onCheckOffHabit,
  onContinue,
}: StepOneReviewProps) {
  const totalCompleted = completedToday.length + loggedWins.length;

  return (
    <>
      <div className="p-6 flex flex-col gap-5 max-h-[65dvh] overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-foreground">
            <Check className="h-3.5 w-3.5 text-brand-text" strokeWidth={2.25} />
            {totalCompleted} completed
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-foreground">
            <Clock
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
            />
            {focusMinutes}m focus
          </span>
        </div>

        {(completedToday.length > 0 || loggedWins.length > 0) && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              Completed today
            </p>
            <ul className="space-y-1 max-h-28 overflow-y-auto">
              {completedToday.slice(0, 5).map((task) => (
                <li
                  key={task.id}
                  className="text-xs text-foreground flex items-center gap-2"
                >
                  <Check
                    className="h-3 w-3 text-muted-foreground shrink-0"
                    strokeWidth={2.25}
                  />
                  <span className="truncate">
                    <ReadableText text={task.content} />
                  </span>
                </li>
              ))}
              {loggedWins.map((win, idx) => (
                <li
                  key={`win-${idx}`}
                  className="text-xs text-foreground flex items-center gap-2"
                >
                  <Sparkles
                    className="h-3 w-3 text-brand-text shrink-0"
                    strokeWidth={2.25}
                  />
                  <span className="truncate">{win}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {pendingHabits.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Repeat className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Remaining habits today</span>
            </div>
            <ul className="space-y-1.5">
              {pendingHabits.map((item) => {
                const name = item.habit.name ?? "Habit";
                return (
                  <li key={item.habit.id}>
                    <button
                      type="button"
                      onClick={() => onCheckOffHabit(item.habit)}
                      aria-label={`Check off ${name}`}
                      className="w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/60 hover:bg-accent px-3 py-2 text-left text-xs font-medium text-foreground transition-colors duration-150"
                    >
                      <span className="truncate">
                        <ReadableText text={name} />
                      </span>
                      <Check
                        className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                        strokeWidth={2.25}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <form onSubmit={onLogWinSubmit} className="space-y-1.5">
          <label
            htmlFor="close-day-log-win"
            className="text-xs font-medium text-muted-foreground block"
          >
            Log a win
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="close-day-log-win"
              aria-label="Log a win"
              value={winInput}
              onChange={(e) => onWinInputChange(e.target.value)}
              placeholder="Record an unplanned win..."
              className="h-9 text-xs"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={!winInput.trim()}
              className="h-9 shrink-0"
            >
              <Plus className="h-3.5 w-3.5 mr-1" strokeWidth={2.25} />
              Log win
            </Button>
          </div>
        </form>

        <div className="space-y-2 border-t border-border/60 pt-4">
          <button
            type="button"
            aria-expanded={reflectionOpen}
            onClick={onToggleReflection}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/80 bg-secondary/40 px-3 py-2 text-left text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
              <span>Add a daily reflection…</span>
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                reflectionOpen && "rotate-180",
              )}
              strokeWidth={2.25}
            />
          </button>
          <CollapsibleReveal open={reflectionOpen}>
            <div className="pt-2">
              <NoteView
                path={dailyNotePath(todayKey)}
                dailyDate={todayKey}
                showLedger={false}
                toolbarBgClassName="bg-card"
                placeholder="Write a brief reflection on today…"
              />
            </div>
          </CollapsibleReveal>
        </div>
      </div>

      <div className="px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex items-center justify-end">
        <Button type="button" onClick={onContinue} className="text-xs">
          Continue
        </Button>
      </div>
    </>
  );
}
