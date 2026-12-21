"use client";

import { useUiStore } from "@/lib/store/uiStore";

import React, { useEffect, useRef } from "react";
import { ChevronDown, ExternalLink, Moon, Play, Trash2 } from "lucide-react";
import { RecurringCalDavBadge } from "./RecurringCalDavBadge";
import { TaskCheckbox } from "./TaskCheckbox";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/types/task";
import { getTaskTemporalProminence, taskDomId } from "./task-utils";
import { DoDateChip } from "./shared/DoDateChip";
import { DueDateChip } from "./shared/DueDateChip";
import { PostponeTally } from "./shared/PostponeTally";
import { ProjectChip } from "./shared/ProjectChip";
import {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { DragHandle } from "./DragHandle";
import { ReadableText } from "@/components/encryption/ReadableText";
import { PriorityGlyph } from "./PriorityGlyph";
import { getFirstTaskLink } from "@/lib/utils/link-utils";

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
  showDragHandle?: boolean;
  shouldAnimate?: boolean;
  isKeyboardSelected?: boolean;
  isInspected?: boolean;
  isMultiSelected?: boolean;
  onLongPressSelect?: (taskId: string) => void;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  isOverlay?: boolean;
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
  showDragHandle = false,
  shouldAnimate = false,
  isKeyboardSelected = false,
  isInspected = false,
  isMultiSelected = false,
  onLongPressSelect,
  triggerHaptic,
  isOverlay = false,
}: ListTaskCardProps) {
  const density = useUiStore((s) => s.density);
  const taskLink = getFirstTaskLink(task);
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

  const isSelected = isKeyboardSelected || (isDesktop && isInspected);
  const temporalProminence = getTaskTemporalProminence(task);
  const isDeferredInk =
    !task.is_completed &&
    temporalProminence === "deferred" &&
    !isSelected &&
    !isMultiSelected;

  return (
    <div
      id={isOverlay ? undefined : taskDomId(task.id)}
      role="row"
      aria-selected={isMultiSelected || isKeyboardSelected}
      aria-current={isSelected ? "true" : undefined}
      data-vim-focused={isKeyboardSelected ? "true" : undefined}
      data-temporal-prominence={temporalProminence}
      aria-description={
        !isOverlay && !isDesktop && !task.is_completed
          ? "Long-press to multi-select, swipe right to complete, swipe left to delete"
          : undefined
      }
      className={cn(
        "group relative flex items-start transition-colors select-none w-full touch-manipulation",
        density === "compact" ? "py-2 px-3 sm:px-4" : "p-3.5 sm:p-4",
        isOverlay
          ? "bg-card border border-border-strong shadow-sm rounded-xl cursor-grabbing pointer-events-none"
          : cn(
              "cursor-pointer",
              !isExpanded && "border-b border-border",
              isMultiSelected && "bg-accent border-l-2 border-l-brand",
              isSelected
                ? "ring-1 ring-inset ring-brand-text bg-accent hover:bg-accent z-10"
                : !isMultiSelected && "hover:bg-accent/50",
            ),
      )}
      data-task-row="true"
      data-testid="task-list-row"
      onPointerDown={isOverlay ? undefined : handleRowPointerDown}
      onPointerMove={isOverlay ? undefined : handleRowPointerMove}
      onPointerUp={isOverlay ? undefined : clearLongPress}
      onPointerCancel={isOverlay ? undefined : clearLongPress}
      onClickCapture={isOverlay ? undefined : handleRowClickCapture}
      onContextMenu={
        isOverlay
          ? undefined
          : (e) => {
              if (!isDesktop && onLongPressSelect) {
                e.preventDefault();
              }
            }
      }
    >
      {isDesktop && (showDragHandle || dragListeners || dragAttributes) && (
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
        <TaskCheckbox
          checked={task.is_completed}
          label={task.content ?? ""}
          onToggle={handleComplete}
          disabled={isOverlay}
        />
      </div>

      <div role="gridcell" className="flex-1 min-w-0 pr-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <p className="text-[14px] sm:text-[15px] font-medium leading-snug break-words transition-colors flex-1 min-w-0">
              <span
                className={cn(
                  task.is_completed &&
                    "task-ink-completed-text line-through text-muted-foreground",
                  isDeferredInk &&
                    "text-foreground/75 group-hover:text-foreground group-focus-within:text-foreground transition-colors",
                )}
                data-animate={shouldAnimate}
              >
                <ReadableText text={task.content} />
              </span>
            </p>
          </div>

          {!isOverlay && (
            <div
              data-testid="hover-action-cluster"
              className="hidden md:flex w-14 justify-end items-center gap-1 flex-shrink-0 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity duration-150"
            >
              <button
                type="button"
                title="Focus (f)"
                aria-label="Start focus timer"
                onClick={handlePlayFocus}
                className="h-7 w-7 flex items-center justify-center rounded text-muted-foreground hover:text-brand-text hover:bg-secondary/50 transition-colors"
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
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs">
          <DoDateChip
            doDate={task.do_date}
            isCompleted={task.is_completed}
            variant="inline"
          />

          <DueDateChip
            dueDate={task.due_date}
            isCompleted={task.is_completed}
            prefix="Due"
          />

          {task.priority < 4 && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[11px] font-mono font-medium transition-colors",
                isDeferredInk
                  ? "text-muted-foreground group-hover:text-foreground/80 group-focus-within:text-foreground/80"
                  : "text-foreground/80",
              )}
            >
              <PriorityGlyph level={task.priority} />
              <span>P{task.priority}</span>
            </span>
          )}

          <ProjectChip project={project} maxWidthClassName="max-w-none" />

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

          {totalSteps > 0 && (
            <button
              type="button"
              disabled={isOverlay}
              tabIndex={isOverlay ? -1 : undefined}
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

      {!isDesktop && (showDragHandle || dragListeners || dragAttributes) && (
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
