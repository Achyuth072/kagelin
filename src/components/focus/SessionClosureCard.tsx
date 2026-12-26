"use client";

import { useState } from "react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/number-field";
import { useTimerStore } from "@/lib/store/timerStore";
import { convertMinutesToHabitUnit } from "@/lib/utils/habit-focus";
import type { Task } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";

export interface SessionClosurePrompt {
  taskId: string | null;
  habitId?: string | null;
  durationMinutes: number;
}

interface SessionClosureCardProps {
  prompt: SessionClosurePrompt;
  task: Task | null | undefined;
  habit?: HabitWithEntries | null | undefined;
  onMarkTaskDone: (taskId: string) => void;
  onLogHabitEntry?: (habitId: string, value: number) => void;
  onStartTimer: (taskId?: string, habitId?: string) => void;
  onDismiss: () => void;
}

export function SessionClosureCard({
  prompt,
  task,
  habit,
  onMarkTaskDone,
  onLogHabitEntry,
  onStartTimer,
  onDismiss,
}: SessionClosureCardProps) {
  const prepareSession = useTimerStore((s) => s.prepareSession);
  const setActiveTaskId = useTimerStore((s) => s.setActiveTaskId);
  const setActiveHabitId = useTimerStore((s) => s.setActiveHabitId);
  const [customQuantity, setCustomQuantity] = useState<number | null>(null);

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const todayEntry = habit?.entries.find((e) => e.date === todayStr);
  const todayValue = todayEntry && todayEntry.value > 0 ? todayEntry.value : 0;
  const isBooleanHabitDone =
    habit?.habit_type !== "measurable" && todayEntry?.value === 1;
  const timeUnitDelta =
    habit?.habit_type === "measurable" && habit.target_type !== "at_most"
      ? convertMinutesToHabitUnit(prompt.durationMinutes, habit.unit)
      : null;

  return (
    <div className="mt-8 max-w-md w-full rounded-xl border border-border bg-card p-4 sm:p-5 text-left shadow-xs">
      <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        SESSION COMPLETE · {prompt.durationMinutes}M
      </p>
      <p className="mt-1.5 text-sm font-medium text-foreground">
        {task?.content ?? habit?.name ?? "Focus session finished."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {prompt.taskId && task && !task.is_completed && (
          <Button
            type="button"
            size="sm"
            className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 bg-brand text-brand-foreground hover:bg-brand/90 touch-manipulation"
            onClick={() => {
              if (!prompt.taskId) return;
              onMarkTaskDone(prompt.taskId);
              setActiveTaskId(null);
              onDismiss();
            }}
          >
            Mark task done
          </Button>
        )}
        {prompt.habitId &&
          habit &&
          onLogHabitEntry &&
          (habit.habit_type === "measurable" ? (
            habit.target_type === "at_most" ? null : (
              <>
                {timeUnitDelta && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 bg-brand text-brand-foreground hover:bg-brand/90 touch-manipulation"
                    onClick={() => {
                      if (!prompt.habitId) return;
                      onLogHabitEntry(
                        prompt.habitId,
                        Math.round((todayValue + timeUnitDelta.amount) * 100) /
                          100,
                      );
                      onDismiss();
                    }}
                  >
                    {timeUnitDelta.label}
                  </Button>
                )}
                <div className="flex items-center gap-1.5">
                  <NumberField
                    aria-label="Habit quantity"
                    min={0}
                    step={1}
                    showSteppers={false}
                    scrub={false}
                    placeholder={habit.unit || "Qty"}
                    value={customQuantity}
                    onValueChange={(val) => setCustomQuantity(val)}
                    className="w-20"
                    inputClassName="h-9 sm:h-8 text-xs font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant={timeUnitDelta ? "secondary" : "default"}
                    disabled={customQuantity === null || customQuantity <= 0}
                    className={
                      timeUnitDelta
                        ? "h-9 sm:h-8 min-h-[36px] sm:min-h-8 border border-border bg-secondary text-foreground hover:bg-accent touch-manipulation"
                        : "h-9 sm:h-8 min-h-[36px] sm:min-h-8 bg-brand text-brand-foreground hover:bg-brand/90 touch-manipulation"
                    }
                    onClick={() => {
                      if (
                        !prompt.habitId ||
                        customQuantity === null ||
                        customQuantity <= 0
                      )
                        return;
                      onLogHabitEntry(
                        prompt.habitId,
                        todayValue + customQuantity,
                      );
                      onDismiss();
                    }}
                  >
                    Log
                  </Button>
                </div>
              </>
            )
          ) : (
            !isBooleanHabitDone && (
              <Button
                type="button"
                size="sm"
                className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 bg-brand text-brand-foreground hover:bg-brand/90 touch-manipulation"
                onClick={() => {
                  if (!prompt.habitId) return;
                  onLogHabitEntry(prompt.habitId, 1);
                  setActiveHabitId(null);
                  onDismiss();
                }}
              >
                Log habit done
              </Button>
            )
          ))}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 border border-border bg-secondary text-foreground hover:bg-accent touch-manipulation"
          onClick={() => {
            prepareSession("shortBreak", 5 * 60);
            onDismiss();
            onStartTimer();
          }}
        >
          5m pause
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 border border-border bg-secondary text-foreground hover:bg-accent touch-manipulation"
          onClick={() => {
            const targetTaskId = prompt.taskId;
            const targetHabitId = prompt.habitId ?? null;
            prepareSession("focus", 15 * 60, targetTaskId, targetHabitId);
            onDismiss();
            onStartTimer(targetTaskId ?? undefined, targetHabitId ?? undefined);
          }}
        >
          +15m
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 text-muted-foreground hover:text-foreground hover:bg-accent touch-manipulation"
          onClick={onDismiss}
        >
          Close
        </Button>
      </div>
    </div>
  );
}
