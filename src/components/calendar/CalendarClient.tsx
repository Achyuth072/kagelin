"use client";

import { useEffect, useState, useCallback, startTransition } from "react";
import dynamic from "next/dynamic";
import { format, startOfWeek } from "date-fns";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useCalendarStore } from "@/lib/calendar/store";
import { useUiStore } from "@/lib/store/uiStore";
import { CalendarToolbar } from "@/components/calendar/CalendarToolbar";
import { CalendarTaskRail } from "@/components/calendar/CalendarTaskRail";
import { CalendarReconnectBanner } from "@/components/calendar/CalendarReconnectBanner";
import { MonthView } from "@/components/calendar/MonthView";
import { useCalendarEvents } from "@/lib/hooks/useCalendarEvents";
import { useCalendarSync } from "@/lib/hooks/useCalendarSync";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import type { CalendarEventUI } from "@/lib/types/calendar-event";
import type { Task } from "@/lib/types/task";
import { useTask } from "@/lib/hooks/useTasks";
import { useHabits } from "@/lib/hooks/useHabits";
import { useUpdateTask } from "@/lib/hooks/useTaskMutations";
import { HOUR_HEIGHT } from "@/lib/calendar/grid-constants";
import { formatOAuthError } from "@/lib/auth/auth-routes";
import {
  computeSnappedDropDate,
  scheduleTaskTimeblock,
} from "@/lib/calendar/timeblock-dnd";
import TaskSheet from "@/components/tasks/TaskSheet";
import { HabitSheet } from "@/components/habits/HabitSheet";
import {
  CalendarInspectorPanel,
  type CalendarInspectorItem,
} from "@/components/calendar/CalendarInspectorPanel";
import { NoteView } from "@/components/notes/NoteView";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { dailyNotePath } from "@/lib/vault/paths";
import { useOptionalVault } from "@/lib/vault/provider";
import { isScrollbarClick } from "@/lib/utils/dom";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/notify";

const TimeGrid = dynamic(
  () => import("@/components/calendar/TimeGrid").then((m) => m.TimeGrid),
  { ssr: false },
);
const MobileWeekGrid = dynamic(
  () =>
    import("@/components/calendar/MobileWeekGrid").then(
      (m) => m.MobileWeekGrid,
    ),
  { ssr: false },
);
const YearView = dynamic(
  () => import("@/components/calendar/YearView").then((m) => m.YearView),
  { ssr: false },
);
const ScheduleView = dynamic(
  () =>
    import("@/components/calendar/ScheduleView").then((m) => m.ScheduleView),
  { ssr: false },
);

const CALENDAR_DISMISS_IGNORE_SELECTOR = [
  '[data-testid="docked-calendar-inspector"]',
  '[data-calendar-inspector="true"]',
  '[data-calendar-task-rail="true"]',
  '[data-calendar-item="true"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="tooltip"]',
  "[data-radix-portal]",
  "[data-radix-popper-content-wrapper]",
  ".toaster",
  "[data-sonner-toaster]",
].join(", ");

type InspectorSelection =
  | { kind: "event"; event: CalendarEventUI }
  | { kind: "task"; taskId: string }
  | { kind: "habit"; habitId: string; date?: string }
  | { kind: "daily-note"; date: string };

export interface TimeblockDragPreview {
  dateKey: string;
  topPx: number;
  timeLabel: string;
  taskTitle: string;
}

