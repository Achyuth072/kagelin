"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Calendar,
  CalendarArrowUp,
  Check,
  Trash2,
} from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { ReadableText } from "@/components/encryption/ReadableText";
import { useTasks } from "@/lib/hooks/useTasks";
import { useProjects } from "@/lib/hooks/useProjects";
import {
  useBatchUpdateTasks,
  useDeleteTask,
  useUpdateTask,
} from "@/lib/hooks/useTaskMutations";
import { buildDayCutUpdate, getLingeringTasks } from "@/lib/utils/day-cut";
import { formatDueDate } from "./task-utils";
import type { Project, Task } from "@/lib/types/task";
import { notify } from "@/lib/notify";

interface DayCutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface DayCutTallies {
  today: number;
  tomorrow: number;
  someday: number;
  dropped: number;
}

const INITIAL_TALLIES: DayCutTallies = {
  today: 0,
  tomorrow: 0,
  someday: 0,
  dropped: 0,
};

export function DayCutDialog(props: DayCutDialogProps) {
  if (!props.open) return null;
  return <DayCutDialogContent {...props} />;
}

function DayCutDialogContent({ open, onOpenChange }: DayCutDialogProps) {
  const { data: tasks = [] } = useTasks({ projectId: "all" });
  const { data: projects = [] } = useProjects();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const batchUpdateTasks = useBatchUpdateTasks();

  const [queue, setQueue] = useState<Task[]>(() => getLingeringTasks(tasks));
  const [index, setIndex] = useState(0);
  const [tallies, setTallies] = useState<DayCutTallies>(INITIAL_TALLIES);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setQueue(getLingeringTasks(tasks));
      setIndex(0);
      setTallies(INITIAL_TALLIES);
    }
    prevOpenRef.current = open;
  }, [open, tasks]);

  const projectsMap = new Map<string, Project>();
  for (const p of projects) {
    projectsMap.set(p.id, p);
  }

  const remaining = Math.max(0, queue.length - index);
  const currentTask = remaining > 0 ? queue[index] : null;

  const handleScheduleDecision = useCallback(
    (decision: "today" | "tomorrow" | "someday") => {
      if (!currentTask) return;
      updateTask.mutate({
        id: currentTask.id,
        ...buildDayCutUpdate(decision),
      });
      setTallies((prev) => ({
        ...prev,
        [decision]: prev[decision] + 1,
      }));
      setIndex((prev) => prev + 1);
    },
    [currentTask, updateTask],
  );

  const handleDrop = useCallback(() => {
    if (!currentTask) return;
    deleteTask.mutate(currentTask.id);
    setTallies((prev) => ({
      ...prev,
      dropped: prev.dropped + 1,
    }));
    setIndex((prev) => prev + 1);
  }, [currentTask, deleteTask]);

  const handleMoveRemainingToday = () => {
    if (remaining === 0) return;
    const remainingIds = queue.slice(index).map((t) => t.id);
    batchUpdateTasks.mutate({
      ids: remainingIds,
      updates: buildDayCutUpdate("today"),
    });
    setTallies((prev) => ({
      ...prev,
      today: prev.today + remainingIds.length,
    }));
    setIndex(queue.length);
    notify.success(
      `Moved ${remainingIds.length} remaining ${remainingIds.length === 1 ? "task" : "tasks"} to today`,
    );
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (remaining > 0 && currentTask) {
        if (key === "t") {
          e.preventDefault();
          e.stopPropagation();
          handleScheduleDecision("today");
        } else if (key === "m") {
          e.preventDefault();
          e.stopPropagation();
          handleScheduleDecision("tomorrow");
        } else if (key === "s") {
          e.preventDefault();
          e.stopPropagation();
          handleScheduleDecision("someday");
        } else if (key === "x") {
          e.preventDefault();
          e.stopPropagation();
          handleDrop();
        }
      } else if (remaining === 0 && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [
    open,
    remaining,
    currentTask,
    handleScheduleDecision,
    handleDrop,
    onOpenChange,
  ]);

  const summaryParts = [
    tallies.today > 0 ? `${tallies.today} today` : null,
    tallies.tomorrow > 0 ? `${tallies.tomorrow} tomorrow` : null,
    tallies.someday > 0 ? `${tallies.someday} someday` : null,
    tallies.dropped > 0 ? `${tallies.dropped} dropped` : null,
  ].filter(Boolean);

  const taskMetaParts: string[] = [];
  if (currentTask) {
    if (currentTask.do_date) {
      taskMetaParts.push(`Planned ${formatDueDate(currentTask.do_date)}`);
    } else if (currentTask.due_date) {
      taskMetaParts.push(`Due ${formatDueDate(currentTask.due_date)}`);
    }
    const project = currentTask.project_id
      ? projectsMap.get(currentTask.project_id)
      : null;
    taskMetaParts.push(project?.name ?? "Inbox");
    if (currentTask.priority < 4) {
      taskMetaParts.push(`P${currentTask.priority}`);
    }
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-lg bg-card border border-border rounded-xl p-0 overflow-hidden gap-0">
        <ResponsiveDialogHeader className="px-6 pt-5 pb-4 border-b border-border text-left">
          <p className="text-[10px] sm:text-xs font-mono uppercase tracking-wider font-semibold text-brand">
            {remaining > 0
              ? `DAY CUT · ${remaining} REMAINING`
              : "DAY CUT · COMPLETE"}
          </p>
          <ResponsiveDialogTitle className="text-lg font-medium tracking-tight text-foreground mt-1">
            Close lingering work.
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="sr-only">
            Triage lingering tasks into today, tomorrow, someday, or drop them.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {remaining > 0 && currentTask ? (
          <>
            <div className="p-6 flex flex-col gap-5">
              <div className="bg-secondary border border-border rounded-lg p-4">
                <p className="text-base font-medium text-foreground leading-snug break-words">
                  <ReadableText text={currentTask.content} />
                </p>
                {taskMetaParts.length > 0 && (
                  <p className="font-mono text-xs text-muted-foreground mt-2">
                    {taskMetaParts.join(" · ")}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleScheduleDecision("today")}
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
                    onClick={() => handleScheduleDecision("tomorrow")}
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
                    onClick={() => handleScheduleDecision("someday")}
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
                    onClick={handleDrop}
                    className="h-10 px-3 rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
                  >
                    <Trash2
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={2.25}
                    />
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
                onClick={handleMoveRemainingToday}
                className="text-xs font-medium text-muted-foreground hover:text-foreground transition-seijaku-fast"
              >
                Move remaining ({remaining}) to Today
              </button>
            </div>
          </>
        ) : (
          <div className="px-6 py-10 text-center">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
              <Check
                className="h-5 w-5 text-muted-foreground"
                strokeWidth={2.25}
              />
            </div>
            <h3 className="text-base font-medium tracking-tight text-foreground">
              {queue.length === 0
                ? "Nothing lingering."
                : "Yesterday is closed."}
            </h3>
            {summaryParts.length > 0 && (
              <p className="mt-1.5 font-mono text-xs tabular-nums text-muted-foreground">
                {summaryParts.join(" · ")}
              </p>
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="mt-5 inline-flex h-9 items-center justify-center rounded-lg bg-foreground px-4 text-xs font-medium text-background hover:opacity-90 transition-opacity duration-150"
            >
              Done
            </button>
          </div>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
