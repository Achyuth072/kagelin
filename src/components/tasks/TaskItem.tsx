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
  isInspected?: boolean;
  isMultiSelected?: boolean;
  viewMode?: TaskViewMode;
  dragActivatorRef?: (element: HTMLElement | null) => void;
  showDragHandle?: boolean;
  isDndActive?: boolean;
  project?: { color: string; name: string | null };
  isDesktop?: boolean;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  setActiveTaskId?: (taskId: string) => void;
  shouldShowHint?: boolean;
  onHintShown?: () => void;
}

const COMPLETE_SETTLE_MS = 220;

function TaskItemBase({
  task,
  onSelect,
  onLongPressSelect,
  dragListeners,
  dragAttributes,
  isDragging = false,
  isKeyboardSelected = false,
  isInspected = false,
  isMultiSelected = false,
  viewMode = "list",
  dragActivatorRef,
  showDragHandle = false,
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
  const [isSettlingComplete, setIsSettlingComplete] = useState(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const startFocusForTask = () => {
    triggerHaptic?.("thud");
    setActiveTaskId?.(task.id);
    useTimerStore.getState().requestFocusStart();
    router.push("/focus");
  };

  const handlePlayFocus = (e: React.MouseEvent) => {
    e.stopPropagation();
    startFocusForTask();
  };

  const toggleMutationRef = useRef(toggleMutation);
  const taskIdRef = useRef(task.id);

  useEffect(() => {
    toggleMutationRef.current = toggleMutation;
    taskIdRef.current = task.id;
  }, [toggleMutation, task.id]);

  useEffect(() => {
    return () => {
      if (animateTimerRef.current) {
        clearTimeout(animateTimerRef.current);
        animateTimerRef.current = null;
      }
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
        toggleMutationRef.current.mutate({
          id: taskIdRef.current,
          is_completed: true,
        });
      }
    };
  }, []);

  const handleComplete = (
    checked: boolean,
    options?: { showToast?: boolean },
  ) => {
    if (task.sync_state === "readonly_recurring") {
      notify.info("Recurring CalDAV tasks are read-only in Kagelin");
      return;
    }
    triggerHaptic?.(checked ? "success" : "toggle");
    if (checked) {
      if (settleTimerRef.current) return;
      setIsChecking(true);
      setShouldAnimate(true);
      setIsSettlingComplete(true);
      if (animateTimerRef.current) {
        clearTimeout(animateTimerRef.current);
      }
      animateTimerRef.current = setTimeout(() => {
        animateTimerRef.current = null;
        setShouldAnimate(false);
      }, 1000);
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
      // Hold a brief 220ms ink-check settle before moving the task out of the active list.
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        toggleMutation.mutate(
          { id: task.id, is_completed: true },
          {
            onSettled: () => {
              setIsChecking(false);
              setIsSettlingComplete(false);
            },
          },
        );
      }, COMPLETE_SETTLE_MS);
      return;
    }

    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
      setIsSettlingComplete(false);
      setShouldAnimate(false);
      setIsChecking(false);
      return;
    }

    setIsChecking(true);
    setShouldAnimate(false);
    toggleMutation.mutate(
      { id: task.id, is_completed: false },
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

  const displayTask =
    isSettlingComplete && !task.is_completed
      ? { ...task, is_completed: true }
      : task;

  const contentClassName = "relative flex group items-center cursor-pointer";

  return (
    <div
      ref={cardRef}
      className={cn(
        "group/item relative",
        viewMode !== "board" && isExpanded && "pb-4 border-b border-border/40",
        isDragging && "will-change-transform",
        displayTask.is_completed && "task-ink-completed-card",
      )}
    >
      {viewMode === "board" ? (
        <BoardTaskCard
          task={displayTask}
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
          isInspected={isInspected}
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
            task={displayTask}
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
            showDragHandle={showDragHandle}
            shouldAnimate={shouldAnimate}
            isKeyboardSelected={isKeyboardSelected}
            isInspected={isInspected}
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
              startFocusForTask();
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
            const prevPostponeCount = task.postpone_count ?? 0;
            const prevOriginalDoDate = task.original_do_date ?? null;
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
                    postpone_count: prevPostponeCount,
                    original_do_date: prevOriginalDoDate,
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
            task={displayTask}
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
            showDragHandle={showDragHandle}
            shouldAnimate={shouldAnimate}
            isKeyboardSelected={isKeyboardSelected}
            isInspected={isInspected}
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
