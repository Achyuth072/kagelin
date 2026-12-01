"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Calendar,
  CalendarArrowUp,
  Check,
  FolderInput,
  Inbox,
  Trash2,
  X,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  useBatchDeleteTasks,
  useBatchUpdateTasks,
} from "@/lib/hooks/useTaskMutations";
import { buildDayCutUpdate } from "@/lib/utils/day-cut";
import type { Project } from "@/lib/types/task";
import { notify } from "@/lib/notify";
import { useMeasuredOffset } from "@/lib/hooks/useMeasuredOffset";

interface BatchTriageBarProps {
  selectedIds: Set<string>;
  projects: Project[];
  onClear: () => void;
}

const ACTION_BTN_CLASS =
  "h-8 px-2.5 rounded-lg text-xs font-medium bg-secondary hover:bg-accent border border-border inline-flex items-center gap-1.5 shrink-0 text-foreground transition-seijaku-fast";

export function BatchTriageBar(props: BatchTriageBarProps) {
  if (props.selectedIds.size === 0) return null;
  return <BatchTriageBarContent {...props} />;
}

function BatchTriageBarContent({
  selectedIds,
  projects,
  onClear,
}: BatchTriageBarProps) {
  const [moveOpen, setMoveOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  useMeasuredOffset(barRef, true, "--batch-triage-offset");
  const batchUpdate = useBatchUpdateTasks();
  const batchDelete = useBatchDeleteTasks();

  const count = selectedIds.size;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !moveOpen) {
        onClear();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClear, moveOpen]);

  const ids = Array.from(selectedIds);
  const label = count === 1 ? "1 task" : `${count} tasks`;
  const activeProjects = projects.filter((p) => !p.is_archived);

  const handleMoveToday = () => {
    batchUpdate.mutate({
      ids,
      updates: buildDayCutUpdate("today"),
    });
    onClear();
    notify.success(`Scheduled ${label} for today`);
  };

  const handleMoveTomorrow = () => {
    batchUpdate.mutate({
      ids,
      updates: buildDayCutUpdate("tomorrow"),
    });
    onClear();
    notify.success(`Scheduled ${label} for tomorrow`);
  };

  const handleMarkDone = () => {
    batchUpdate.mutate({
      ids,
      updates: { is_completed: true },
    });
    onClear();
    notify.success(`Completed ${label}`);
  };

  const handleMoveProject = (projectId: string | null, projectName: string) => {
    setMoveOpen(false);
    batchUpdate.mutate({
      ids,
      updates: { project_id: projectId },
    });
    onClear();
    notify.success(`Moved ${label} to ${projectName}`);
  };

  const handleDelete = () => {
    batchDelete.mutate(ids);
    onClear();
    notify.success(`Deleted ${label}`);
  };

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Batch task actions"
      data-testid="batch-triage-bar"
      className="fixed bottom-[calc(var(--mobile-nav-height)+0.75rem)] md:bottom-[calc(1.5rem+var(--offline-pill-offset,0px))] left-1/2 -translate-x-1/2 z-[var(--z-floating)] max-w-[calc(100vw-2rem)]"
    >
      <div className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-card px-3 py-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <span className="font-mono text-xs tabular-nums text-foreground px-1.5 shrink-0">
          {count} selected
        </span>

        <div className="h-4 w-px bg-border shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={handleMoveToday}
          className={ACTION_BTN_CLASS}
        >
          <Calendar
            className="h-3.5 w-3.5 text-muted-foreground"
            strokeWidth={2.25}
          />
          <span>Today</span>
        </button>

        <button
          type="button"
          onClick={handleMoveTomorrow}
          className={ACTION_BTN_CLASS}
        >
          <CalendarArrowUp
            className="h-3.5 w-3.5 text-muted-foreground"
            strokeWidth={2.25}
          />
          <span>Tomorrow</span>
        </button>

        <button
          type="button"
          onClick={handleMarkDone}
          className={ACTION_BTN_CLASS}
        >
          <Check
            className="h-3.5 w-3.5 text-muted-foreground"
            strokeWidth={2.25}
          />
          <span>Done</span>
        </button>

        <Popover open={moveOpen} onOpenChange={setMoveOpen}>
          <PopoverTrigger asChild>
            <button type="button" className={ACTION_BTN_CLASS}>
              <FolderInput
                className="h-3.5 w-3.5 text-muted-foreground"
                strokeWidth={2.25}
              />
              <span>Move</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="center"
            side="top"
            sideOffset={8}
            className="w-56 p-1.5 bg-popover border border-border-strong rounded-xl"
          >
            <div className="max-h-60 overflow-y-auto flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => handleMoveProject(null, "Inbox")}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-foreground hover:bg-accent text-left transition-colors duration-150"
              >
                <Inbox
                  className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                  strokeWidth={2.25}
                />
                <span className="truncate">Inbox</span>
              </button>
              {activeProjects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() =>
                    handleMoveProject(project.id, project.name ?? "Untitled")
                  }
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-foreground hover:bg-accent text-left transition-colors duration-150"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: project.color }}
                  />
                  <span className="truncate">{project.name ?? "Untitled"}</span>
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        <button
          type="button"
          onClick={handleDelete}
          className="h-8 px-2.5 rounded-lg text-xs font-medium bg-secondary hover:bg-accent border border-border inline-flex items-center gap-1.5 shrink-0 text-destructive transition-colors duration-150"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={2.25} />
          <span>Delete</span>
        </button>

        <div className="h-4 w-px bg-border shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          title="Clear selection (Esc)"
          className="h-8 w-8 rounded-lg inline-flex items-center justify-center shrink-0 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors duration-150"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2.25} />
        </button>
      </div>
    </div>
  );
}
