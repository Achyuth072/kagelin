"use client";

import React, { memo } from "react";
import { TaskItem } from "./TaskItem";
import type { Task } from "@/lib/types/task";
import type { TaskViewMode } from "@/lib/types/sorting";
import { cn } from "@/lib/utils";
import { useSortableRow, dropLineClasses } from "@/lib/hooks/useSortableRow";

interface SortableListTaskCardProps {
  task: Task;
  onSelect?: (task: Task, event?: React.MouseEvent) => void;
  onLongPressSelect?: (taskId: string) => void;
  isKeyboardSelected?: boolean;
  isInspected?: boolean;
  isMultiSelected?: boolean;
  viewMode?: TaskViewMode;
  isDndActive?: boolean;
  isDndDisabled?: boolean;
  project?: { color: string; name: string | null };
  isDesktop?: boolean;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  setActiveTaskId?: (taskId: string) => void;
  shouldShowHint?: boolean;
  onHintShown?: () => void;
}

// Memoized — useSortable re-renders the parent every frame during drag.
const TaskItemContent = memo(
  ({
    task,
    onSelect,
    onLongPressSelect,
    isKeyboardSelected,
    isInspected,
    isMultiSelected,
    viewMode,
    attributes,
    listeners,
    isDragging,
    setActivatorNodeRef,
    isDndActive,
    project,
    isDesktop,
    triggerHaptic,
    setActiveTaskId,
    shouldShowHint,
    onHintShown,
  }: SortableListTaskCardProps & {
    attributes?: import("@dnd-kit/core").DraggableAttributes;
    listeners?: import("@dnd-kit/core").DraggableSyntheticListeners;
    isDragging: boolean;
    setActivatorNodeRef: (element: HTMLElement | null) => void;
  }) => {
    return (
      <TaskItem
        task={task}
        onSelect={onSelect}
        onLongPressSelect={onLongPressSelect}
        dragListeners={listeners}
        dragAttributes={attributes}
        isDragging={isDragging}
        isKeyboardSelected={isKeyboardSelected}
        isInspected={isInspected}
        isMultiSelected={isMultiSelected}
        viewMode={viewMode}
        dragActivatorRef={setActivatorNodeRef}
        showDragHandle={true}
        isDndActive={isDndActive}
        project={project}
        isDesktop={isDesktop}
        triggerHaptic={triggerHaptic}
        setActiveTaskId={setActiveTaskId}
        shouldShowHint={shouldShowHint}
        onHintShown={onHintShown}
      />
    );
  },
  (prev, next) => {
    return (
      prev.task.id === next.task.id &&
      prev.task.content === next.task.content &&
      prev.task.description === next.task.description &&
      prev.task.is_completed === next.task.is_completed &&
      prev.task.priority === next.task.priority &&
      prev.task.do_date === next.task.do_date &&
      prev.task.due_date === next.task.due_date &&
      prev.task.is_evening === next.task.is_evening &&
      prev.task.project_id === next.task.project_id &&
      prev.task.sync_state === next.task.sync_state &&
      prev.task.subtasks === next.task.subtasks &&
      prev.isKeyboardSelected === next.isKeyboardSelected &&
      prev.isInspected === next.isInspected &&
      prev.isMultiSelected === next.isMultiSelected &&
      prev.viewMode === next.viewMode &&
      prev.isDragging === next.isDragging &&
      prev.isDndActive === next.isDndActive &&
      prev.isDndDisabled === next.isDndDisabled &&
      prev.project?.color === next.project?.color &&
      prev.project?.name === next.project?.name &&
      prev.isDesktop === next.isDesktop &&
      prev.shouldShowHint === next.shouldShowHint &&
      prev.onHintShown === next.onHintShown &&
      prev.onSelect === next.onSelect &&
      prev.onLongPressSelect === next.onLongPressSelect
    );
  },
);

TaskItemContent.displayName = "TaskItemContent";

export default function SortableListTaskCard({
  task,
  onSelect,
  onLongPressSelect,
  isKeyboardSelected,
  isInspected,
  isMultiSelected,
  viewMode,
  isDndActive,
  isDndDisabled = false,
  project,
  isDesktop,
  triggerHaptic,
  setActiveTaskId,
  shouldShowHint,
  onHintShown,
}: SortableListTaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    isDragging,
    dropLine,
    dndStyle,
  } = useSortableRow(task.id, { disabled: isDndDisabled });

  return (
    <div
      ref={setNodeRef}
      style={dndStyle}
      className={cn(
        "relative",
        !isDndActive &&
          "transition-[background-color,border-color,opacity,box-shadow,ring,height] duration-200",
        "last:[&_[data-task-row]]:border-b-transparent",
        isDragging ? "opacity-30 z-20" : "opacity-100 z-10",
        isDragging && "will-change-transform",
        dropLineClasses(dropLine),
      )}
    >
      <TaskItemContent
        task={task}
        onSelect={onSelect}
        onLongPressSelect={onLongPressSelect}
        isKeyboardSelected={isKeyboardSelected}
        isInspected={isInspected}
        isMultiSelected={isMultiSelected}
        viewMode={viewMode}
        attributes={isDndDisabled ? undefined : attributes}
        listeners={isDndDisabled ? undefined : listeners}
        isDragging={isDragging}
        setActivatorNodeRef={setActivatorNodeRef}
        isDndActive={isDndActive}
        isDndDisabled={isDndDisabled}
        project={project}
        isDesktop={isDesktop}
        triggerHaptic={triggerHaptic}
        setActiveTaskId={setActiveTaskId}
        shouldShowHint={shouldShowHint}
        onHintShown={onHintShown}
      />
    </div>
  );
}
