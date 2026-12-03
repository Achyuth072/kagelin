"use client";

import {
  useEffect,
  useMemo,
  useState,
  useCallback,
  startTransition,
} from "react";
import dynamic from "next/dynamic";
import { startOfWeek } from "date-fns";
import { useCalendarStore } from "@/lib/calendar/store";
import { useUiStore } from "@/lib/store/uiStore";
import { CalendarToolbar } from "@/components/calendar/CalendarToolbar";
import { CalendarTaskRail } from "@/components/calendar/CalendarTaskRail";
import { CalendarReconnectBanner } from "@/components/calendar/CalendarReconnectBanner";
import { MonthView } from "@/components/calendar/MonthView";
import { useCalendarEvents } from "@/lib/hooks/useCalendarEvents";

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
import { useCalendarSync } from "@/lib/hooks/useCalendarSync";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import type { CalendarEventUI } from "@/lib/types/calendar-event";
import { useTask } from "@/lib/hooks/useTasks";
import TaskSheet from "@/components/tasks/TaskSheet";
import {
  CalendarInspectorPanel,
  type CalendarInspectorItem,
} from "@/components/calendar/CalendarInspectorPanel";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/notify";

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
  { kind: "event"; event: CalendarEventUI } | { kind: "task"; taskId: string };

export default function CalendarPage() {
  const { currentDate, view, events, setView, setDate, openCreateEvent } =
    useCalendarStore();
  const isMobile = useIsMobile();
  const isDockedWide = useMediaQuery("(min-width: 1280px)");
  const isAnyModalOpen = useIsAnyModalOpen();
  const calendarTaskRailOpen = useUiStore(
    (state) => state.calendarTaskRailOpen,
  );
  const setCalendarTaskRailOpen = useUiStore(
    (state) => state.setCalendarTaskRailOpen,
  );
  const showTaskRail = !isMobile && (view === "day" || view === "week");
  const isTaskRailOpen = showTaskRail && calendarTaskRailOpen;
  const [selection, setSelection] = useState<InspectorSelection | null>(null);
  const selectedTaskId = selection?.kind === "task" ? selection.taskId : null;
  const { data: fullTask } = useTask(selectedTaskId);
  useCalendarEvents();
  // Wires sync triggers: mount (throttled), refocus, debounced post-edit push.
  useCalendarSync();

  const resolvedEvent =
    selection?.kind === "event"
      ? (events.find((e) => e.id === selection.event.id) ?? selection.event)
      : null;

  const currentInspectorItem = useMemo<CalendarInspectorItem | null>(() => {
    if (!isDockedWide || !selection) return null;
    if (selection.kind === "event" && resolvedEvent) {
      return { kind: "event", event: resolvedEvent };
    }
    if (selection.kind === "task" && fullTask) {
      return { kind: "task", task: fullTask };
    }
    return null;
  }, [isDockedWide, selection, resolvedEvent, fullTask]);

  const isInspectorOpen = Boolean(currentInspectorItem);
  const [preservedItem, setPreservedItem] =
    useState<CalendarInspectorItem | null>(null);

  useEffect(() => {
    if (currentInspectorItem) {
      setPreservedItem(currentInspectorItem);
    }
  }, [currentInspectorItem]);

  const activeInspectorItem = currentInspectorItem ?? preservedItem;

  const handleCloseInspector = useCallback(() => {
    setSelection(null);
  }, []);

  useEffect(() => {
    if (!isDockedWide || !isInspectorOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isAnyModalOpen) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]',
        )
      ) {
        return;
      }
      e.preventDefault();
      handleCloseInspector();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || isAnyModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.isConnected) return;
      if (target.closest(CALENDAR_DISMISS_IGNORE_SELECTOR)) return;
      handleCloseInspector();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isDockedWide, isInspectorOpen, isAnyModalOpen, handleCloseInspector]);

  // Success path (?connected=) is owned by ConnectCalendarDialog; only
  // failures surface here.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("oauth_error");
    if (oauthError) {
      notify.error(`Calendar connection failed: ${oauthError}`);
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

  const handleEventClick = useCallback(
    (event: CalendarEventUI) => {
      if (event.category === "task") {
        setSelection({ kind: "task", taskId: event.id });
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
            onDateNumberClick={handleDateNumberClick}
            onEventClick={handleEventClick}
          />
        );

      case "3day":
        return (
          <TimeGrid
            startDate={currentDate}
            daysToShow="auto"
            events={events}
            onDateNumberClick={handleDateNumberClick}
            onEventClick={handleEventClick}
          />
        );

      case "4day":
        return (
          <TimeGrid
            startDate={currentDate}
            daysToShow={4}
            events={events}
            onDateNumberClick={handleDateNumberClick}
            onEventClick={handleEventClick}
          />
        );

      case "week":
        return isMobile ? (
          <MobileWeekGrid
            events={events}
            onDateNumberClick={handleDateNumberClick}
            onEventClick={handleEventClick}
          />
        ) : (
          <TimeGrid
            startDate={startOfWeek(currentDate)}
            daysToShow={7}
            events={events}
            onDateNumberClick={handleDateNumberClick}
            onEventClick={handleEventClick}
          />
        );

      case "schedule":
        return (
          <ScheduleView
            events={events}
            startDate={new Date()}
            daysToShow={30}
          />
        );

      case "month":
      default:
        return (
          <MonthView
            currentDate={currentDate}
            events={events}
            onDateClick={handleDateClick}
            onDateNumberClick={handleDateNumberClick}
            onEventClick={handleEventClick}
          />
        );
    }
  };

  return (
    <div className="flex flex-col h-[var(--mobile-page-height)] md:h-dvh">
      <CalendarReconnectBanner />
      <CalendarToolbar
        events={events}
        onCreateEvent={() => {
          openCreateEvent();
        }}
      />
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {showTaskRail && (
          <div
            className={cn(
              "h-full overflow-hidden shrink-0 transition-[width,opacity] duration-200 motion-reduce:transition-none",
              isTaskRailOpen
                ? "w-[260px] opacity-100 pointer-events-auto"
                : "w-0 opacity-0 pointer-events-none",
            )}
            style={{ transitionTimingFunction: "var(--ease-seijaku)" }}
          >
            <CalendarTaskRail
              selectedTaskId={selectedTaskId}
              onSelectTask={(taskId) => setSelection({ kind: "task", taskId })}
              onClose={() => setCalendarTaskRailOpen(false)}
            />
          </div>
        )}

        <div className="flex-1 min-w-0 h-full relative">{renderView()}</div>

        {isDockedWide && (
          <div
            data-testid="docked-calendar-inspector"
            data-calendar-inspector="true"
            className={cn(
              "h-full overflow-hidden shrink-0 transition-[width,opacity,padding] duration-200 motion-reduce:transition-none",
              isInspectorOpen
                ? "w-[40%] opacity-100 pt-2 pr-4 pb-4 pl-2 pointer-events-auto"
                : "w-0 opacity-0 p-0 pointer-events-none",
            )}
            style={{ transitionTimingFunction: "var(--ease-seijaku)" }}
          >
            <CalendarInspectorPanel
              item={activeInspectorItem}
              onClose={handleCloseInspector}
            />
          </div>
        )}
      </div>

      <TaskSheet
        open={!isDockedWide && !!selectedTaskId && !!fullTask}
        onClose={() => setSelection(null)}
        initialTask={fullTask || null}
      />
    </div>
  );
}
