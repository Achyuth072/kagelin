"use client";

import React from "react";
import type { Task } from "@/lib/types/task";
import type { TaskViewMode } from "@/lib/types/sorting";
import { ListTaskCard } from "./ListTaskCard";
import { BoardTaskCard } from "./BoardTaskCard";

interface TaskGhostProps {
  task: Task;
  isDesktop: boolean;
  project?: { color: string; name: string | null };
  viewMode?: TaskViewMode;
}

const NOOP = () => {};

// Read-only task card rendered exclusively in the DnD DragOverlay.
export const TaskGhost = React.memo(
  function TaskGhost({
    task,
    isDesktop,
    project,
    viewMode = "list",
  }: TaskGhostProps) {
    if (viewMode === "board") {
      return (
        <BoardTaskCard
          task={task}
          project={project}
          handleComplete={NOOP}
          handlePlayFocus={NOOP}
          isOverlay
        />
      );
    }

    return (
      <ListTaskCard
        task={task}
        isDesktop={isDesktop}
        isExpanded={false}
        toggleExpand={NOOP}
        handleComplete={NOOP}
        handlePlayFocus={NOOP}
        onDeleteRequest={NOOP}
        project={project}
        showDragHandle={isDesktop}
        isOverlay
      />
    );
  },
  (prev, next) => {
    return (
      prev.task.id === next.task.id &&
      prev.task.content === next.task.content &&
      prev.task.is_completed === next.task.is_completed &&
      prev.task.priority === next.task.priority &&
      prev.task.due_date === next.task.due_date &&
      prev.task.do_date === next.task.do_date &&
      prev.task.is_evening === next.task.is_evening &&
      prev.task.sync_state === next.task.sync_state &&
      prev.task.subtasks === next.task.subtasks &&
      prev.viewMode === next.viewMode &&
      prev.isDesktop === next.isDesktop &&
      prev.project?.color === next.project?.color &&
      prev.project?.name === next.project?.name
    );
  },
);
