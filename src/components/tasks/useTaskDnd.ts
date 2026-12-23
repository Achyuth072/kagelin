"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  closestCorners,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type MouseSensorOptions,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { Task, Project } from "@/lib/types/task";
import type {
  TaskGroup,
  TaskPresentation,
  UseTaskDndOptions,
  UseTaskDndReturn,
} from "@/lib/types/task-view";
import {
  computeFreezeOrderPairs,
  computeReorderPairs,
  getTaskUpdatesForGroup,
  isDropBlockedGroup,
  type TaskPlacement,
} from "@/lib/utils/task-dnd";
import { useReorderTasks, useUpdateTask } from "@/lib/hooks/useTaskMutations";
import { useUiStore } from "@/lib/store/uiStore";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { notify } from "@/lib/notify";
import { taskDomId } from "./task-utils";

const EMPTY_MAP = new Map<string, Project>();

interface ConditionalMouseSensorOptions extends MouseSensorOptions {
  enabled?: boolean;
}

// Keep DndContext's sensor count fixed across viewport changes while ignoring mouse events on touch-only mobile.
class ConditionalMouseSensor extends MouseSensor {
  static activators = [
    {
      eventName: "onMouseDown" as const,
      handler: (
        event: MouseEvent,
        options: ConditionalMouseSensorOptions,
      ): boolean => {
        if (options.enabled === false) return false;
        return MouseSensor.activators[0].handler(event, options);
      },
    },
  ];
}

type BucketKey = "active" | "morning" | "afternoon" | "evening";

const BUCKET_KEYS: readonly BucketKey[] = [
  "active",
  "morning",
  "afternoon",
  "evening",
];

const resolveBucketForContainer = (id?: string): BucketKey | null => {
  if (!id) return null;
  if (id === "morning-section" || id === "Morning" || id === "morning") {
    return "morning";
  }
  if (id === "afternoon-section" || id === "Afternoon" || id === "afternoon") {
    return "afternoon";
  }
  if (
    id === "evening-section" ||
    id === "This Evening" ||
    id === "this evening" ||
    id === "Evening" ||
    id === "evening"
  ) {
    return "evening";
  }
  if (
    id === "active-section" ||
    id === "Tasks" ||
    id === "tasks" ||
    id === "active"
  ) {
    return "active";
  }
  return null;
};

const toBuckets = (p: TaskPresentation): Record<BucketKey, Task[]> => ({
  active: [...p.active],
  morning: [...(p.morning ?? [])],
  afternoon: [...(p.afternoon ?? [])],
  evening: [...p.evening],
});

const resolveTargetIndex = (
  tasks: Task[],
  targetId: string,
  dndKitIndex?: number,
): number => {
  if (dndKitIndex !== undefined && dndKitIndex >= 0) return dndKitIndex;
  const index = tasks.findIndex((t) => t.id === targetId);
  return index >= 0 ? index : tasks.length;
};

