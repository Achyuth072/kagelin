"use client";

import React from "react";
import {
  Archive,
  Calendar,
  CalendarArrowUp,
  Check,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReadableText } from "@/components/encryption/ReadableText";
import { FirstStepForm } from "@/components/tasks/shared/FirstStepForm";
import { formatDueDate } from "@/components/tasks/task-utils";
import type { Project, Task } from "@/lib/types/task";

export interface StepTwoTriageProps {
  queueLength: number;
  remaining: number;
  currentTask: Task | null;
  projectsMap: Map<string, Project>;
  summaryParts: (string | null)[];
  stepFormOpen: boolean;
  stepInput: string;
  onOpenStepForm: () => void;
  onStepInputChange: (value: string) => void;
  onBreakIntoStepSubmit: (e: React.FormEvent) => void;
  onScheduleDecision: (decision: "today" | "tomorrow" | "someday") => void;
  onDrop: () => void;
  onMoveRemainingToday: () => void;
  onContinue: () => void;
}

export function StepTwoTriage({
  queueLength,
  remaining,
  currentTask,
  projectsMap,
  summaryParts,
  stepFormOpen,
  stepInput,
  onOpenStepForm,
  onStepInputChange,
  onBreakIntoStepSubmit,
  onScheduleDecision,
  onDrop,
  onMoveRemainingToday,
  onContinue,
}: StepTwoTriageProps) {
  if (remaining === 0 || !currentTask) {
    return (
      <div className="px-6 py-10 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
          <Check className="h-5 w-5 text-muted-foreground" strokeWidth={2.25} />
        </div>
        <h3 className="text-base font-medium tracking-tight text-foreground">
          {queueLength === 0
            ? "Nothing unfinished to triage."
            : "Unfinished work triaged."}
        </h3>
        {summaryParts.length > 0 && (
          <p className="mt-1.5 font-mono text-xs tabular-nums text-muted-foreground">
            {summaryParts.join(" · ")}
          </p>
        )}
        <Button type="button" onClick={onContinue} className="mt-5 text-xs">
          Continue
        </Button>
      </div>
    );
  }

  const taskMetaParts: string[] = [];
  if (currentTask.do_date) {
    taskMetaParts.push(`Planned ${formatDueDate(currentTask.do_date)}`);
  }
  if (currentTask.due_date) {
    taskMetaParts.push(`Due ${formatDueDate(currentTask.due_date)}`);
  }
  const project = currentTask.project_id
    ? projectsMap.get(currentTask.project_id)
    : null;
  taskMetaParts.push(project?.name ?? "Inbox");
  if (currentTask.priority < 4) {
    taskMetaParts.push(`P${currentTask.priority}`);
  }

  const postponeCount = currentTask.postpone_count ?? 0;

  return (
    <>
      <div className="p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
          <span>{remaining} REMAINING</span>
          {postponeCount >= 3 && (
            <span
              data-testid="triage-postpone-tally"
              className="tabular-nums text-muted-foreground"
            >
              {postponeCount}×
            </span>
          )}
        </div>

        <div className="bg-secondary border border-border rounded-lg p-4 space-y-2.5">
          <p className="text-base font-medium text-foreground leading-snug break-words">
            <ReadableText text={currentTask.content} />
          </p>
          {taskMetaParts.length > 0 && (
            <p className="font-mono text-xs text-muted-foreground">
              {taskMetaParts.join(" · ")}
            </p>
          )}
          {currentTask.due_date && (
            <p className="text-xs text-muted-foreground">
              Someday clears Do Date only — Due Date (
              {formatDueDate(currentTask.due_date)}) stays intact.
            </p>
          )}

          {postponeCount >= 3 && (
            <div className="pt-1">
              {!stepFormOpen ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenStepForm}
                  className="h-9 sm:h-7 text-xs"
                >
                  Break into a Step
                </Button>
              ) : (
                <FirstStepForm
                  value={stepInput}
                  onChange={onStepInputChange}
                  onSubmit={onBreakIntoStepSubmit}
                  submitLabel="Add Step"
                  size="sm"
                  className="pt-1"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => onScheduleDecision("today")}
              className="h-10 px-3 rounded-lg bg-secondary hover:bg-accent border border-border text-xs font-medium text-foreground inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <Calendar
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
              />
              <span>Today</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-muted-foreground bg-card border border-border rounded px-1 py-0.5 leading-none">
                T
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onScheduleDecision("tomorrow")}
              className="h-10 px-3 rounded-lg bg-secondary hover:bg-accent border border-border text-xs font-medium text-foreground inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <CalendarArrowUp
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
              />
              <span>Tomorrow</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-muted-foreground bg-card border border-border rounded px-1 py-0.5 leading-none">
                M
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onScheduleDecision("someday")}
              className="h-10 px-3 rounded-lg bg-secondary hover:bg-accent border border-border text-xs font-medium text-foreground inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <Archive
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
              />
              <span>Someday</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-muted-foreground bg-card border border-border rounded px-1 py-0.5 leading-none">
                S
              </kbd>
            </button>

            <button
              type="button"
              onClick={onDrop}
              className="h-10 px-3 rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
              <span>Drop</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-destructive-foreground/90 bg-destructive-foreground/15 border border-destructive-foreground/25 rounded px-1 py-0.5 leading-none">
                X
              </kbd>
            </button>
          </div>

          <p className="text-xs text-muted-foreground text-center">
            Dropping unneeded work is progress.
          </p>
        </div>
      </div>

      <div className="px-6 py-3.5 border-t border-border/80 bg-background flex items-center justify-end">
        <button
          type="button"
          onClick={onMoveRemainingToday}
          className="min-h-9 sm:min-h-0 px-2 -mx-2 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground transition-seijaku-fast"
        >
          Move remaining ({remaining}) to Today
        </button>
      </div>
    </>
  );
}
