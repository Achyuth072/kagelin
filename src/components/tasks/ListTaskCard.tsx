"use client";

import { useUiStore } from "@/lib/store/uiStore";

import React, { useEffect, useRef } from "react";
import { Check, ChevronDown, Calendar, Moon, Play, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/types/task";
import { formatDueDate, isOverdue, taskDomId } from "./task-utils";
import { DoDateChip } from "./shared/DoDateChip";
import {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { DragHandle } from "./DragHandle";
import { ReadableText } from "@/components/encryption/ReadableText";
import { PriorityGlyph } from "./PriorityGlyph";

interface ListTaskCardProps {
  task: Task;
  isDesktop: boolean;
  isExpanded: boolean;
  toggleExpand: (e: React.MouseEvent) => void;
  handleComplete: (checked: boolean) => void;
  handlePlayFocus: (e: React.MouseEvent) => void;
  onDeleteRequest: (e: React.MouseEvent) => void;
  project: { color: string; name: string | null } | undefined;
  dragListeners?: DraggableSyntheticListeners;
  dragAttributes?: DraggableAttributes;
  onHandlePointerDown?: () => void;
  onHandlePointerUp?: () => void;
  dragActivatorRef?: (element: HTMLElement | null) => void;
  shouldAnimate?: boolean;
  isKeyboardSelected?: boolean;
  isMultiSelected?: boolean;
  onLongPressSelect?: (taskId: string) => void;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
}

const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_TOLERANCE_PX = 8;

export function ListTaskCard({
  task,
  isDesktop,
  isExpanded,
  toggleExpand,
  handleComplete,
  handlePlayFocus,
  onDeleteRequest,
  project,
  dragListeners,
  dragAttributes,
  onHandlePointerDown,
  onHandlePointerUp,
  dragActivatorRef,
  shouldAnimate = false,
  isKeyboardSelected = false,
  isMultiSelected = false,
  onLongPressSelect,
  triggerHaptic,
}: ListTaskCardProps) {
  const density = useUiStore((s) => s.density);
  const completedSteps =
    task.subtasks?.filter((s) => s.is_completed).length ?? 0;
  const totalSteps = task.subtasks?.length ?? 0;

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => clearLongPress, []);

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDesktop || !onLongPressSelect) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, [data-testid='task-drag-handle']")) {
      return;
    }
    longPressTriggeredRef.current = false;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      triggerHaptic?.("toggle");
      onLongPressSelect(task.id);
    }, LONG_PRESS_MS);
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!longPressOriginRef.current || longPressTimerRef.current === null) {
      return;
    }
    const dx = Math.abs(e.clientX - longPressOriginRef.current.x);
    const dy = Math.abs(e.clientY - longPressOriginRef.current.y);
    if (
      dx > LONG_PRESS_MOVE_TOLERANCE_PX ||
      dy > LONG_PRESS_MOVE_TOLERANCE_PX
    ) {
      clearLongPress();
    }
  };

  const handleRowClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return (
    <div
      id={taskDomId(task.id)}
      role="row"
      aria-selected={isMultiSelected || isKeyboardSelected}
      aria-current={isKeyboardSelected ? "true" : undefined}
      data-vim-focused={isKeyboardSelected ? "true" : undefined}
      aria-description={
        !isDesktop && !task.is_completed
          ? "Long-press to multi-select, swipe right to complete, swipe left to delete"
          : undefined
      }
      className={cn(
        "group relative flex items-start transition-colors cursor-pointer select-none w-full touch-manipulation",
        density === "compact" ? "py-2 px-3 sm:px-4" : "p-3.5 sm:p-4",
        !isExpanded && "border-b border-border",
        isMultiSelected && "bg-accent border-l-2 border-l-brand",
        isKeyboardSelected
          ? "ring-1 ring-inset ring-brand-text bg-accent hover:bg-accent z-10"
          : !isMultiSelected && "hover:bg-secondary/10",
      )}
      data-task-row="true"
      data-testid="task-list-row"
      onPointerDown={handleRowPointerDown}
      onPointerMove={handleRowPointerMove}
      onPointerUp={clearLongPress}
      onPointerCancel={clearLongPress}
      onClickCapture={handleRowClickCapture}
      onContextMenu={(e) => {
        if (!isDesktop && onLongPressSelect) {
          e.preventDefault();
        }
      }}
    >
      {isDesktop && (dragListeners || dragAttributes) && (
        <DragHandle
          ref={dragActivatorRef}
          dragListeners={dragListeners}
          dragAttributes={dragAttributes}
          variant="desktop"
          onPointerDown={onHandlePointerDown}
          onPointerUp={onHandlePointerUp}
          className="absolute left-0.5 top-1/2 -translate-y-1/2 z-10"
        />
      )}

      <div
        role="gridcell"
        className="pt-0.5 pl-1 sm:pl-2 pr-3 sm:pr-4 flex-shrink-0"
        onClick={(e) => e.stopPropagation()}
        data-testid="task-checkbox-container"
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={task.is_completed}
          onClick={(e) => {
            e.stopPropagation();
            handleComplete(!task.is_completed);
          }}
          aria-label={`Toggle complete ${task.content ?? ""}`}
          className="h-11 w-11 -m-3.5 flex items-center justify-center transition-colors rounded-full hover:bg-secondary/40"
        >
          <span
            className={cn(
              "w-3.5 h-3.5 rounded-[3.5px] border transition-colors duration-150 flex items-center justify-center",
              task.is_completed
                ? "bg-foreground border-foreground text-background"
                : "border-border/80 group-hover:border-brand bg-card",
            )}
          >
            {task.is_completed && (
              <Check className="h-2.5 w-2.5" strokeWidth={2.25} />
            )}
          </span>
        </button>
      </div>

      <div role="gridcell" className="flex-1 min-w-0 pr-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <p className="text-[14px] sm:text-[15px] font-medium leading-snug break-words transition-colors flex-1 min-w-0">
              <span
                className={cn(
                  task.is_completed &&
                    "task-ink-completed-text line-through text-muted-foreground/60",
                )}
                data-animate={shouldAnimate}
              >
                <ReadableText text={task.content} />
              </span>
            </p>
          </div>

          <div
            data-testid="hover-action-cluster"
            className="hidden md:flex w-14 justify-end items-center gap-1 flex-shrink-0 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity duration-150"
          >
            <button
              type="button"
              title="Focus (f)"
              aria-label="Start focus timer"
              onClick={handlePlayFocus}
              className="h-7 w-7 flex items-center justify-center rounded text-muted-foreground hover:text-brand hover:bg-secondary/50 transition-colors"
            >
              <Play className="h-3.5 w-3.5 fill-current" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              title="Delete (d)"
              aria-label="Delete task"
              onClick={onDeleteRequest}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-secondary/50 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={2.25} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs">
          <DoDateChip
            doDate={task.do_date}
            isCompleted={task.is_completed}
            variant="inline"
          />

          {task.due_date && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[11px] font-medium transition-colors",
                !task.is_completed && isOverdue(task.due_date)
                  ? "text-destructive-surface-foreground font-semibold"
                  : "text-muted-foreground",
              )}
            >
              <Calendar className="h-3 w-3" strokeWidth={2.25} />
              <span>Due {formatDueDate(task.due_date)}</span>
            </span>
          )}

          {task.priority < 4 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-medium text-foreground/80">
              <PriorityGlyph level={task.priority} />
              <span>P{task.priority}</span>
            </span>
          )}

          {project && (
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded border text-foreground/85"
              style={{
                backgroundColor: `color-mix(in srgb, ${project.color} 14%, var(--color-card))`,
                borderColor: `color-mix(in srgb, ${project.color} 30%, var(--color-card))`,
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-[2px] flex-shrink-0"
                style={{ backgroundColor: project.color }}
              />
              <span>{project.name || "Inbox"}</span>
            </span>
          )}

          {task.is_evening && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Moon className="h-3 w-3 fill-current" strokeWidth={2.25} />
              <span>Evening</span>
            </span>
          )}

          {totalSteps > 0 && (
            <button
              type="button"
              onClick={toggleExpand}
              aria-label={isExpanded ? "Collapse steps" : "Expand steps"}
              className={cn(
                "relative min-h-6 before:absolute before:-inset-y-2 before:inset-x-0 inline-flex items-center gap-1.5 text-[11px] font-mono px-1.5 py-0.5 -my-0.5 rounded-md transition-colors",
                isExpanded
                  ? "bg-secondary/70 text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/50",
              )}
            >
              <ChevronDown
                className={cn(
                  "h-3 w-3 shrink-0 transition-transform duration-200 ease-seijaku",
                  !isExpanded && "-rotate-90",
                )}
                strokeWidth={2.25}
              />
              <span className="tabular-nums">
                {completedSteps}/{totalSteps}
              </span>
              <span
                aria-hidden="true"
                className="w-7 h-1 rounded-full bg-border/70 overflow-hidden"
              >
                <span
                  className={cn(
                    "block h-full rounded-full transition-[width] duration-200",
                    completedSteps === totalSteps
                      ? "bg-brand"
                      : "bg-foreground/50",
                  )}
                  style={{
                    width: `${Math.round((completedSteps / totalSteps) * 100)}%`,
                  }}
                />
              </span>
            </button>
          )}
        </div>
      </div>

      {!isDesktop && (dragListeners || dragAttributes) && (
        <DragHandle
          ref={dragActivatorRef}
          dragListeners={dragListeners}
          dragAttributes={dragAttributes}
          variant="mobile"
          onPointerDown={onHandlePointerDown}
          onPointerUp={onHandlePointerUp}
          className="shrink-0 self-center ml-1 -mr-1"
        />
      )}
    </div>
  );
}
