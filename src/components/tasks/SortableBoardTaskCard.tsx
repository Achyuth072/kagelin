"use client";

import React, { memo } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { DragHandle } from "./DragHandle";
import { TaskItem } from "./TaskItem";
import type { Task } from "@/lib/types/task";
import { cn } from "@/lib/utils";

interface SortableBoardTaskCardProps {
  task: Task;
  project: { color: string; name: string | null } | undefined;
  isDesktop: boolean;
  onSelect?: (task: Task) => void;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  setActiveTaskId?: (taskId: string) => void;
  isKeyboardSelected?: boolean;
  isInspected?: boolean;
  isDndDisabled?: boolean;
}

export const SortableBoardTaskCard = memo(function SortableBoardTaskCard({
  task,
  project,
  isDesktop,
  onSelect,
  triggerHaptic,
  setActiveTaskId,
  isKeyboardSelected,
  isInspected,
  isDndDisabled = false,
}: SortableBoardTaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: isDndDisabled });

  const { onKeyDown: _, ...pointerListeners } = listeners ?? {};
  const reorderLabel =
    typeof task.content === "string" && task.content.trim().length > 0
      ? `Reorder task: ${task.content.trim()}`
      : "Reorder task";

  const style = {
    transform: transform
      ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`
      : undefined,
    // Gated on transform to avoid post-drop snap-back animation.
    transition: transform ? transition : undefined,
    opacity: isDragging ? 0.3 : 1,
    zIndex: isDragging ? 20 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "relative rounded-lg will-change-transform group",
        !isDragging && "transition-shadow duration-200",
      )}
    >
      {!isDndDisabled && (
        <DragHandle
          dragAttributes={attributes}
          dragListeners={listeners}
          variant={isDesktop ? "desktop" : "mobile"}
          ariaLabel={reorderLabel}
          className="absolute top-2.5 right-1.5 z-10"
        />
      )}
      <div
        {...pointerListeners}
        className="w-full h-full"
        onClick={() => {
          if (isDndDisabled) return;
          onSelect?.(task);
        }}
      >
        {/* Kept on wrapper to avoid busting TaskItem memo on drag-over. */}
        <TaskItem
          task={task}
          project={project}
          isDesktop={isDesktop}
          onSelect={onSelect}
          triggerHaptic={triggerHaptic}
          setActiveTaskId={setActiveTaskId}
          viewMode="board"
          isKeyboardSelected={isKeyboardSelected}
          isInspected={isInspected}
        />
      </div>
    </div>
  );
});
