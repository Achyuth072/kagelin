"use client";

import { CheckSquare, Plus, X } from "lucide-react";
import {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  memo,
} from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import {
  DragOverlay,
  defaultDropAnimationSideEffects,
  defaultAnnouncements,
  DndContext,
  MeasuringStrategy,
} from "@dnd-kit/core";
import { EmptyState } from "@/components/ui/EmptyState";
import { useTaskActions } from "@/components/TaskActionsProvider";
import { useTasks } from "@/lib/hooks/useTasks";
import type { TaskListFilter } from "@/lib/data";
import { useProjects } from "@/lib/hooks/useProjects";
import TaskSheet from "./TaskSheet";
import { TaskDetailPanel } from "./TaskDetailPanel";
import { TasksDayContextRail } from "./TasksDayContextRail";
import { NoteView } from "@/components/notes/NoteView";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { dailyNotePath } from "@/lib/vault/paths";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { isScrollbarClick } from "@/lib/utils/dom";
import type { Task, Project } from "@/lib/types/task";
import type { SortOption, GroupOption } from "@/lib/types/sorting";
import type { TaskGroup } from "@/lib/hooks/useTaskViewData";
import {
  getPasteOverrides,
  computeFreezeOrderPairs,
} from "@/lib/utils/task-dnd";
import { useTaskDnd } from "./useTaskDnd";
import {
  useReorderTasks,
  useDeleteTask,
  useToggleTask,
  useDuplicateTask,
} from "@/lib/hooks/useTaskMutations";
import { useUiStore } from "@/lib/store/uiStore";
import { notify } from "@/lib/notify";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { useHotkeys } from "@/lib/hooks/useHotkeys";
import { useTaskViewData, getBoardColumns } from "@/lib/hooks/useTaskViewData";
import { TaskListView } from "./TaskListView";
import { BatchTriageBar } from "./BatchTriageBar";
import dynamic from "next/dynamic";
import { TaskGhost } from "./TaskGhost";

const TaskBoard = dynamic(
  () => import("./TaskBoard").then((m) => m.TaskBoard),
  {
    ssr: false,
    loading: () => <BoardViewSkeleton />,
  },
);
import { useTimerStore } from "@/lib/store/timerStore";
import { useTimerActions } from "@/components/TimerProvider";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import {
  taskDomId,
  focusTextareaToEnd,
  TASK_TITLE_EDIT_ID,
} from "./task-utils";

