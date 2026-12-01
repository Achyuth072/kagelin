"use client";

import { Button } from "@/components/ui/button";
import { useTimerStore } from "@/lib/store/timerStore";
import type { Task } from "@/lib/types/task";

export interface SessionClosurePrompt {
  taskId: string | null;
  durationMinutes: number;
}

interface SessionClosureCardProps {
  prompt: SessionClosurePrompt;
  task: Task | null | undefined;
  onMarkTaskDone: (taskId: string) => void;
  onStartTimer: (taskId?: string) => void;
  onDismiss: () => void;
}

export function SessionClosureCard({
  prompt,
  task,
  onMarkTaskDone,
  onStartTimer,
  onDismiss,
}: SessionClosureCardProps) {
  const prepareSession = useTimerStore((s) => s.prepareSession);
  const setActiveTaskId = useTimerStore((s) => s.setActiveTaskId);

  return (
    <div className="mt-8 max-w-md w-full rounded-xl border border-border bg-card p-4 sm:p-5 text-left shadow-xs">
      <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        SESSION COMPLETE · {prompt.durationMinutes}M
      </p>
      <p className="mt-1.5 text-sm font-medium text-foreground">
        {task?.content ?? "Focus session finished."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {prompt.taskId && !task?.is_completed && (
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
            prepareSession("focus", 15 * 60, targetTaskId);
            onDismiss();
            onStartTimer(targetTaskId ?? undefined);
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
