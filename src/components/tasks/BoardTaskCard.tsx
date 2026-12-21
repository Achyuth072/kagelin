"use client";

import React from "react";
import { ExternalLink, Moon, Play, Trash2 } from "lucide-react";
import { RecurringCalDavBadge } from "./RecurringCalDavBadge";
import { TaskCheckbox } from "./TaskCheckbox";
import { StepProgressBadge } from "./StepProgressBadge";
import { PriorityGlyph } from "./PriorityGlyph";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/types/task";
import { getTaskTemporalProminence, taskDomId } from "./task-utils";
import { DoDateChip } from "./shared/DoDateChip";
import { DueDateChip } from "./shared/DueDateChip";
import { PostponeTally } from "./shared/PostponeTally";
import { ProjectChip } from "./shared/ProjectChip";
import { ReadableText } from "@/components/encryption/ReadableText";
import { useUiStore } from "@/lib/store/uiStore";
import { getFirstTaskLink } from "@/lib/utils/link-utils";

interface BoardTaskCardProps {
  task: Task;
  project: { color: string; name: string | null } | undefined;
  handleComplete: (checked: boolean) => void;
  handlePlayFocus: (e: React.MouseEvent) => void;
  onDeleteRequest?: (e: React.MouseEvent) => void;
  onClick?: () => void;
  shouldAnimate?: boolean;
  toggleExpand?: (e: React.MouseEvent) => void;
  isExpanded?: boolean;
  isKeyboardSelected?: boolean;
  isInspected?: boolean;
  isOverlay?: boolean;
}

export function BoardTaskCard({
  task,
  project,
  handleComplete,
  handlePlayFocus,
  onDeleteRequest,
  onClick,
  shouldAnimate,
  isKeyboardSelected,
  isInspected = false,
  isOverlay = false,
}: BoardTaskCardProps) {
  const density = useUiStore((s) => s.density);
  const taskLink = getFirstTaskLink(task);
  const isSelected = Boolean(isKeyboardSelected || isInspected);
  const temporalProminence = getTaskTemporalProminence(task);
  const isDeferredInk =
    !task.is_completed && temporalProminence === "deferred" && !isSelected;

  return (
    <div
      id={isOverlay ? undefined : taskDomId(task.id)}
      role="gridcell"
      aria-selected={isKeyboardSelected}
      aria-current={isSelected ? "true" : undefined}
      data-vim-focused={isKeyboardSelected ? "true" : undefined}
      data-temporal-prominence={temporalProminence}
      className={cn(
        "relative bg-card border rounded-xl transition-[color,background-color,border-color,transform] duration-150",
        isOverlay
          ? "border-primary/20 shadow-sm cursor-grabbing pointer-events-none"
          : cn(
              "border-border/80 cursor-pointer group/card",
              isSelected
                ? "ring-1 ring-inset ring-brand-text bg-accent hover:bg-accent z-10"
                : "hover:border-border-strong",
            ),
      )}
      onClick={isOverlay ? undefined : onClick}
    >
      <div
        className={cn(
          "flex flex-col w-full text-left",
          density === "compact" ? "gap-1.5 p-2.5" : "gap-2 p-3",
        )}
      >
        <div className="flex items-start gap-2">
          <div
            className="flex items-center justify-center shrink-0"
            onClick={(e) => e.stopPropagation()}
            data-testid="board-checkbox-container"
          >
            <TaskCheckbox
              checked={task.is_completed}
              label={task.content ?? ""}
              onToggle={handleComplete}
              disabled={isOverlay}
            />
          </div>

          <p className="text-sm font-medium leading-tight flex-1 min-w-0">
            <span
              className={cn(
                task.is_completed && "task-ink-completed-text",
                isDeferredInk &&
                  "text-foreground/75 group-hover/card:text-foreground group-focus-within/card:text-foreground transition-colors",
              )}
              data-animate={shouldAnimate ? "true" : "false"}
            >
              <ReadableText text={task.content} />
            </span>
          </p>

          {/* Pre-allocated zero-jump action cluster */}
          {!isOverlay && !task.is_completed && (
            <div
              data-testid="board-hover-actions"
              className="flex w-14 justify-end items-center gap-1 flex-shrink-0 transition-opacity opacity-100 md:opacity-0 md:group-hover/card:opacity-100 focus-within:opacity-100"
            >
              <button
                type="button"
                title="Focus (f)"
                aria-label="Start focus timer"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePlayFocus(e);
                }}
                className="h-9 w-9 md:h-7 md:w-7 flex items-center justify-center rounded text-muted-foreground hover:text-brand-text hover:bg-secondary/50 transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" strokeWidth={2.25} />
              </button>
              {onDeleteRequest && (
                <button
                  type="button"
                  title="Delete (d)"
                  aria-label="Delete task"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteRequest(e);
                  }}
                  className="hidden md:inline-flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-secondary/50 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={2.25} />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap">
          <DoDateChip
            doDate={task.do_date}
            isCompleted={task.is_completed}
            variant="inline"
          />

          {/* Due Date */}
          <DueDateChip
            dueDate={task.due_date}
            isCompleted={task.is_completed}
          />

          {/* Priority */}
          {task.priority < 4 && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[11px] font-mono font-medium transition-colors",
                isDeferredInk
                  ? "text-muted-foreground group-hover/card:text-foreground/80 group-focus-within/card:text-foreground/80"
                  : "text-foreground/80",
              )}
            >
              <PriorityGlyph level={task.priority} />
              <span>P{task.priority}</span>
            </span>
          )}

          {/* Project Indicator */}
          <ProjectChip project={project} />

          {taskLink && (
            <a
              href={taskLink.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title={taskLink.url}
              data-testid="task-link-chip"
              className="inline-flex items-center gap-1 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-[4px] border border-border/80 bg-muted text-foreground/80 hover:text-foreground hover:border-border-strong transition-colors min-w-0 max-w-[160px]"
            >
              <ExternalLink
                className="h-3 w-3 shrink-0 text-muted-foreground"
                strokeWidth={2.25}
              />
              <span className="truncate">{taskLink.label}</span>
              {taskLink.extraCount > 0 && (
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  +{taskLink.extraCount}
                </span>
              )}
            </a>
          )}

          {/* Evening */}
          {task.is_evening && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Moon className="h-3 w-3 fill-current" strokeWidth={2.25} />
              <span>Evening</span>
            </span>
          )}

          <RecurringCalDavBadge syncState={task.sync_state} />

          <PostponeTally
            count={task.postpone_count}
            originalDoDate={task.original_do_date}
          />

          <StepProgressBadge subtasks={task.subtasks} />
        </div>
      </div>
    </div>
  );
}
