"use client";

import { useState, useMemo, useCallback } from "react";
import * as m from "motion/react-m";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useActiveTask } from "@/lib/hooks/useActiveTask";
import { useHabit, useHabits } from "@/lib/hooks/useHabits";
import { useTimerStore } from "@/lib/store/timerStore";
import { useTimerActions } from "@/components/TimerProvider";
import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { notify } from "@/lib/notify";
import type { Task } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";
import { cn } from "@/lib/utils";
import { categorizeTaskSchedule } from "@/lib/utils/task-metrics";
import { Target, Check, Repeat, Plus } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import { useProjects } from "@/lib/hooks/useProjects";
import { ReadableText } from "@/components/encryption/ReadableText";
import { EmptyState } from "@/components/ui/EmptyState";
import { useTaskActions } from "@/components/TaskActionsProvider";

function getEndOfToday(): Date {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}

export function FocusTaskPicker() {
  const [open, setOpen] = useState(false);
  const [showAllHabits, setShowAllHabits] = useState(false);
  const { trigger } = useHaptic();
  const { isGuestMode } = useAuth();
  const { data: projectsData } = useProjects();
  const { openAddTask } = useTaskActions();

  const activeTaskId = useTimerStore((s) => s.state.activeTaskId);
  const activeHabitId = useTimerStore((s) => s.state.activeHabitId);
  const [activeTab, setActiveTab] = useState<"tasks" | "habits">(
    activeHabitId ? "habits" : "tasks",
  );
  const taskSwitchBehavior = useTimerStore(
    (s) => s.settings.taskSwitchBehavior,
  );
  const { pause, cancel } = useTimerActions();
  const setActiveTaskId = useTimerStore((s) => s.setActiveTaskId);
  const setActiveHabitId = useTimerStore((s) => s.setActiveHabitId);

  const { data: resolvedActiveTask, isLoading: resolvedActiveTaskLoading } =
    useActiveTask(activeTaskId);
  const { data: resolvedActiveHabit, isLoading: resolvedActiveHabitLoading } =
    useHabit(activeHabitId ?? null);
  const { data: habitsData = [], isLoading: habitsLoading } = useHabits();

  const projectsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projectsData || []) map.set(p.id, p.color);
    return map;
  }, [projectsData]);

  const todayDateStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const { data: pickerTasks, isLoading: pickerLoading } = useQuery({
    queryKey: ["focus-tasks", todayDateStr, isGuestMode],
    queryFn: async () => {
      const endOfToday = getEndOfToday();
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const startISO = startOfToday.toISOString();
      const endISO = endOfToday.toISOString();
      if (isGuestMode) {
        return mockStore.getTasks().filter((t) => {
          if (t.parent_id) return false;
          const doDate = t.do_date ? new Date(t.do_date) : null;
          const dueDate = t.due_date ? new Date(t.due_date) : null;
          if (t.is_completed) {
            return (
              (doDate && doDate >= startOfToday && doDate <= endOfToday) ||
              (dueDate && dueDate >= startOfToday && dueDate <= endOfToday)
            );
          }
          return (
            (doDate && doDate <= endOfToday) ||
            (dueDate && dueDate <= endOfToday)
          );
        });
      }

      // Overdue backlog has no lower bound; page to prevent silent 1000-row cap.
      return getDataAdapter().tasks.listTasks({
        focusPicker: { startISO, endISO },
      });
    },
    enabled: open,
  });

  const groupedTasks = useMemo(() => {
    const overdue: Task[] = [];
    const rescheduleNeeded: Task[] = [];
    const today: Task[] = [];
    const now = new Date();
    for (const task of pickerTasks || []) {
      const category = categorizeTaskSchedule(task, now);
      if (category === "overdue") {
        overdue.push(task);
      } else if (category === "reschedule_needed") {
        rescheduleNeeded.push(task);
      } else if (
        category === "planned_today" ||
        category === "due_today" ||
        category === "unscheduled"
      ) {
        today.push(task);
      }
    }
    return { overdue, rescheduleNeeded, today };
  }, [pickerTasks]);

  const handleChipTap = useCallback(() => {
    trigger("toggle");
    setActiveTab(activeHabitId ? "habits" : "tasks");
    setShowAllHabits(false);
    setOpen(true);
  }, [trigger, activeHabitId]);

  const applySwitchBehavior = useCallback(() => {
    switch (taskSwitchBehavior) {
      case "pauseOnSwitch":
        pause();
        break;
      case "resetOnSwitch":
        cancel();
        break;
      case "keepRunning":
      default:
        break;
    }
  }, [taskSwitchBehavior, pause, cancel]);

  const selectTarget = useCallback(
    (label: string, applySelection: () => void) => {
      trigger("toggle");
      applySwitchBehavior();
      applySelection();
      setOpen(false);
      notify("Now focusing on " + label);
    },
    [applySwitchBehavior, trigger],
  );

  const handleSelectTask = useCallback(
    (task: Task) => {
      selectTarget(task.content ?? "", () => setActiveTaskId(task.id));
    },
    [selectTarget, setActiveTaskId],
  );

  const handleSelectHabit = useCallback(
    (habit: HabitWithEntries) => {
      selectTarget(habit.name ?? "", () =>
        setActiveHabitId(habit.id, habit.default_duration_minutes),
      );
    },
    [selectTarget, setActiveHabitId],
  );

  const isTargetLoading =
    (Boolean(activeTaskId) && resolvedActiveTaskLoading) ||
    (Boolean(activeHabitId) && resolvedActiveHabitLoading);
  const hasActiveTarget = Boolean(resolvedActiveTask || resolvedActiveHabit);
  const chipLabel = resolvedActiveTask
    ? `Change focus task: ${resolvedActiveTask?.content || ""}`
    : resolvedActiveHabit
      ? `Change focus habit: ${resolvedActiveHabit?.name || ""}`
      : "Select focus task";

  const renderTaskList = () => {
    if (pickerLoading) {
      return (
        <div className="space-y-3 py-4 px-4">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-3/4 rounded-md" />
        </div>
      );
    }

    const total = (pickerTasks || []).length;

    if (total === 0) {
      return (
        <EmptyState
          icon={Target}
          description="Pick one task, start the timer, and work only on that. Tasks due today show up here."
          action={{
            label: "Add task",
            onClick: () => {
              setOpen(false);
              openAddTask();
            },
            icon: Plus,
          }}
          className="py-8 gap-4"
        />
      );
    }

    const renderTaskRow = (task: Task) => {
      const isActive = task.id === activeTaskId;
      const isCompleted = task.is_completed;
      return (
        <button
          key={task.id}
          data-testid="task-row"
          type="button"
          disabled={isCompleted}
          onClick={() => !isCompleted && handleSelectTask(task)}
          className={cn(
            "w-full flex items-center gap-3 py-3 px-4 text-left transition-colors duration-100",
            isActive && "bg-accent",
            isCompleted && "opacity-40 pointer-events-none",
            !isCompleted && !isActive && "hover:bg-secondary/40 cursor-pointer",
          )}
          role="option"
          aria-selected={isActive}
        >
          <div
            className="w-1 h-8 rounded-full shrink-0"
            style={{
              backgroundColor: task.project_id
                ? (projectsMap.get(task.project_id) ?? "transparent")
                : "transparent",
            }}
          />
          <span
            className={cn(
              "flex-1 text-[15px] font-normal truncate",
              isCompleted && "line-through",
            )}
          >
            <ReadableText text={task.content} />
          </span>
          {task.recurrence && (
            <Repeat
              className="h-3 w-3 shrink-0 text-muted-foreground"
              strokeWidth={2.25}
            />
          )}
          {isActive && (
            <Check
              className="h-3.5 w-3.5 text-brand-text shrink-0"
              strokeWidth={2.25}
            />
          )}
        </button>
      );
    };

    const renderSection = (label: string, tasks: Task[]) => {
      if (tasks.length === 0) return null;
      return (
        <div key={label}>
          <div className="px-4 pt-3 pb-1 flex items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {label}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {tasks.length}
            </span>
          </div>
          {tasks.map(renderTaskRow)}
        </div>
      );
    };

    return (
      <div className="py-1">
        {renderSection("overdue", groupedTasks.overdue)}
        {renderSection("needs rescheduling", groupedTasks.rescheduleNeeded)}
        {renderSection("today", groupedTasks.today)}
      </div>
    );
  };

  const renderHabitList = () => {
    if (habitsLoading) {
      return (
        <div className="space-y-3 py-4 px-4">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-full rounded-md" />
        </div>
      );
    }

    if (habitsData.length === 0) {
      return (
        <EmptyState
          icon={Target}
          description="No active habits yet. Create a habit on the Habits page to time it here."
          className="py-8 gap-4"
        />
      );
    }

    const focusHabits = habitsData.filter((h) => h.allow_focus_timer);
    const otherHabits = habitsData.filter((h) => !h.allow_focus_timer);
    const visibleHabits = showAllHabits
      ? habitsData
      : habitsData.filter((h) => h.allow_focus_timer || h.id === activeHabitId);

    const renderHabitRow = (habit: HabitWithEntries) => {
      const isActive = habit.id === activeHabitId;
      return (
        <button
          key={habit.id}
          data-testid="habit-row"
          type="button"
          onClick={() => handleSelectHabit(habit)}
          className={cn(
            "w-full flex items-center gap-3 py-3 px-4 text-left transition-colors duration-100 cursor-pointer",
            isActive ? "bg-accent" : "hover:bg-secondary/40",
          )}
          role="option"
          aria-selected={isActive}
        >
          <div
            className="w-1 h-8 rounded-full shrink-0"
            style={{ backgroundColor: habit.color || "transparent" }}
          />
          <span className="flex-1 text-[15px] font-normal truncate">
            <ReadableText text={habit.name} />
          </span>
          {habit.default_duration_minutes != null && (
            <span className="text-[11px] font-mono text-muted-foreground shrink-0">
              {habit.default_duration_minutes}m
            </span>
          )}
          {habit.habit_type === "measurable" && habit.unit && (
            <span className="text-[11px] font-mono text-muted-foreground shrink-0">
              {habit.unit}
            </span>
          )}
          {isActive && (
            <Check
              className="h-3.5 w-3.5 text-brand-text shrink-0"
              strokeWidth={2.25}
            />
          )}
        </button>
      );
    };

    return (
      <div className="py-1" role="listbox" aria-label="Habits">
        {visibleHabits.length === 0 ? (
          <EmptyState
            icon={Target}
            description={`No focus-enabled habits yet. Enable Focus timer on a habit like Read or Exercise (${focusHabits.length} ready).`}
            className="py-6 gap-3"
          />
        ) : (
          visibleHabits.map(renderHabitRow)
        )}
        {otherHabits.length > 0 && (
          <div className="px-4 pt-2 pb-1">
            <button
              type="button"
              onClick={() => {
                trigger("toggle");
                setShowAllHabits((prev) => !prev);
              }}
              className="min-h-9 sm:min-h-0 py-1.5 sm:py-0 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              {showAllHabits
                ? "Hide non-focus habits"
                : `Show all habits (${otherHabits.length} more)`}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="flex justify-center mt-4 mb-0">
        <m.button
          onClick={handleChipTap}
          whileTap={{ scale: 0.97 }}
          className={cn(
            "flex items-center gap-2 rounded-full px-3 py-2 min-h-[36px] sm:min-h-[32px] max-w-[240px] truncate transition-colors duration-150 cursor-pointer",
            hasActiveTarget
              ? "bg-secondary/40 border border-border/60 hover:bg-secondary/60 hover:border-brand/40"
              : "border-dashed border-border/60 bg-transparent hover:bg-secondary/40 hover:border-brand/40",
          )}
          role="button"
          aria-label={chipLabel}
        >
          <Target
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            strokeWidth={2.25}
          />
          {isTargetLoading ? (
            <Skeleton className="h-3.5 w-20" />
          ) : resolvedActiveTask ? (
            <span className="text-foreground truncate text-[15px]">
              {resolvedActiveTask.content}
            </span>
          ) : resolvedActiveHabit ? (
            <span className="text-foreground truncate text-[15px]">
              {resolvedActiveHabit.name}
            </span>
          ) : (
            <span className="text-[13px] text-muted-foreground">Add task</span>
          )}
        </m.button>
      </div>

      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogContent className="sm:max-w-sm max-h-[85dvh] sm:max-h-[60vh] flex flex-col p-0 overflow-hidden border-border/80 shadow-none">
          <ResponsiveDialogHeader className="p-4 pb-2 shrink-0 text-left">
            <ResponsiveDialogTitle>Focus on</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="sr-only">
              Choose a task or habit for your focus session
            </ResponsiveDialogDescription>
            <div
              role="tablist"
              aria-label="Focus target type"
              className="mt-2 inline-flex w-full rounded-lg bg-secondary/60 p-0.5 border border-border/60"
            >
              {(["tasks", "habits"] as const).map((tab) => {
                const isSelected = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      trigger("toggle");
                      setActiveTab(tab);
                    }}
                    className={cn(
                      "flex-1 px-3 py-2 sm:py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer",
                      isSelected
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab === "tasks" ? "Tasks" : "Habits"}
                  </button>
                );
              })}
            </div>
          </ResponsiveDialogHeader>
          <div className="overflow-y-auto flex-1 min-h-0 scrollbar-hide px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">
            {activeTab === "tasks" ? renderTaskList() : renderHabitList()}
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
