"use client";

import React, { useState, useRef, useEffect } from "react";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import {
  useDeleteTask,
  useToggleTask,
  useUpdateTask,
} from "@/lib/hooks/useTaskMutations";
import { useTimerStore } from "@/lib/store/timerStore";
import { useUiStore } from "@/lib/store/uiStore";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { buildSwipeDeferUpdate } from "@/lib/utils/day-cut";
import {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/types/task";
import type { TaskViewMode } from "@/lib/types/sorting";
import SubtaskList from "./SubtaskList";
import { useRouter } from "next/navigation";
import { BoardTaskCard } from "./BoardTaskCard";
import { ListTaskCard } from "./ListTaskCard";
import { SwipeableTaskContent } from "./SwipeableTaskContent";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";
import { notify } from "@/lib/notify";

interface TaskItemProps {
  task: Task;
  onSelect?: (task: Task, event?: React.MouseEvent) => void;
  onLongPressSelect?: (taskId: string) => void;
  dragListeners?: DraggableSyntheticListeners;
  dragAttributes?: DraggableAttributes;
  isDragging?: boolean;
  isKeyboardSelected?: boolean;
  isMultiSelected?: boolean;
  viewMode?: TaskViewMode;
  dragActivatorRef?: (element: HTMLElement | null) => void;
  isDndActive?: boolean;
  project?: { color: string; name: string | null };
  isDesktop?: boolean;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  setActiveTaskId?: (taskId: string) => void;
  shouldShowHint?: boolean;
  onHintShown?: () => void;
}

function TaskItemBase({
  task,
  onSelect,
  onLongPressSelect,
  dragListeners,
  dragAttributes,
  isDragging = false,
  isKeyboardSelected = false,
  isMultiSelected = false,
  viewMode = "list",
  dragActivatorRef,
  isDndActive,
  project,
  isDesktop = false,
  triggerHaptic,
  setActiveTaskId,
  shouldShowHint = false,
  onHintShown,
}: TaskItemProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [_isChecking, setIsChecking] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(false);
  const [isSwipeDragging, setIsSwipeDragging] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [hasRenderedSubtasks, setHasRenderedSubtasks] = useState(false);
  const [isHandleActive, setIsHandleActive] = useState(false);
  const [shouldAnimate, setShouldAnimate] = useState(false);

  useEffect(() => {
    if (isExpanded) {
      setHasRenderedSubtasks(true);
    }
  }, [isExpanded]);

  const deleteMutation = useDeleteTask();
  const toggleMutation = useToggleTask();
  const updateMutation = useUpdateTask();
  const mobileSwipeLeftAction = useUiStore(
    (state) => state.mobileSwipeLeftAction,
  );
  const { formatTime } = useTimeFormat();
  const router = useRouter();

  useEffect(() => {
    if (isKeyboardSelected && cardRef.current) {
      cardRef.current.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [isKeyboardSelected]);

  const handlePlayFocus = (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic?.("thud");
    setActiveTaskId?.(task.id);
    useTimerStore.getState().requestFocusStart();
    router.push("/focus");
  };

  const handleComplete = (
    checked: boolean,
    options?: { showToast?: boolean },
  ) => {
    triggerHaptic?.(checked ? "success" : "toggle");
    setIsChecking(true);
    if (checked) {
      setShouldAnimate(true);
      setTimeout(() => setShouldAnimate(false), 1000);
      if (options?.showToast) {
        notify("Task completed", {
          action: {
            label: "Undo",
            onClick: () => {
              handleComplete(false);
            },
          },
        });
      }
    } else {
      setShouldAnimate(false);
    }
    toggleMutation.mutate(
      { id: task.id, is_completed: checked },
      {
        onSettled: () => setIsChecking(false),
      },
    );
  };

  const handleConfirmDelete = () => {
    if (pendingDelete) {
      deleteMutation.mutate(task.id);
      setPendingDelete(false);
    }
  };

  const handleCancelDelete = () => {
    setPendingDelete(false);
    setShowDeleteDialog(false);
  };

  const toggleExpand = (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic?.("toggle");
    setIsExpanded(!isExpanded);
  };

  const contentClassName = "relative flex group items-center cursor-pointer";

  return (
    <div
      ref={cardRef}
      className={cn(
        "group/item relative",
        viewMode !== "board" && isExpanded && "pb-4 border-b border-border/40",
        isDragging && "will-change-transform",
        task.is_completed && "task-ink-completed-card",
      )}
    >
      {viewMode === "board" ? (
        <BoardTaskCard
          task={task}
          project={project}
          handleComplete={handleComplete}
          handlePlayFocus={handlePlayFocus}
          onDeleteRequest={(e) => {
            e.stopPropagation();
            setPendingDelete(true);
            setShowDeleteDialog(true);
          }}
          onClick={() => onSelect?.(task)}
          shouldAnimate={shouldAnimate}
          isKeyboardSelected={isKeyboardSelected}
        />
      ) : isDesktop ? (
        /* Desktop fast path: no Framer Motion wrapper, which thrashed
           sidebar layout. */
        <div
          className={cn(contentClassName, "overflow-hidden")}
          style={{ isolation: "isolate" }}
          onClick={(e) => onSelect?.(task, e)}
        >
          <ListTaskCard
            task={task}
            isDesktop={isDesktop}
            isExpanded={isExpanded}
            toggleExpand={toggleExpand}
            handleComplete={handleComplete}
            handlePlayFocus={handlePlayFocus}
            onDeleteRequest={(e) => {
              e.stopPropagation();
              setPendingDelete(true);
              setShowDeleteDialog(true);
            }}
            project={project}
            dragListeners={dragListeners}
            dragAttributes={dragAttributes}
            onHandlePointerDown={() => setIsHandleActive(true)}
            onHandlePointerUp={() => setIsHandleActive(false)}
            dragActivatorRef={dragActivatorRef}
            shouldAnimate={shouldAnimate}
            isKeyboardSelected={isKeyboardSelected}
            isMultiSelected={isMultiSelected}
          />
        </div>
      ) : (
        /* Mobile: swipeable, suspended during DnD to save the per-frame cost. */
        <SwipeableTaskContent
          isDesktop={isDesktop}
          _isDragging={isDragging}
          _isHandleActive={isHandleActive}
          isCompleted={task.is_completed}
          triggerHaptic={triggerHaptic}
          shouldShowHint={shouldShowHint}
          onHintShown={onHintShown}
          swipeLeftAction={mobileSwipeLeftAction}
          onSwipeLeft={() => {
            if (mobileSwipeLeftAction === "focus") {
              triggerHaptic?.("thud");
              setActiveTaskId?.(task.id);
              useTimerStore.getState().requestFocusStart();
              router.push("/focus");
              return;
            }
            if (mobileSwipeLeftAction === "delete") {
              triggerHaptic?.("thud");
              setPendingDelete(true);
              setShowDeleteDialog(true);
              return;
            }
            triggerHaptic?.("toggle");
            const prevDoDate = task.do_date;
            const prevIsEvening = task.is_evening;
            const patch = buildSwipeDeferUpdate(
              mobileSwipeLeftAction,
              task.do_date,
            );
            updateMutation.mutate({ id: task.id, ...patch });
            const eveningTimeLabel = formatTime(new Date(2024, 0, 1, 18, 0));
            const message =
              mobileSwipeLeftAction === "defer_evening"
                ? `Deferred to Evening (${eveningTimeLabel})`
                : "Deferred to Tomorrow";
            notify(message, {
              action: {
                label: "Undo",
                onClick: () => {
                  updateMutation.mutate({
                    id: task.id,
                    do_date: prevDoDate,
                    is_evening: prevIsEvening,
                  });
                },
              },
            });
          }}
          onSwipeRight={() => {
            handleComplete(true, { showToast: true });
          }}
          onSwipeStart={() => setIsSwipeDragging(true)}
          onSwipeEnd={() => setIsSwipeDragging(false)}
          className={contentClassName}
          onClick={(e) => {
            if (!isSwipeDragging && onSelect) {
              onSelect(task, e);
            }
          }}
          suspended={isDndActive}
        >
          <ListTaskCard
            task={task}
            isDesktop={isDesktop}
            isExpanded={isExpanded}
            toggleExpand={toggleExpand}
            handleComplete={handleComplete}
            handlePlayFocus={handlePlayFocus}
            onDeleteRequest={(e) => {
              e.stopPropagation();
              setPendingDelete(true);
              setShowDeleteDialog(true);
            }}
            project={project}
            dragListeners={dragListeners}
            dragAttributes={dragAttributes}
            onHandlePointerDown={() => setIsHandleActive(true)}
            onHandlePointerUp={() => setIsHandleActive(false)}
            dragActivatorRef={dragActivatorRef}
            shouldAnimate={shouldAnimate}
            isKeyboardSelected={isKeyboardSelected}
            isMultiSelected={isMultiSelected}
            onLongPressSelect={onLongPressSelect}
            triggerHaptic={triggerHaptic}
          />
        </SwipeableTaskContent>
      )}

      {/* Subtask collapse/expand animated via CSS grid matching sidebar transition */}
      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-seijaku",
          isExpanded && !isDndActive
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0 pointer-events-none",
        )}
      >
        <div className="overflow-hidden">
          <div
            className={cn(
              "mr-2 my-1.5 pl-2.5 border-l-2 border-brand/40 rounded-r-md",
              isDesktop ? "ml-10" : "ml-11",
            )}
          >
            <div className="py-1">
              {hasRenderedSubtasks && (
                <SubtaskList
                  taskId={task.id}
                  projectId={task.project_id}
                  mode="checklist"
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <DeleteConfirmationDialog
        isOpen={showDeleteDialog}
        onClose={handleCancelDelete}
        onConfirm={handleConfirmDelete}
        title="Delete Task"
        description={`Are you sure you want to delete "${task.content ?? UNREADABLE_LABEL}"? This action cannot be undone.`}
      />
    </div>
  );
}

export const TaskItem = React.memo(TaskItemBase);