export function BoardViewSkeleton() {
  return (
    <div
      data-testid="board-view-skeleton"
      className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-3 gap-4 h-full"
    >
      {[1, 2, 3].map((col) => (
        <div
          key={col}
          className="flex flex-col gap-3 rounded-xl border border-border/40 bg-secondary/10 p-4"
        >
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-4 w-6 rounded-full" />
          </div>
          <div className="space-y-3 pt-2">
            {[1, 2, 3].map((card) => (
              <div
                key={card}
                className="p-3 rounded-lg border border-border bg-background/60 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <Skeleton className="h-3.5 w-3.5 rounded-sm shrink-0" />
                  <Skeleton className="h-3.5 w-full rounded" />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Skeleton className="h-3 w-12 rounded" />
                  <Skeleton className="h-3 w-16 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// Suppress onDragOver announcements to prevent aria-live thrashing.
const dndAnnouncements = {
  ...defaultAnnouncements,
  onDragOver: () => undefined,
};

const VIM_DOUBLE_PRESS_TIMEOUT_MS = 500;

const DISMISS_IGNORE_SELECTOR = [
  '[data-testid="docked-task-inspector"]',
  '[data-testid="board-overlay-drawer"]',
  '[data-task-inspector="true"]',
  '[role="dialog"]',
  '[role="menu"]',
  '[data-radix-portal] [role="listbox"]',
  '[role="tooltip"]',
  '[role="alertdialog"]',
  "[data-radix-portal]",
  "[data-radix-popper-content-wrapper]",
  ".toaster",
  "[data-sonner-toaster]",
  '[role="tab"]',
  '[data-testid="view-mode-tabs"]',
  '[data-testid="board-inspect-mode-toggle"]',
  "[id^='task-item-']",
  "[data-task-row]",
  "[role='option']",
  "[role='gridcell']",
  ".group\\/card",
  ".group\\/item",
  "a[href]",
].join(", ");

function DailyNoteInspectorContent({
  date,
  onClose,
  showClose = true,
}: {
  date: string;
  onClose: () => void;
  showClose?: boolean;
}) {
  return (
    <div
      data-testid="daily-note-inspector"
      className="flex h-full min-h-0 flex-col bg-card"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-border/60">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-wider font-semibold text-brand-text">
            Daily Note
          </p>
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {date}
          </p>
        </div>
        {showClose && (
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground bg-secondary hover:bg-secondary/80 border border-border/80 transition-colors duration-150"
            aria-label="Close daily note"
          >
            <X className="h-5 w-5 opacity-80" strokeWidth={2.25} />
          </button>
        )}
      </div>
      <div className="flex flex-1 min-h-0 flex-col overflow-y-auto px-4 py-3">
        <NoteView
          path={dailyNotePath(date)}
          dailyDate={date}
          placeholder="Write your daily note…"
        />
      </div>
    </div>
  );
}

function InspectorCardShell({
  task,
  onClose,
  dailyNoteDate,
  onCloseDailyNote,
  shadowClass = "shadow-sm",
}: {
  task: Task | null;
  onClose: () => void;
  dailyNoteDate?: string | null;
  onCloseDailyNote?: () => void;
  shadowClass?: string;
}) {
  return (
    <div
      className={cn(
        "h-full w-full rounded-xl border border-border/80 bg-card overflow-hidden",
        shadowClass,
      )}
    >
      {dailyNoteDate && onCloseDailyNote ? (
        <DailyNoteInspectorContent
          date={dailyNoteDate}
          onClose={onCloseDailyNote}
        />
      ) : (
        task && <TaskDetailPanel task={task} onClose={onClose} />
      )}
    </div>
  );
}

function canScrollTaskListContainer(element: Element): boolean {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  if (
    element.tagName === "BODY" ||
    element.tagName === "HTML" ||
    element.classList.contains("no-dnd-scroll")
  ) {
    return false;
  }
  return element.dataset.taskListScrollContainer === "true";
}

function findCachedTask(
  queryClient: QueryClient,
  taskId: string | undefined,
): Task | undefined {
  if (!taskId) return undefined;
  for (const [, tasks] of queryClient.getQueriesData<Task[]>({
    queryKey: ["tasks"],
  })) {
    const found = tasks?.find((t) => t.id === taskId);
    if (found) return found;
  }
  return undefined;
}

interface TaskListProps {
  sortBy?: SortOption;
  groupBy?: GroupOption;
  projectId?: string | null;
  filter?: TaskListFilter;
  onTaskSelect?: (task: Task) => void;
}

function TaskListBase({
  sortBy = "date",
  groupBy = "none",
  projectId,
  filter,
  onTaskSelect,
}: TaskListProps) {
  const { data: tasks = [], isLoading } = useTasks({ projectId, filter });
  const { data: projectsData } = useProjects();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [selection, setSelectedTask] = useState<Task | null>(null);
  const selectedTask = useSyncExternalStore(
    (notify) => queryClient.getQueryCache().subscribe(notify),
    () => findCachedTask(queryClient, selection?.id) ?? selection,
    () => selection,
  );
  const [keyboardSelectedId, setKeyboardSelectedId] = useState<string | null>(
    null,
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastAnchorIdRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollParent, setScrollParent] = useState<HTMLDivElement | null>(null);
  const handleScrollContainerRef = useCallback((el: HTMLDivElement | null) => {
    scrollContainerRef.current = el;
    setScrollParent((prev) => (prev === el ? prev : el));
  }, []);
  const pendingDoublePressRef = useRef<{
    key: "g" | "y";
    timestamp: number;
  } | null>(null);
  const reorderMutation = useReorderTasks();
  const deleteMutation = useDeleteTask();
  const toggleMutation = useToggleTask();
  const duplicateMutation = useDuplicateTask();
  const customSortEnteredViaDrag = useUiStore(
    (state) => state.customSortEnteredViaDrag,
  );
  const setCustomSortEnteredViaDrag = useUiStore(
    (state) => state.setCustomSortEnteredViaDrag,
  );
  const viewMode = useUiStore((state) => state.viewMode);
  const quietChrome = useUiStore((state) => state.quietChrome);
  const isDockedWide = useMediaQuery("(min-width: 1280px)");
  const isDesktopInspector = isDockedWide && !onTaskSelect;
  const isBoardOverlay = isDesktopInspector && viewMode === "board";
  const isDockedSplit = isDesktopInspector && viewMode === "list";
  const isDesktop = useUiStore((state) => state.isDesktop);
  const selectedTaskId = useUiStore((state) => state.selectedTaskId);
  const setSelectedTaskId = useUiStore((state) => state.setSelectedTaskId);
  const activeDailyNoteDate = useUiStore((state) => state.activeDailyNoteDate);
  const setActiveDailyNoteDate = useUiStore(
    (state) => state.setActiveDailyNoteDate,
  );
  const isDailyNoteOpen = Boolean(activeDailyNoteDate) && !onTaskSelect;
  const isInspectorOpen = Boolean(selectedTask) || isDailyNoteOpen;
  const hasYankedTask = useUiStore((state) => !!state.yankedTaskId);
  const { openAddTask } = useTaskActions();
  const { trigger: triggerHaptic } = useHaptic();
  const setActiveTaskId = useTimerStore((state) => state.setActiveTaskId);
  const { stop: stopTimer } = useTimerActions();

  const projectsMap = useMemo(() => {
    const map = new Map<string, Project>();
    if (projectsData) {
      for (let i = 0; i < projectsData.length; i++) {
        map.set(projectsData[i].id, projectsData[i]);
      }
    }
    return map;
  }, [projectsData]);

  const processedTasks = useTaskViewData({
    tasks,
    sortBy,
    groupBy,
    projects: projectsData,
  });

  useEffect(() => {
    if (isDailyNoteOpen) {
      setSelectedTask(null);
    }
  }, [isDailyNoteOpen]);

  const handleCloseDailyNote = useCallback(() => {
    triggerHaptic("tick");
    setActiveDailyNoteDate(null);
    scrollContainerRef.current?.focus({ preventScroll: true });
  }, [triggerHaptic, setActiveDailyNoteDate]);

  useBackNavigation(isDailyNoteOpen && !isDesktopInspector, () => {
    setActiveDailyNoteDate(null);
  });

  const isAnyModalOpen =
    useIsAnyModalOpen() ||
    ((!!selectedTask || isDailyNoteOpen) && !isDesktopInspector);

  const dnd = useTaskDnd({
    presentation: processedTasks,
    tasks,
    projectsMap,
    groupBy,
    sortBy,
    isDesktop,
    disabled: isAnyModalOpen,
  });

  const listScrollTopRef = useRef(0);
  const boardScrollLeftRef = useRef(0);

  const handleContainerScroll = useCallback(() => {
    if (viewMode === "list" && scrollContainerRef.current) {
      listScrollTopRef.current = scrollContainerRef.current.scrollTop;
    } else if (viewMode === "board") {
      const board = scrollContainerRef.current?.querySelector(
        '[data-testid="task-board-container"]',
      );
      if (board) {
        boardScrollLeftRef.current = board.scrollLeft;
      }
    }
  }, [viewMode]);

  useLayoutEffect(() => {
    if (viewMode === "list" && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = listScrollTopRef.current;
    } else if (viewMode === "board") {
      const board = scrollContainerRef.current?.querySelector(
        '[data-testid="task-board-container"]',
      );
      if (board) {
        board.scrollLeft = boardScrollLeftRef.current;
      }
    }
  }, [viewMode]);

  const prevSortByRef = useRef(sortBy);
  const prevDisplayedFlatRef = useRef<Task[]>([]);
  useLayoutEffect(() => {
    const prevSortBy = prevSortByRef.current;
    prevSortByRef.current = sortBy;

    const prevDisplayed = prevDisplayedFlatRef.current;
    prevDisplayedFlatRef.current = processedTasks.groups
      ? processedTasks.groups.flatMap((g) => g.tasks)
      : [
          ...processedTasks.active,
          ...(processedTasks.morning ?? []),
          ...(processedTasks.afternoon ?? []),
          ...processedTasks.evening,
        ];

    if (sortBy !== "custom" || prevSortBy === "custom") return;
    if (customSortEnteredViaDrag) {
      setCustomSortEnteredViaDrag(false);
      return;
    }
    const pairs = computeFreezeOrderPairs(prevDisplayed);
    if (pairs.length === 0) return;

    // Pre-paint cache write prevents order jump.
    const orderById = new Map(pairs.map((p) => [p.id, p.day_order]));
    queryClient.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) =>
      old?.map((t) =>
        orderById.has(t.id)
          ? { ...t, day_order: orderById.get(t.id) as number }
          : t,
      ),
    );
    reorderMutation.mutate(pairs);
  }, [
    sortBy,
    processedTasks,
    reorderMutation,
    queryClient,
    customSortEnteredViaDrag,
    setCustomSortEnteredViaDrag,
  ]);

  const handleCloseDetail = useCallback(() => {
    triggerHaptic("tick");
    setSelectedTask(null);
    scrollContainerRef.current?.focus({ preventScroll: true });
  }, [triggerHaptic]);

  const [pendingFocusTitle, setPendingFocusTitle] = useState(false);

  const focusInspectorTitle = useCallback(() => {
    if (
      !focusTextareaToEnd(
        document.getElementById(
          TASK_TITLE_EDIT_ID,
        ) as HTMLTextAreaElement | null,
      )
    ) {
      setPendingFocusTitle(true);
    }
  }, []);

  useEffect(() => {
    if (pendingFocusTitle && selectedTask) {
      if (
        focusTextareaToEnd(
          document.getElementById(
            TASK_TITLE_EDIT_ID,
          ) as HTMLTextAreaElement | null,
        )
      ) {
        setPendingFocusTitle(false);
      }
    }
  }, [pendingFocusTitle, selectedTask]);

  const clearBatchSelection = useCallback(() => {
    setSelectedIds(new Set());
    lastAnchorIdRef.current = null;
  }, []);

  const toggleBatchSelectId = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    lastAnchorIdRef.current = id;
  }, []);

  useEffect(() => {
    clearBatchSelection();
  }, [viewMode, projectId, filter, clearBatchSelection]);

  const navigableTasks = useMemo(() => {
    const activeOrGrouped = processedTasks.groups
      ? processedTasks.groups.flatMap((g) => g.tasks)
      : [
          ...processedTasks.active,
          ...(processedTasks.morning ?? []),
          ...(processedTasks.afternoon ?? []),
          ...processedTasks.evening,
        ];
    return [...activeOrGrouped, ...processedTasks.completed];
  }, [processedTasks]);

  const handleTaskClick = useCallback(
    (task: Task, event?: React.MouseEvent) => {
      if (isAnyModalOpen) return;
      const isShift = !!event?.shiftKey;
      const isMetaOrCtrl = !!(event?.metaKey || event?.ctrlKey);

      if (
        viewMode === "list" &&
        (isShift || isMetaOrCtrl || selectedIds.size > 0)
      ) {
        event?.preventDefault();
        if (isShift && lastAnchorIdRef.current) {
          const anchorIdx = navigableTasks.findIndex(
            (t) => t.id === lastAnchorIdRef.current,
          );
          const targetIdx = navigableTasks.findIndex((t) => t.id === task.id);
          if (anchorIdx !== -1 && targetIdx !== -1) {
            const start = Math.min(anchorIdx, targetIdx);
            const end = Math.max(anchorIdx, targetIdx);
            setSelectedIds((prev) => {
              const next = new Set(prev);
              for (let i = start; i <= end; i++) {
                next.add(navigableTasks[i].id);
              }
              return next;
            });
            lastAnchorIdRef.current = task.id;
            return;
          }
        }
        toggleBatchSelectId(task.id);
        return;
      }

      (document.activeElement as HTMLElement)?.blur();
      if (onTaskSelect) {
        onTaskSelect(task);
      } else {
        setActiveDailyNoteDate(null);
        setSelectedTask(task);
        if (isDesktopInspector) {
          scrollContainerRef.current?.focus({ preventScroll: true });
        }
      }
    },
    [
      onTaskSelect,
      setActiveDailyNoteDate,
      isDesktopInspector,
      isAnyModalOpen,
      viewMode,
      selectedIds.size,
      navigableTasks,
      toggleBatchSelectId,
    ],
  );

  // Wait for the task to load before consuming the requested id.
  useEffect(() => {
    if (!selectedTaskId) return;
    const task = tasks.find((t) => t.id === selectedTaskId);
    if (!task) return;
    // Clear stale Vim focus so the next j/k starts from this task.
    setKeyboardSelectedId(null);
    handleTaskClick(task);
    setSelectedTaskId(null);
  }, [selectedTaskId, tasks, setSelectedTaskId, handleTaskClick]);

  const boardColumns = useMemo<TaskGroup[]>(
    () => getBoardColumns(processedTasks),
    [processedTasks],
  );

  // A click leaves no Vim cursor, so navigation continues from the inspected task.
  const navOriginId =
    keyboardSelectedId ?? (isDesktopInspector ? selectedTask?.id : null);

  const moveKeyboardSelection = (task: Task) => {
    setKeyboardSelectedId(task.id);
    if (isDesktopInspector && selectedTask && selectedTask.id !== task.id) {
      setSelectedTask(task);
    }
  };

  const handleListNav = (direction: 1 | -1) => {
    if (navigableTasks.length === 0) return;
    const currentIndex = navigableTasks.findIndex((t) => t.id === navOriginId);
    if (currentIndex === -1) {
      moveKeyboardSelection(navigableTasks[0]);
      return;
    }
    const nextIndex = currentIndex + direction;
    if (nextIndex >= 0 && nextIndex < navigableTasks.length) {
      moveKeyboardSelection(navigableTasks[nextIndex]);
    }
  };

  const handleBoardNav = (dirX: number, dirY: number) => {
    const totalBoardTasks = boardColumns.reduce(
      (acc, col) => acc + col.tasks.length,
      0,
    );
    if (totalBoardTasks === 0) return;

    let currentColIndex = -1;
    let currentRowIndex = -1;

    if (navOriginId) {
      for (let c = 0; c < boardColumns.length; c++) {
        const r = boardColumns[c].tasks.findIndex((t) => t.id === navOriginId);
        if (r !== -1) {
          currentColIndex = c;
          currentRowIndex = r;
          break;
        }
      }
    }

    if (currentColIndex === -1 || currentRowIndex === -1) {
      const firstNonEmptyCol = boardColumns.find((c) => c.tasks.length > 0);
      if (firstNonEmptyCol && firstNonEmptyCol.tasks.length > 0) {
        moveKeyboardSelection(firstNonEmptyCol.tasks[0]);
      }
      return;
    }

    if (dirY !== 0) {
      const col = boardColumns[currentColIndex];
      const nextRow = currentRowIndex + dirY;
      if (nextRow >= 0 && nextRow < col.tasks.length) {
        moveKeyboardSelection(col.tasks[nextRow]);
      }
    } else if (dirX !== 0) {
      let targetColIndex = currentColIndex + dirX;
      while (
        targetColIndex >= 0 &&
        targetColIndex < boardColumns.length &&
        boardColumns[targetColIndex].tasks.length === 0
      ) {
        targetColIndex += dirX;
      }
      if (
        targetColIndex >= 0 &&
        targetColIndex < boardColumns.length &&
        boardColumns[targetColIndex].tasks.length > 0
      ) {
        const targetCol = boardColumns[targetColIndex];
        const targetRowIndex = Math.min(
          currentRowIndex,
          targetCol.tasks.length - 1,
        );
        moveKeyboardSelection(targetCol.tasks[targetRowIndex]);
      }
    }
  };

  const clearPendingDoublePress = () => {
    pendingDoublePressRef.current = null;
  };

  const handleDoublePress = (key: "g" | "y", onDouble: () => void) => {
    const pending = pendingDoublePressRef.current;
    const now = Date.now();
    if (
      pending &&
      pending.key === key &&
      now - pending.timestamp < VIM_DOUBLE_PRESS_TIMEOUT_MS
    ) {
      clearPendingDoublePress();
      onDouble();
    } else {
      pendingDoublePressRef.current = { key, timestamp: now };
    }
  };

  const handleNavVertical = (dir: 1 | -1) => {
    clearPendingDoublePress();
    if (viewMode === "board") {
      handleBoardNav(0, dir);
    } else {
      handleListNav(dir);
    }
  };

  const handleNavHorizontal = (dir: 1 | -1) => {
    clearPendingDoublePress();
    if (viewMode === "board") {
      handleBoardNav(dir, 0);
    }
  };

  const getExtremeTask = (position: "first" | "last"): Task | undefined => {
    if (viewMode === "board") {
      const cols =
        position === "first" ? boardColumns : [...boardColumns].reverse();
      const targetCol = cols.find((c) => c.tasks.length > 0);
      if (!targetCol || targetCol.tasks.length === 0) return undefined;
      return position === "first"
        ? targetCol.tasks[0]
        : targetCol.tasks[targetCol.tasks.length - 1];
    }
    if (navigableTasks.length === 0) return undefined;
    return position === "first"
      ? navigableTasks[0]
      : navigableTasks[navigableTasks.length - 1];
  };

  const handleNavTop = () => {
    const task = getExtremeTask("first");
    if (task) moveKeyboardSelection(task);
  };

  const handleNavBottom = () => {
    clearPendingDoublePress();
    const task = getExtremeTask("last");
    if (task) moveKeyboardSelection(task);
  };

  const hasSelection = !!keyboardSelectedId;

  // Container holds DOM focus for aria-activedescendant without triggering dnd-kit on cards.
  useEffect(() => {
    if (hasSelection) {
      scrollContainerRef.current?.focus({ preventScroll: true });
    }
  }, [hasSelection]);

  // Primary pointer presses end Vim mode; the ring is keyboard-only focus.
  useEffect(() => {
    if (!hasSelection) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      setKeyboardSelectedId(null);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [hasSelection]);

  // Arrow keys scroll until a task is selected; vim keys always claim keypress.
  const hotkeyOptions = {
    preventDefault: true,
    enabled: !isAnyModalOpen,
  };
  const arrowHotkeyOptions = {
    preventDefault: hasSelection,
    enabled: !isAnyModalOpen,
  };

  useHotkeys("j", () => handleNavVertical(1), hotkeyOptions);
  useHotkeys("arrowdown", () => handleNavVertical(1), arrowHotkeyOptions);
  useHotkeys("k", () => handleNavVertical(-1), hotkeyOptions);
  useHotkeys("arrowup", () => handleNavVertical(-1), arrowHotkeyOptions);
  useHotkeys("l", () => handleNavHorizontal(1), hotkeyOptions);
  useHotkeys("arrowright", () => handleNavHorizontal(1), arrowHotkeyOptions);
  useHotkeys("h", () => handleNavHorizontal(-1), hotkeyOptions);
  useHotkeys("arrowleft", () => handleNavHorizontal(-1), arrowHotkeyOptions);
  useHotkeys(
    "g",
    (e) => {
      if (e.shiftKey) return;
      handleDoublePress("g", handleNavTop);
    },
    hotkeyOptions,
  );
  useHotkeys(
    ["shift+g", "G"],
    (e) => {
      if (!e.shiftKey) return;
      handleNavBottom();
    },
    hotkeyOptions,
  );

  const toggleSelected = () => {
    clearPendingDoublePress();
    if (!keyboardSelectedId) return;
    const task = navigableTasks.find((t) => t.id === keyboardSelectedId);
    if (task) {
      toggleMutation.mutate({
        id: task.id,
        is_completed: !task.is_completed,
      });
    }
  };

  useHotkeys("x", toggleSelected, hotkeyOptions);
  useHotkeys(
    "space",
    (e) => {
      if (keyboardSelectedId) {
        e.preventDefault();
        if (viewMode === "list" && selectedIds.size > 0) {
          toggleBatchSelectId(keyboardSelectedId);
        } else {
          toggleSelected();
        }
      }
    },
    arrowHotkeyOptions,
  );

  useHotkeys(
    ["enter", "o"],
    () => {
      clearPendingDoublePress();
      if (!keyboardSelectedId) return;
      const task = navigableTasks.find((t) => t.id === keyboardSelectedId);
      if (!task) return;

      if (isDesktopInspector) {
        setActiveDailyNoteDate(null);
        if (selectedTask?.id !== task.id) {
          setSelectedTask(task);
        }
        focusInspectorTitle();
      } else {
        handleTaskClick(task);
      }
    },
    hotkeyOptions,
  );

  useHotkeys(
    "f",
    () => {
      clearPendingDoublePress();
      if (!keyboardSelectedId) return;
      const task = navigableTasks.find((t) => t.id === keyboardSelectedId);
      if (task) {
        const timerState = useTimerStore.getState().state;
        triggerHaptic("thud");
        if (timerState.isRunning && timerState.activeTaskId === task.id) {
          stopTimer();
          return;
        }
        useTimerStore.getState().setActiveTaskId(task.id);
        useTimerStore.getState().requestFocusStart();
        router.push("/focus");
      }
    },
    hotkeyOptions,
  );

  useHotkeys(
    ["d", "backspace"],
    () => {
      clearPendingDoublePress();
      if (keyboardSelectedId) {
        const deletedId = keyboardSelectedId;
        const currentIndex = navigableTasks.findIndex(
          (t) => t.id === deletedId,
        );
        const nextTask =
          currentIndex !== -1 && currentIndex + 1 < navigableTasks.length
            ? navigableTasks[currentIndex + 1]
            : currentIndex > 0
              ? navigableTasks[currentIndex - 1]
              : null;

        handleNavVertical(1);
        deleteMutation.mutate(deletedId);

        if (selectedTask?.id === deletedId) {
          setSelectedTask(nextTask);
        }
      }
    },
    hotkeyOptions,
  );

  useHotkeys(
    "u",
    () => {
      clearPendingDoublePress();
      const triggerLastUndoAction = useUiStore.getState().triggerLastUndoAction;
      void triggerLastUndoAction();
    },
    hotkeyOptions,
  );

  useHotkeys(
    "y",
    (e) => {
      if (e.shiftKey) return;
      handleDoublePress("y", () => {
        if (keyboardSelectedId) {
          const task = navigableTasks.find((t) => t.id === keyboardSelectedId);
          if (task) {
            useUiStore.getState().setYankedTaskId(task.id);
            triggerHaptic("toggle");
            notify("Task yanked");
          }
        }
      });
    },
    hotkeyOptions,
  );

  useHotkeys(
    "p",
    (e) => {
      clearPendingDoublePress();
      const yankedTaskId = useUiStore.getState().yankedTaskId;
      if (!yankedTaskId) return;
      // Resolves fresh across task queries so cross-view edits since yank are reflected.
      const yankedTask =
        tasks.find((t) => t.id === yankedTaskId) ??
        queryClient
          .getQueriesData<Task[]>({ queryKey: ["tasks"] })
          .flatMap(([, data]) => data ?? [])
          .find((t) => t.id === yankedTaskId);
      if (!yankedTask) {
        useUiStore.getState().setYankedTaskId(null);
        notify.error("Yanked task no longer exists");
        return;
      }
      e.preventDefault();
      if (yankedTask.unreadable) {
        notify.error("Can't duplicate a task whose text can't be read");
        return;
      }
      const targetColumn =
        viewMode === "board"
          ? boardColumns.find((c) =>
              c.tasks.some((t) => t.id === keyboardSelectedId),
            )
          : undefined;
      const overrides = getPasteOverrides({
        projectId,
        filter,
        targetColumnTitle: targetColumn?.title,
        projectsMap,
        groupBy,
      });
      duplicateMutation.mutate(
        { sourceTask: yankedTask, overrides },
        {
          onSuccess: (newDuplicateTask) => {
            if (newDuplicateTask?.id) {
              setKeyboardSelectedId(newDuplicateTask.id);
            }
          },
        },
      );
    },
    hotkeyOptions,
  );

  useHotkeys(
    "escape",
    () => {
      clearPendingDoublePress();
      if (selectedIds.size > 0) {
        clearBatchSelection();
        return;
      }
      setKeyboardSelectedId(null);
      setSelectedTask(null);
      if (isDailyNoteOpen) {
        setActiveDailyNoteDate(null);
      }
      // Clear yanked task on Escape so GlobalHotkeys 'p' is not suppressed.
      if (hasYankedTask) useUiStore.getState().setYankedTaskId(null);
    },
    {
      enabled:
        !isAnyModalOpen &&
        (selectedIds.size > 0 ||
          hasSelection ||
          hasYankedTask ||
          !!selectedTask ||
          isDailyNoteOpen),
    },
  );

  const handleInspectorKeyDownCapture = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.closest('[role="listbox"]') ||
            (target.tagName === "TEXTAREA" && target.id !== TASK_TITLE_EDIT_ID))
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        scrollContainerRef.current?.focus({ preventScroll: true });
      }
    },
    [],
  );

  // Follow active task selection when desktop inspector is open during Vim traversal
  useEffect(() => {
    if (
      !isAnyModalOpen &&
      isDesktopInspector &&
      selectedTask &&
      keyboardSelectedId &&
      keyboardSelectedId !== selectedTask.id
    ) {
      const nextTask = navigableTasks.find((t) => t.id === keyboardSelectedId);
      if (nextTask) {
        setSelectedTask(nextTask);
      }
    }
  }, [
    isDesktopInspector,
    selectedTask,
    keyboardSelectedId,
    navigableTasks,
    isAnyModalOpen,
  ]);

  // Initial URL check: hydrate task from ?task=<id> without stripping it on
  // mount. Works at every tier (spec stories 21–22): on desktop the docked/
  // overlay inspector opens; below 1280px the TaskSheet modal opens and
  // ResponsiveDialog's useBackNavigation gives the native back-button
  // dismissal with a synthetic back anchor.
  const initialUrlCheckedRef = useRef(false);
  useEffect(() => {
    if (initialUrlCheckedRef.current || onTaskSelect) return;
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const taskIdFromUrl = url.searchParams.get("task");
    if (!taskIdFromUrl) {
      initialUrlCheckedRef.current = true;
      return;
    }
    if (tasks.length > 0) {
      initialUrlCheckedRef.current = true;
      const matchingTask = tasks.find((t) => t.id === taskIdFromUrl);
      if (matchingTask) {
        // Deep links are not keyboard navigation; don't mark the task as Vim-selected.
        setSelectedTask(matchingTask);
      }
    }
  }, [onTaskSelect, tasks]);

  // Inspecting a task reflects ?task=<id> via replaceState without pushing
  // history; closing strips it (also below 1280px, where the sheet's
  // onOpenChange -> setSelectedTask(null) drives this effect).
  useEffect(() => {
    if (onTaskSelect || !initialUrlCheckedRef.current) {
      return;
    }
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const currentParam = url.searchParams.get("task");

    if (selectedTask) {
      if (currentParam === selectedTask.id) return;
      url.searchParams.set("task", selectedTask.id);
    } else {
      if (!currentParam) return;
      url.searchParams.delete("task");
    }

    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [onTaskSelect, selectedTask]);

  // Global pointerdown listener for dismissing inspector on empty canvas, topbar, sidebar, or header
  useEffect(() => {
    if (!isDesktopInspector || !selectedTask) return;

    const handlePointerDown = (e: PointerEvent) => {
      // Only dismiss on primary click
      if (e.button !== 0 || dnd.isDragging) return;

      const target = e.target as HTMLElement | null;
      if (!target || !target.isConnected) return;

      // Retain inspection when interacting with a vertical or horizontal scrollbar
      if (isScrollbarClick(e, target)) return;

      // Retain inspection for interactions inside inspector, portalled overlays, tabs, or task cards
      if (target.closest(DISMISS_IGNORE_SELECTOR)) return;

      // Clicks on topbar, page header, app sidebar, or empty canvas voids: dismiss inspector
      handleCloseDetail();
    };

    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isDesktopInspector, selectedTask, dnd.isDragging, handleCloseDetail]);

  const [preservedTask, setPreservedTask] = useState<Task | null>(selectedTask);
  useEffect(() => {
    if (selectedTask) {
      setPreservedTask(selectedTask);
    }
  }, [selectedTask]);
  const activeInspectorTask = selectedTask ?? preservedTask;

  const overlayContent = useMemo(() => {
    if (!dnd.activeTask) return null;
    const project = projectsMap.get(dnd.activeTask.project_id || "inbox");
    const isBoard = viewMode === "board";
    const widthStyle =
      dnd.activeWidth != null ? { width: `${dnd.activeWidth}px` } : undefined;

    return (
      <div
        style={widthStyle}
        className={cn(
          "scale-[1.01] pointer-events-none will-change-transform",
          isBoard
            ? !dnd.activeWidth && "w-[280px]"
            : !dnd.activeWidth && "w-full max-w-[90vw]",
        )}
      >
        <TaskGhost
          task={dnd.activeTask}
          isDesktop={isDesktop}
          viewMode={viewMode}
          project={project}
        />
      </div>
    );
  }, [dnd.activeTask, dnd.activeWidth, projectsMap, isDesktop, viewMode]);

  if (isLoading) {
    if (viewMode === "board") {
      return <BoardViewSkeleton />;
    }
    return (
      <div className="px-4 md:px-6 py-4">
        <div className="space-y-0">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-12 md:h-8 md:border-b md:border-border/40 rounded-xl md:rounded-sm mx-2 md:mx-0 mb-2 md:mb-0 bg-muted/30 animate-pulse motion-reduce:animate-none"
            />
          ))}
        </div>
      </div>
    );
  }

  const dailyNoteDrawer = (
    <Drawer
      open={isDailyNoteOpen && !isDesktopInspector}
      onOpenChange={(open) => {
        if (!open) setActiveDailyNoteDate(null);
      }}
    >
      <DrawerContent className="p-0 overflow-hidden h-[90dvh] max-h-[90dvh] flex flex-col">
        <DrawerTitle className="sr-only">
          Daily Note {activeDailyNoteDate ?? ""}
        </DrawerTitle>
        <DrawerDescription className="sr-only">
          Daily reflection note and activity ledger for{" "}
          {activeDailyNoteDate ?? ""}
        </DrawerDescription>
        {activeDailyNoteDate && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
            <DailyNoteInspectorContent
              date={activeDailyNoteDate}
              onClose={handleCloseDailyNote}
              showClose={false}
            />
          </div>
        )}
      </DrawerContent>
    </Drawer>
  );

  if (
    processedTasks.active.length === 0 &&
    (processedTasks.morning?.length ?? 0) === 0 &&
    (processedTasks.afternoon?.length ?? 0) === 0 &&
    processedTasks.evening.length === 0 &&
    processedTasks.completed.length === 0
  ) {
    return (
      <>
        <div className="flex h-full w-full overflow-hidden">
          <div className="flex-1 min-w-0 px-4 md:px-6 max-md:flex max-md:h-full max-md:flex-col max-md:justify-center">
            <EmptyState
              className="max-md:py-8"
              icon={CheckSquare}
              description="Write down what you need to do. Add a date or a project when it helps."
              action={{
                label: "Add task",
                onClick: () => {
                  triggerHaptic("toggle");
                  openAddTask();
                },
                icon: Plus,
                shortcut: "N",
              }}
            />
          </div>
          {isDesktopInspector && isDailyNoteOpen && (
            <div
              data-testid="docked-task-inspector"
              data-task-inspector="true"
              className="h-full w-[380px] 2xl:w-[440px] shrink-0 overflow-hidden pt-2 pr-4 md:pr-6 pb-8 pl-2"
              onKeyDownCapture={handleInspectorKeyDownCapture}
            >
              <InspectorCardShell
                task={null}
                onClose={handleCloseDetail}
                dailyNoteDate={activeDailyNoteDate}
                onCloseDailyNote={handleCloseDailyNote}
              />
            </div>
          )}
        </div>
        {dailyNoteDrawer}
      </>
    );
  }

  return (
    <>
      <DndContext
        sensors={dnd.sensors}
        collisionDetection={dnd.collisionDetection}
        onDragStart={dnd.onDragStart}
        onDragOver={dnd.onDragOver}
        onDragEnd={dnd.onDragEnd}
        onDragCancel={dnd.onDragCancel}
        accessibility={{ announcements: dndAnnouncements }}
        measuring={{
          droppable: {
            strategy: MeasuringStrategy.WhileDragging,
          },
        }}
        autoScroll={{
          layoutShiftCompensation: false,
          threshold: {
            x: 0.1,
            y: 0.1,
          },
          acceleration: 10,
          canScroll: canScrollTaskListContainer,
        }}
      >
        <div className="flex h-full w-full overflow-hidden relative">
          <div
            ref={handleScrollContainerRef}
            data-task-list-scroll-container="true"
            role="grid"
            aria-label={viewMode === "board" ? "Task board" : "Task list"}
            tabIndex={0}
            onScroll={handleContainerScroll}
            aria-activedescendant={
              keyboardSelectedId ? taskDomId(keyboardSelectedId) : undefined
            }
            className={cn(
              "flex-1 min-w-0 w-full h-full scrollbar-hide relative overscroll-contain focus-visible:outline-none",
              viewMode === "board" ? "overflow-hidden" : "overflow-y-auto",
            )}
            style={{ contain: "strict" }}
          >
            {viewMode === "board" ? (
              <TaskBoard
                presentation={dnd.displayPresentation}
                projectsMap={projectsMap}
                onSelect={handleTaskClick}
                isDesktop={isDesktop}
                triggerHaptic={triggerHaptic}
                setActiveTaskId={setActiveTaskId}
                groupBy={groupBy}
                keyboardSelectedId={keyboardSelectedId}
                inspectedTaskId={isDesktop ? (selectedTask?.id ?? null) : null}
                isDndActive={dnd.isDragging}
                isDndDisabled={isAnyModalOpen}
                onScroll={handleContainerScroll}
                hasOverlayDrawer={isBoardOverlay && isInspectorOpen}
                onAddTask={() => openAddTask()}
              />
            ) : (
              <TaskListView
                processedTasks={processedTasks}
                activeTasks={dnd.displayPresentation.active}
                morningTasks={dnd.displayPresentation.morning}
                afternoonTasks={dnd.displayPresentation.afternoon}
                eveningTasks={dnd.displayPresentation.evening}
                groupTasks={dnd.displayPresentation.groups}
                handleTaskClick={handleTaskClick}
                onLongPressSelect={toggleBatchSelectId}
                keyboardSelectedId={keyboardSelectedId}
                inspectedTaskId={isDesktop ? (selectedTask?.id ?? null) : null}
                selectedIds={selectedIds}
                isDndActive={dnd.isDragging}
                isDndDisabled={isAnyModalOpen}
                scrollParent={scrollParent}
                projectsMap={projectsMap}
                isDesktop={isDesktop}
                triggerHaptic={triggerHaptic}
                setActiveTaskId={setActiveTaskId}
                onAddTask={() => openAddTask()}
              />
            )}
          </div>

          {isDockedSplit && !quietChrome && (
            <div className="relative h-full w-[380px] 2xl:w-[440px] shrink-0 overflow-hidden">
              <div
                aria-hidden={isInspectorOpen}
                className={cn(
                  "absolute inset-0 transition-opacity duration-150 motion-reduce:transition-none",
                  isInspectorOpen
                    ? "opacity-0 pointer-events-none"
                    : "opacity-100 pointer-events-auto",
                )}
                style={{ transitionTimingFunction: "var(--ease-fast)" }}
              >
                <TasksDayContextRail
                  tasks={tasks}
                  completedCount={tasks.filter((t) => t.is_completed).length}
                />
              </div>

              <div
                data-testid="docked-task-inspector"
                data-task-inspector="true"
                className={cn(
                  "absolute inset-0 h-full overflow-hidden z-10 transition-[opacity,transform] duration-150 motion-reduce:transition-none",
                  isInspectorOpen
                    ? "w-[380px] 2xl:w-[440px] opacity-100 translate-x-0 pt-2 pr-4 md:pr-6 pb-8 pl-2 pointer-events-auto"
                    : "w-0 opacity-0 translate-x-2 p-0 pointer-events-none",
                )}
                style={{ transitionTimingFunction: "var(--ease-fast)" }}
                onKeyDownCapture={handleInspectorKeyDownCapture}
              >
                <InspectorCardShell
                  task={isDailyNoteOpen ? null : activeInspectorTask}
                  onClose={handleCloseDetail}
                  dailyNoteDate={isDailyNoteOpen ? activeDailyNoteDate : null}
                  onCloseDailyNote={handleCloseDailyNote}
                />
              </div>
            </div>
          )}

          {isDockedSplit && quietChrome && (
            <div
              data-testid="docked-task-inspector"
              data-task-inspector="true"
              className={cn(
                "h-full overflow-hidden shrink-0 z-10 transition-[width,opacity,transform] duration-150 motion-reduce:transition-none",
                isInspectorOpen
                  ? "w-[380px] 2xl:w-[440px] opacity-100 translate-x-0 pt-2 pr-4 md:pr-6 pb-8 pl-2 pointer-events-auto"
                  : "w-0 opacity-0 translate-x-2 p-0 pointer-events-none",
              )}
              style={{ transitionTimingFunction: "var(--ease-fast)" }}
              onKeyDownCapture={handleInspectorKeyDownCapture}
            >
              <InspectorCardShell
                task={isDailyNoteOpen ? null : activeInspectorTask}
                onClose={handleCloseDetail}
                dailyNoteDate={isDailyNoteOpen ? activeDailyNoteDate : null}
                onCloseDailyNote={handleCloseDailyNote}
              />
            </div>
          )}

          {isBoardOverlay && !quietChrome && groupBy === "none" && (
            <TasksDayContextRail
              tasks={tasks}
              completedCount={tasks.filter((t) => t.is_completed).length}
            />
          )}

          {isBoardOverlay && (
            <div
              data-testid="board-overlay-drawer"
              data-task-inspector="true"
              className={cn(
                "absolute right-0 top-0 bottom-0 z-30 w-[440px] pt-2 pr-4 md:pr-6 pb-8 pl-0 transition-[transform,opacity] duration-200 motion-reduce:transition-none pointer-events-auto",
                isInspectorOpen
                  ? "translate-x-0 opacity-100"
                  : "translate-x-full opacity-0 pointer-events-none",
              )}
              style={{ transitionTimingFunction: "var(--ease-seijaku)" }}
              onKeyDownCapture={handleInspectorKeyDownCapture}
            >
              <InspectorCardShell
                task={isDailyNoteOpen ? null : activeInspectorTask}
                onClose={handleCloseDetail}
                dailyNoteDate={isDailyNoteOpen ? activeDailyNoteDate : null}
                onCloseDailyNote={handleCloseDailyNote}
                shadowClass="shadow-sm"
              />
            </div>
          )}
        </div>

        {typeof document !== "undefined" &&
          createPortal(
            <DragOverlay
              dropAnimation={{
                duration: 0,
                sideEffects: defaultDropAnimationSideEffects({
                  styles: {
                    active: { opacity: "0.5" },
                  },
                }),
              }}
            >
              {overlayContent}
            </DragOverlay>,
            document.body,
          )}
      </DndContext>

      <TaskSheet
        open={!!selectedTask && !isDesktopInspector}
        onClose={() => setSelectedTask(null)}
        initialTask={selectedTask}
      />

      {dailyNoteDrawer}

      {viewMode === "list" && selectedIds.size > 0 && (
        <BatchTriageBar
          selectedIds={selectedIds}
          projects={projectsData ?? []}
          onClear={clearBatchSelection}
        />
      )}
    </>
  );
}

const TaskList = memo(TaskListBase);
export default TaskList;