export function CalendarClient() {
  const { currentDate, view, events, setView, setDate, openCreateEvent } =
    useCalendarStore();
  const isMobile = useIsMobile();
  const isDockedWide = useMediaQuery("(min-width: 1280px)");
  const isAnyModalOpen = useIsAnyModalOpen();
  const { formatTime } = useTimeFormat();
  const vault = useOptionalVault();
  const savedDailyNoteDates = vault?.savedDailyNoteDates;
  const calendarTaskRailOpen = useUiStore(
    (state) => state.calendarTaskRailOpen,
  );
  const setCalendarTaskRailOpen = useUiStore(
    (state) => state.setCalendarTaskRailOpen,
  );
  const showTaskRail =
    isDockedWide && (view === "day" || view === "week" || view === "4day");
  const isTaskRailOpen = showTaskRail && calendarTaskRailOpen;
  const [selection, setSelection] = useState<InspectorSelection | null>(null);
  const [activeDraggedTask, setActiveDraggedTask] = useState<Task | null>(null);
  const [dragPreview, setDragPreview] = useState<TimeblockDragPreview | null>(
    null,
  );
  const selectedTaskId = selection?.kind === "task" ? selection.taskId : null;
  const selectedHabitId =
    selection?.kind === "habit" ? selection.habitId : null;
  const selectedHabitDate =
    selection?.kind === "habit" ? selection.date : undefined;
  const { data: fullTask } = useTask(selectedTaskId);
  const { data: habits } = useHabits({ includeArchived: false });
  const fullHabit =
    selectedHabitId && habits
      ? (habits.find((h) => h.id === selectedHabitId) ?? null)
      : null;
  const updateTaskMutation = useUpdateTask();
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current;
    if (data?.type === "rail-task" && data.task) {
      setActiveDraggedTask(data.task as Task);
    }
  };

  const handleDragMove = (event: DragMoveEvent) => {
    const activeData = event.active.data.current;
    const overData = event.over?.data.current;
    if (
      activeData?.type !== "rail-task" ||
      !activeData.task ||
      overData?.type !== "day-column" ||
      !(overData.date instanceof Date) ||
      !event.over
    ) {
      setDragPreview(null);
      return;
    }

    const activeTop =
      event.active.rect.current.translated?.top ??
      event.active.rect.current.initial?.top;
    const offsetY =
      activeTop !== undefined ? activeTop - event.over.rect.top : 0;
    const snappedDate = computeSnappedDropDate(
      overData.date,
      offsetY,
      HOUR_HEIGHT,
    );
    const snappedMinutes =
      snappedDate.getHours() * 60 + snappedDate.getMinutes();
    const topPx = (snappedMinutes / 60) * HOUR_HEIGHT;
    const task = activeData.task as Task;

    setDragPreview({
      dateKey: format(overData.date, "yyyy-MM-dd"),
      topPx,
      timeLabel: formatTime(snappedDate),
      taskTitle: task.content?.trim() || "Untitled task",
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDraggedTask(null);
    setDragPreview(null);
    const activeData = event.active.data.current;
    const overData = event.over?.data.current;
    if (
      activeData?.type !== "rail-task" ||
      !activeData.task ||
      overData?.type !== "day-column" ||
      !(overData.date instanceof Date) ||
      !event.over
    ) {
      return;
    }

    const activeTop =
      event.active.rect.current.translated?.top ??
      event.active.rect.current.initial?.top;
    const offsetY =
      activeTop !== undefined ? activeTop - event.over.rect.top : 0;
    const snappedDate = computeSnappedDropDate(
      overData.date,
      offsetY,
      HOUR_HEIGHT,
    );

    scheduleTaskTimeblock({
      task: activeData.task as Task,
      snappedDate,
      updateTask: updateTaskMutation.mutate,
      notifyFn: notify,
      formatTime,
    });
  };
  useCalendarEvents();
  // Wires sync triggers: mount (throttled), refocus, debounced post-edit push.
  useCalendarSync();

  const resolvedEvent =
    selection?.kind === "event"
      ? (events.find((e) => e.id === selection.event.id) ?? selection.event)
      : null;

  const currentInspectorItem: CalendarInspectorItem | null =
    !isDockedWide || !selection
      ? null
      : selection.kind === "event" && resolvedEvent
        ? { kind: "event", event: resolvedEvent }
        : selection.kind === "task" && fullTask
          ? { kind: "task", task: fullTask }
          : selection.kind === "habit" && fullHabit
            ? { kind: "habit", habit: fullHabit, date: selection.date }
            : selection.kind === "daily-note"
              ? { kind: "daily-note", date: selection.date }
              : null;

  const isInspectorOpen = Boolean(isDockedWide && selection);
  const [preservedItem, setPreservedItem] =
    useState<CalendarInspectorItem | null>(null);

  useEffect(() => {
    if (!isDockedWide || !selection) return;
    if (selection.kind === "event" && resolvedEvent) {
      setPreservedItem({ kind: "event", event: resolvedEvent });
    } else if (selection.kind === "task" && fullTask) {
      setPreservedItem({ kind: "task", task: fullTask });
    } else if (selection.kind === "habit" && fullHabit) {
      setPreservedItem({
        kind: "habit",
        habit: fullHabit,
        date: selection.date,
      });
    } else if (selection.kind === "daily-note") {
      setPreservedItem({ kind: "daily-note", date: selection.date });
    }
  }, [isDockedWide, selection, resolvedEvent, fullTask, fullHabit]);

  const activeInspectorItem = currentInspectorItem ?? preservedItem;

  const handleCloseInspector = () => {
    setSelection(null);
  };

  useEffect(() => {
    if (!isDockedWide || !isInspectorOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isAnyModalOpen) return;
      const target =
        e.target instanceof Element
          ? e.target
          : document.activeElement instanceof Element
            ? document.activeElement
            : null;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="listbox"], [data-radix-popper-content-wrapper]',
        ) ||
        target?.tagName === "TEXTAREA" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        target?.closest('[role="listbox"]')
      ) {
        return;
      }
      e.preventDefault();
      setSelection(null);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || isAnyModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.isConnected) return;
      if (isScrollbarClick(e, target)) return;
      if (target.closest(CALENDAR_DISMISS_IGNORE_SELECTOR)) return;
      setSelection(null);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isDockedWide, isInspectorOpen, isAnyModalOpen]);

  // Success path (?connected=) is owned by ConnectCalendarDialog; only
  // failures surface here.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("oauth_error");
    if (oauthError) {
      notify.error(
        `Calendar connection failed: ${formatOAuthError(oauthError)}`,
      );
      window.history.replaceState({}, "", "/calendar");
    }
  }, []);

  useEffect(() => {
    if (isMobile && view === "4day") {
      setView("3day");
    } else if (!isMobile && view === "3day") {
      setView("4day");
    }
  }, [isMobile, view, setView]);

  const handleDateClick = useCallback(
    (date: Date) => {
      openCreateEvent(date);
    },
    [openCreateEvent],
  );

  const handleDateNumberClick = useCallback(
    (date: Date) => {
      startTransition(() => {
        setDate(date);
        setView("day");
      });
    },
    [setDate, setView],
  );

  const handleDailyNoteClick = useCallback((date: Date) => {
    setSelection({ kind: "daily-note", date: format(date, "yyyy-MM-dd") });
  }, []);

  const handleEventClick = useCallback(
    (event: CalendarEventUI) => {
      if (event.category === "task") {
        setSelection({ kind: "task", taskId: event.id });
      } else if (
        event.category === "habit" &&
        typeof event.metadata?.habitId === "string"
      ) {
        const blockDate =
          typeof event.metadata.date === "string"
            ? event.metadata.date
            : undefined;
        setSelection({
          kind: "habit",
          habitId: event.metadata.habitId,
          date: blockDate,
        });
      } else if (isDockedWide) {
        setSelection({ kind: "event", event });
      } else {
        openCreateEvent(undefined, event);
      }
    },
    [isDockedWide, openCreateEvent],
  );

  const renderView = () => {
    switch (view) {
      case "year":
        return (
          <YearView
            currentYear={currentDate.getFullYear()}
            onDateClick={handleDateClick}
          />
        );

      case "day":
        return (
          <TimeGrid
            startDate={currentDate}
            daysToShow={1}
            events={events}
            dragPreview={dragPreview}
            savedDailyNoteDates={savedDailyNoteDates}
            onDateNumberClick={handleDateNumberClick}
            onDailyNoteClick={handleDailyNoteClick}
            onEventClick={handleEventClick}
          />
        );

      case "3day":
        return (
          <TimeGrid
            startDate={currentDate}
            daysToShow="auto"
            events={events}
            dragPreview={dragPreview}
            savedDailyNoteDates={savedDailyNoteDates}
            onDateNumberClick={handleDateNumberClick}
            onDailyNoteClick={handleDailyNoteClick}
            onEventClick={handleEventClick}
          />
        );

      case "4day":
        return (
          <TimeGrid
            startDate={currentDate}
            daysToShow={4}
            events={events}
            dragPreview={dragPreview}
            savedDailyNoteDates={savedDailyNoteDates}
            onDateNumberClick={handleDateNumberClick}
            onDailyNoteClick={handleDailyNoteClick}
            onEventClick={handleEventClick}
          />
        );

      case "week":
        return isMobile ? (
          <MobileWeekGrid
            events={events}
            savedDailyNoteDates={savedDailyNoteDates}
            onDateNumberClick={handleDateNumberClick}
            onDailyNoteClick={handleDailyNoteClick}
            onEventClick={handleEventClick}
          />
        ) : (
          <TimeGrid
            startDate={startOfWeek(currentDate)}
            daysToShow={7}
            events={events}
            dragPreview={dragPreview}
            savedDailyNoteDates={savedDailyNoteDates}
            onDateNumberClick={handleDateNumberClick}
            onDailyNoteClick={handleDailyNoteClick}
            onEventClick={handleEventClick}
          />
        );

      case "schedule":
        return (
          <ScheduleView
            events={events}
            startDate={new Date()}
            daysToShow={30}
            onEventClick={handleEventClick}
          />
        );

      case "month":
      default:
        return (
          <MonthView
            currentDate={currentDate}
            events={events}
            savedDailyNoteDates={savedDailyNoteDates}
            onDateClick={handleDateClick}
            onDateNumberClick={handleDateNumberClick}
            onDailyNoteClick={handleDailyNoteClick}
            onEventClick={handleEventClick}
          />
        );
    }
  };

  return (
    <div className="flex flex-col h-(--mobile-page-height) md:h-dvh">
      <CalendarReconnectBanner />
      <CalendarToolbar
        events={events}
        onCreateEvent={() => {
          openCreateEvent();
        }}
      />
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          setActiveDraggedTask(null);
          setDragPreview(null);
        }}
      >
        <div className="flex-1 min-h-0 flex relative overflow-hidden">
          {showTaskRail && (
            <div
              className={cn(
                "h-full overflow-hidden shrink-0 transition-[width,opacity] duration-150 motion-reduce:transition-none",
                isTaskRailOpen
                  ? "w-65 opacity-100 pointer-events-auto"
                  : "w-0 opacity-0 pointer-events-none",
              )}
              style={{ transitionTimingFunction: "var(--ease-fast)" }}
            >
              <CalendarTaskRail
                selectedTaskId={selectedTaskId}
                onSelectTask={(taskId) =>
                  setSelection({ kind: "task", taskId })
                }
                onClose={() => setCalendarTaskRailOpen(false)}
              />
            </div>
          )}

          <div className="flex-1 min-w-0 h-full relative overflow-hidden">
            {renderView()}
          </div>

          {isDockedWide && (
            <div
              data-testid="docked-calendar-inspector"
              data-calendar-inspector="true"
              className={cn(
                "h-full overflow-hidden shrink-0 z-10 transition-[width,opacity,transform] duration-150 motion-reduce:transition-none",
                isInspectorOpen
                  ? "w-95 2xl:w-110 opacity-100 translate-x-0 py-3 pr-3 pl-2 pointer-events-auto"
                  : "w-0 opacity-0 translate-x-2 p-0 pointer-events-none",
              )}
              style={{ transitionTimingFunction: "var(--ease-fast)" }}
            >
              <CalendarInspectorPanel
                item={activeInspectorItem}
                onClose={handleCloseInspector}
              />
            </div>
          )}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeDraggedTask ? (
            <div className="w-55 rounded-lg border border-border bg-card px-2.5 py-2 text-xs font-medium text-foreground shadow-sm pointer-events-none">
              <span className="line-clamp-2 leading-snug">
                {activeDraggedTask.content || "Untitled task"}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <TaskSheet
        open={!isDockedWide && !!selectedTaskId && !!fullTask}
        onClose={() => setSelection(null)}
        initialTask={fullTask || null}
      />
      <HabitSheet
        open={!isDockedWide && !!selectedHabitId && !!fullHabit}
        onClose={() => setSelection(null)}
        initialHabit={fullHabit}
        initialTab="insights"
        entryDate={selectedHabitDate}
      />
      <Drawer
        open={!isDockedWide && selection?.kind === "daily-note"}
        onOpenChange={(open) => {
          if (!open) setSelection(null);
        }}
      >
        <DrawerContent className="p-0 overflow-hidden h-[90dvh] max-h-[90dvh] flex flex-col">
          <DrawerTitle className="sr-only">
            Daily Note {selection?.kind === "daily-note" ? selection.date : ""}
          </DrawerTitle>
          <DrawerDescription className="sr-only">
            Daily reflection note and activity ledger for{" "}
            {selection?.kind === "daily-note" ? selection.date : ""}
          </DrawerDescription>
          {selection?.kind === "daily-note" && (
            <div
              data-testid="daily-note-drawer"
              className="flex-1 min-h-0 flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-border/60">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-wider font-semibold text-brand-text">
                    Daily Note
                  </p>
                  <p className="font-mono text-xs tabular-nums text-muted-foreground">
                    {selection.date}
                  </p>
                </div>
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto px-4 py-3">
                <NoteView
                  path={dailyNotePath(selection.date)}
                  dailyDate={selection.date}
                  placeholder="Write your daily note…"
                />
              </div>
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </div>
  );
}