export function useTaskDnd({
  presentation,
  tasks = [],
  projectsMap = EMPTY_MAP,
  groupBy = "none",
  sortBy = "custom",
  isDesktop: isDesktopProp,
  disabled = false,
}: UseTaskDndOptions): UseTaskDndReturn {
  const isDesktopStore = useUiStore((state) => state.isDesktop);
  const isDesktop = isDesktopProp ?? isDesktopStore;
  const setSortBy = useUiStore((state) => state.setSortBy);
  const setCustomSortEnteredViaDrag = useUiStore(
    (state) => state.setCustomSortEnteredViaDrag,
  );

  const updateMutation = useUpdateTask();
  const reorderMutation = useReorderTasks();
  const { trigger: triggerHaptic } = useHaptic();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeWidth, setActiveWidth] = useState<number | null>(null);
  const [lockLocal, setLockLocal] = useState(false);

  const [localBuckets, setLocalBuckets] = useState<Record<BucketKey, Task[]>>(
    () => toBuckets(presentation),
  );
  const [localGroups, setLocalGroups] = useState<TaskGroup[] | null>(
    presentation.groups,
  );

  const preDragFlatTasksRef = useRef<Task[]>([]);
  const releaseLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const clearReleaseLockTimer = useCallback(() => {
    if (releaseLockTimerRef.current !== null) {
      clearTimeout(releaseLockTimerRef.current);
      releaseLockTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearReleaseLockTimer, [clearReleaseLockTimer]);

  const displayPresentation = useMemo<TaskPresentation>(() => {
    if (activeId || lockLocal) {
      return {
        active: localBuckets.active,
        morning: localBuckets.morning,
        afternoon: localBuckets.afternoon,
        evening: localBuckets.evening,
        groups: localGroups,
        completed: presentation.completed,
      };
    }
    return presentation;
  }, [activeId, lockLocal, localBuckets, localGroups, presentation]);

  const isFinePointer = useMediaQuery("(pointer: fine)");
  const enableMouseSensor = isDesktop || isFinePointer;

  const mouseSensor = useSensor(ConditionalMouseSensor, {
    enabled: enableMouseSensor,
    activationConstraint: isDesktop
      ? { distance: 5 }
      : { delay: 250, tolerance: 5 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 300, tolerance: 5 },
  });
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
  });

  const sensors = useSensors(mouseSensor, touchSensor, keyboardSensor);

  const getTaskUpdates = useCallback(
    (groupTitle: string) =>
      getTaskUpdatesForGroup(groupTitle, projectsMap, groupBy),
    [projectsMap, groupBy],
  );

  const clearActiveDrag = useCallback(() => {
    setActiveId(null);
    setActiveTask(null);
    setActiveWidth(null);
  }, []);

  const resetDragState = useCallback(() => {
    clearReleaseLockTimer();
    setLockLocal(false);
    setLocalBuckets(toBuckets(presentation));
    setLocalGroups(presentation.groups);
    clearActiveDrag();
  }, [presentation, clearActiveDrag, clearReleaseLockTimer]);

  // Cancel any active drag immediately if a modal opens mid-interaction.
  useEffect(() => {
    if (disabled && (activeId || lockLocal)) {
      resetDragState();
    }
  }, [disabled, activeId, lockLocal, resetDragState]);

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      if (disabled) return;
      clearReleaseLockTimer();
      setLockLocal(false);
      setLocalBuckets(toBuckets(presentation));
      setLocalGroups(
        presentation.groups?.map((g) => ({ ...g, tasks: [...g.tasks] })) ??
          null,
      );

      const id = String(event.active.id);
      setActiveId(id);

      const initialWidth =
        event.active.rect?.current?.initial?.width ??
        (typeof document !== "undefined"
          ? (document.getElementById(taskDomId(id))?.getBoundingClientRect()
              .width ?? null)
          : null);
      setActiveWidth(initialWidth);

      const visibleTasks = presentation.groups
        ? presentation.groups.flatMap((g) => g.tasks)
        : [
            ...presentation.active,
            ...(presentation.morning ?? []),
            ...(presentation.afternoon ?? []),
            ...presentation.evening,
          ];

      const foundTask = visibleTasks.find((t) => t.id === id) ?? null;
      setActiveTask(foundTask);

      preDragFlatTasksRef.current =
        sortBy === "custom"
          ? [...visibleTasks].sort((a, b) => a.day_order - b.day_order)
          : visibleTasks;

      if (!isDesktop) {
        triggerHaptic("toggle");
      }
    },
    [
      presentation,
      sortBy,
      isDesktop,
      triggerHaptic,
      disabled,
      clearReleaseLockTimer,
    ],
  );

  const handleDragOver = useCallback(
    (event: {
      active: {
        id: unknown;
        data?: {
          current?: { sortable?: { containerId?: string; index?: number } };
        };
      };
      over: {
        id: unknown;
        data?: {
          current?: { sortable?: { containerId?: string; index?: number } };
        };
      } | null;
    }) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const activeIdStr = String(active.id);
      const overIdStr = String(over.id);

      if (localGroups && localGroups.length > 0) {
        const activeContainer = active.data?.current?.sortable?.containerId;
        const overContainer =
          over.data?.current?.sortable?.containerId || overIdStr;

        const activeGroupIndex = localGroups.findIndex(
          (g) =>
            g.tasks.some((t) => t.id === activeIdStr) ||
            (activeContainer && g.title === activeContainer),
        );
        const overGroupIndex = localGroups.findIndex(
          (g) =>
            g.tasks.some((t) => t.id === overIdStr) ||
            g.title === overIdStr ||
            (overContainer && g.title === overContainer),
        );

        if (activeGroupIndex === -1 || overGroupIndex === -1) return;

        const overSortableIndex =
          over.data?.current?.sortable?.containerId === "grouped-tasks"
            ? undefined
            : over.data?.current?.sortable?.index;

        if (activeGroupIndex === overGroupIndex) {
          const group = localGroups[activeGroupIndex];
          const oldIndex = group.tasks.findIndex((t) => t.id === activeIdStr);
          const newIndex = resolveTargetIndex(
            group.tasks,
            overIdStr,
            overSortableIndex,
          );

          if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
            const newTasks = arrayMove([...group.tasks], oldIndex, newIndex);
            const newGroups = [...localGroups];
            newGroups[activeGroupIndex] = { ...group, tasks: newTasks };
            setLocalGroups(newGroups);
          }
        } else {
          if (isDropBlockedGroup(localGroups[overGroupIndex].title, groupBy)) {
            return;
          }

          const sourceGroup = localGroups[activeGroupIndex];
          const targetGroup = localGroups[overGroupIndex];
          const activeTasks = [...sourceGroup.tasks];
          const overTasks = [...targetGroup.tasks];

          const taskIndex = activeTasks.findIndex((t) => t.id === activeIdStr);
          if (taskIndex === -1) return;

          const [task] = activeTasks.splice(taskIndex, 1);
          const updates = getTaskUpdates(targetGroup.title);
          const updatedTask = { ...task, ...updates };

          const newIndex = resolveTargetIndex(
            overTasks,
            overIdStr,
            overSortableIndex,
          );
          overTasks.splice(newIndex, 0, updatedTask);

          const newGroups = [...localGroups];
          newGroups[activeGroupIndex] = { ...sourceGroup, tasks: activeTasks };
          newGroups[overGroupIndex] = { ...targetGroup, tasks: overTasks };
          setLocalGroups(newGroups);
        }
      } else {
        const activeContainer = active.data?.current?.sortable?.containerId;
        const overContainer = over.data?.current?.sortable?.containerId;

        const activeBucket =
          BUCKET_KEYS.find((k) =>
            localBuckets[k].some((t) => t.id === activeIdStr),
          ) ??
          resolveBucketForContainer(activeContainer) ??
          "active";

        const overBucket =
          resolveBucketForContainer(overIdStr) ??
          resolveBucketForContainer(overContainer) ??
          BUCKET_KEYS.find((k) =>
            localBuckets[k].some((t) => t.id === overIdStr),
          ) ??
          activeBucket;

        if (activeBucket === overBucket) {
          const list = localBuckets[activeBucket];
          const oldIndex = list.findIndex((t) => t.id === activeIdStr);
          const newIndex = resolveTargetIndex(
            list,
            overIdStr,
            over.data?.current?.sortable?.index,
          );

          if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
            setLocalBuckets((prev) => ({
              ...prev,
              [activeBucket]: arrayMove(prev[activeBucket], oldIndex, newIndex),
            }));
          }
        } else {
          const sourceList = localBuckets[activeBucket];
          const targetList = localBuckets[overBucket];
          const targetTask = sourceList.find((t) => t.id === activeIdStr);
          if (!targetTask) return;

          const newIndex = resolveTargetIndex(
            targetList,
            overIdStr,
            over.data?.current?.sortable?.index,
          );
          const nextDayPart = overBucket === "active" ? null : overBucket;

          setLocalBuckets((prev) => ({
            ...prev,
            [activeBucket]: prev[activeBucket].filter(
              (t) => t.id !== activeIdStr,
            ),
            [overBucket]: [
              ...prev[overBucket].slice(0, newIndex),
              {
                ...targetTask,
                day_part: nextDayPart,
                is_evening: nextDayPart === "evening",
              },
              ...prev[overBucket].slice(newIndex),
            ],
          }));
        }
      }
    },
    [localGroups, localBuckets, groupBy, getTaskUpdates],
  );

  const handleDragEnd = useCallback(
    (event: { active: { id: unknown }; over: { id: unknown } | null }) => {
      const { active, over } = event;

      if (!over) {
        resetDragState();
        return;
      }

      const activeIdStr = String(active.id);

      const commitDrop = (
        taskId: string,
        updates: TaskPlacement,
        hasFieldChanges: boolean,
        orderedIds: string[],
        allVisibleTasks: Task[],
        isSameSection: boolean,
      ) => {
        clearReleaseLockTimer();
        if (sortBy !== "custom") {
          setCustomSortEnteredViaDrag(true);
          setSortBy("custom");
        }

        if (hasFieldChanges) {
          updateMutation.mutate({ id: taskId, ...updates });
        }

        const pairs =
          sortBy === "custom"
            ? computeReorderPairs(
                taskId,
                orderedIds,
                preDragFlatTasksRef.current,
                isSameSection,
              )
            : computeFreezeOrderPairs(allVisibleTasks);

        if (pairs.length > 0) {
          reorderMutation.mutate(pairs);
        }

        if (hasFieldChanges || pairs.length > 0) {
          // Hold local presentation only across the optimistic cache-update tick,
          // not across the network round-trip (onSettled).
          setLockLocal(true);
          releaseLockTimerRef.current = setTimeout(() => {
            releaseLockTimerRef.current = null;
            setLockLocal(false);
          }, 0);
        } else {
          setLockLocal(false);
        }

        if (!isDesktop) {
          triggerHaptic("thud");
        }

        clearActiveDrag();
      };

      if (localGroups && localGroups.length > 0) {
        const finalGroup = localGroups.find((g) =>
          g.tasks.some((t) => t.id === activeIdStr),
        );
        if (!finalGroup) {
          clearActiveDrag();
          return;
        }

        const originalGroup = presentation.groups?.find((g) =>
          g.tasks.some((t) => t.id === activeIdStr),
        );
        const isSameSection = originalGroup?.title === finalGroup.title;

        const updates = getTaskUpdates(finalGroup.title);
        const originalTask =
          tasks.find((t) => t.id === activeIdStr) ??
          preDragFlatTasksRef.current.find((t) => t.id === activeIdStr);

        const hasChanged = originalTask
          ? Object.keys(updates).some(
              (key) =>
                (updates as Record<string, unknown>)[key] !==
                (originalTask as unknown as Record<string, unknown>)[key],
            )
          : false;

        if (
          hasChanged &&
          "do_date" in updates &&
          updates.do_date === null &&
          originalTask?.due_date
        ) {
          notify("Work date cleared; deadline kept");
        }

        commitDrop(
          activeIdStr,
          updates,
          hasChanged,
          finalGroup.tasks.map((t) => t.id),
          localGroups.flatMap((g) => g.tasks),
          isSameSection,
        );
      } else {
        const currentBucket = BUCKET_KEYS.find((k) =>
          localBuckets[k].some((t) => t.id === activeIdStr),
        );
        const origBuckets = toBuckets(presentation);
        const previousBucket = BUCKET_KEYS.find((k) =>
          origBuckets[k].some((t) => t.id === activeIdStr),
        );

        if (!currentBucket) {
          clearActiveDrag();
          return;
        }

        const draggedTask = localBuckets[currentBucket].find(
          (t) => t.id === activeIdStr,
        );
        if (!draggedTask) {
          clearActiveDrag();
          return;
        }

        const isSameSection = currentBucket === previousBucket;
        const hasChanged = !isSameSection;
        const nextDayPart = currentBucket === "active" ? null : currentBucket;
        const currentList = localBuckets[currentBucket];

        commitDrop(
          draggedTask.id,
          hasChanged
            ? { day_part: nextDayPart, is_evening: nextDayPart === "evening" }
            : {},
          hasChanged,
          currentList.map((t) => t.id),
          [
            ...localBuckets.active,
            ...localBuckets.morning,
            ...localBuckets.afternoon,
            ...localBuckets.evening,
          ],
          isSameSection,
        );
      }
    },
    [
      presentation,
      localGroups,
      localBuckets,
      resetDragState,
      clearActiveDrag,
      sortBy,
      tasks,
      getTaskUpdates,
      updateMutation,
      reorderMutation,
      isDesktop,
      triggerHaptic,
      setCustomSortEnteredViaDrag,
      setSortBy,
      clearReleaseLockTimer,
    ],
  );

  const handleDragCancel = useCallback(() => {
    resetDragState();
  }, [resetDragState]);

  return {
    activeTask,
    activeId,
    activeWidth,
    displayPresentation,
    isDragging: !!activeId,
    sensors,
    collisionDetection: closestCorners,
    onDragStart: handleDragStart,
    onDragOver: handleDragOver,
    onDragEnd: handleDragEnd,
    onDragCancel: handleDragCancel,
  };
}
