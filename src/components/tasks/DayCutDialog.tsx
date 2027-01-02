"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as m from "motion/react-m";
import { useReducedMotion } from "motion/react";
import { addDays, format } from "date-fns";
import {
  Archive,
  BookOpen,
  Calendar,
  CalendarArrowUp,
  Check,
  ChevronDown,
  Clock,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CollapsibleReveal } from "@/components/ui/collapsible-reveal";
import { NoteView } from "@/components/notes/NoteView";
import { ReadableText } from "@/components/encryption/ReadableText";
import { dailyNotePath } from "@/lib/vault/paths";
import { buildLogWinInput } from "@/components/tasks/LogWinPopover";
import {
  FirstStepForm,
  buildFirstStepInput,
} from "@/components/tasks/shared/FirstStepForm";
import { useTasks } from "@/lib/hooks/useTasks";
import { useProjects } from "@/lib/hooks/useProjects";
import { useHabits } from "@/lib/hooks/useHabits";
import { useMarkHabitComplete } from "@/lib/hooks/useHabitMutations";
import { useTodayFocusTotalSeconds } from "@/lib/hooks/useTodayFocusSessions";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useUiStore } from "@/lib/store/uiStore";
import { SEIJAKU_SPRING } from "@/lib/motion";
import {
  useBatchUpdateTasks,
  useCreateTask,
  useDeleteTask,
  useUpdateTask,
} from "@/lib/hooks/useTaskMutations";
import {
  buildDayCutUpdate,
  getCloseTheDayTriageQueue,
  getCompletedTodayTasks,
  getLingeringTasks,
  getTomorrowAnchorCandidates,
} from "@/lib/utils/day-cut";
import { selectHabitsToday } from "@/lib/utils/habits-today";
import { formatDueDate } from "./task-utils";
import type { Project, Task } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";

interface DayCutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type RitualStep = 1 | 2 | 3 | "closed";

interface DayCutTallies {
  today: number;
  tomorrow: number;
  someday: number;
  dropped: number;
}

const INITIAL_TALLIES: DayCutTallies = {
  today: 0,
  tomorrow: 0,
  someday: 0,
  dropped: 0,
};

const MAX_TOMORROW_ANCHORS = 3;

export function DayCutDialog({ open, onOpenChange }: DayCutDialogProps) {
  const [hasOpened, setHasOpened] = useState(open);
  if (open && !hasOpened) {
    setHasOpened(true);
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      {hasOpened ? (
        <DayCutDialogContent open={open} onOpenChange={onOpenChange} />
      ) : null}
    </ResponsiveDialog>
  );
}

function DayCutDialogContent({ open, onOpenChange }: DayCutDialogProps) {
  const { data: tasks = [], isLoading: tasksLoading } = useTasks({
    projectId: "all",
  });
  const { data: projects = [] } = useProjects();
  const { data: habits = [] } = useHabits();
  const { data: focusSeconds = 0 } = useTodayFocusTotalSeconds();

  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const batchUpdateTasks = useBatchUpdateTasks();
  const createTask = useCreateTask();
  const markHabitComplete = useMarkHabitComplete();
  const { trigger } = useHaptic();

  const dayClosedDate = useUiStore((state) => state.dayClosedDate);
  const dayClosedAnchorIds = useUiStore((state) => state.dayClosedAnchorIds);
  const markDayClosed = useUiStore((state) => state.markDayClosed);

  const liveNow = useCurrentTime(60_000);
  const [openedAt, setOpenedAt] = useState<Date | null>(null);
  const now =
    openedAt && openedAt.getTime() > liveNow.getTime() ? openedAt : liveNow;
  const todayKey = format(now, "yyyy-MM-dd");
  const tomorrowKey = format(addDays(now, 1), "yyyy-MM-dd");
  const isClosedToday = dayClosedDate === todayKey;

  const [step, setStep] = useState<RitualStep>(() =>
    isClosedToday ? "closed" : 1,
  );
  const [justClosed, setJustClosed] = useState(false);
  const [queue, setQueue] = useState<Task[]>(() =>
    getCloseTheDayTriageQueue(tasks, now),
  );
  const [index, setIndex] = useState(0);
  const [tallies, setTallies] = useState<DayCutTallies>(INITIAL_TALLIES);
  const [movedToTomorrowTasks, setMovedToTomorrowTasks] = useState<Task[]>([]);
  const [selectedAnchorIds, setSelectedAnchorIds] = useState<string[]>(() =>
    isClosedToday ? dayClosedAnchorIds : [],
  );
  const [anchorsInitialized, setAnchorsInitialized] = useState(false);

  const [winInput, setWinInput] = useState("");
  const [loggedWins, setLoggedWins] = useState<string[]>([]);
  const [baselineCompletedIds, setBaselineCompletedIds] = useState<Set<string>>(
    () => new Set(getCompletedTodayTasks(tasks, now).map((t) => t.id)),
  );
  const [stepFormOpen, setStepFormOpen] = useState(false);
  const [stepInput, setStepInput] = useState("");
  const [reflectionOpen, setReflectionOpen] = useState(false);

  const resetRitualState = useCallback(
    (nextStep: RitualStep, initialAnchors: string[], referenceNow: Date) => {
      setStep(nextStep);
      setJustClosed(false);
      setQueue(getCloseTheDayTriageQueue(tasks, referenceNow));
      setIndex(0);
      setTallies(INITIAL_TALLIES);
      setMovedToTomorrowTasks([]);
      setSelectedAnchorIds(initialAnchors);
      setAnchorsInitialized(false);
      setWinInput("");
      setLoggedWins([]);
      setBaselineCompletedIds(
        new Set(getCompletedTodayTasks(tasks, referenceNow).map((t) => t.id)),
      );
      setStepFormOpen(false);
      setStepInput("");
      setReflectionOpen(false);
    },
    [tasks],
  );

  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      prevOpenRef.current = false;
      return;
    }
    if (!tasksLoading && !prevOpenRef.current) {
      const freshNow = new Date();
      setOpenedAt(freshNow);
      const freshTodayKey = format(freshNow, "yyyy-MM-dd");
      const closedToday = dayClosedDate === freshTodayKey;
      resetRitualState(
        closedToday ? "closed" : 1,
        closedToday ? dayClosedAnchorIds : [],
        freshNow,
      );
      prevOpenRef.current = true;
    }
  }, [open, tasksLoading, dayClosedDate, dayClosedAnchorIds, resetRitualState]);

  const projectsMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) {
      map.set(p.id, p);
    }
    return map;
  }, [projects]);

  const completedToday = useMemo(
    () => getCompletedTodayTasks(tasks, now),
    [tasks, now],
  );
  const pendingLoggedWins = useMemo(() => {
    if (loggedWins.length === 0) return [];
    const newContentCounts = new Map<string, number>();
    for (const task of completedToday) {
      if (baselineCompletedIds.has(task.id)) continue;
      const key = (task.content ?? "").trim();
      newContentCounts.set(key, (newContentCounts.get(key) ?? 0) + 1);
    }
    const pending: string[] = [];
    for (const win of loggedWins) {
      const count = newContentCounts.get(win) ?? 0;
      if (count > 0) {
        newContentCounts.set(win, count - 1);
      } else {
        pending.push(win);
      }
    }
    return pending;
  }, [loggedWins, completedToday, baselineCompletedIds]);
  const focusMinutes = Math.round(focusSeconds / 60);

  const habitsToday = useMemo(
    () => selectHabitsToday(habits, now),
    [habits, now],
  );
  const pendingHabits = useMemo(
    () => habitsToday.items.filter((item) => !item.completedToday),
    [habitsToday],
  );
  const lingeringCount = useMemo(
    () => getLingeringTasks(tasks, now).length,
    [tasks, now],
  );

  const tomorrowCandidates = useMemo(() => {
    const fromTasks = getTomorrowAnchorCandidates(tasks, now);
    const seen = new Set(fromTasks.map((t) => t.id));
    const extras = movedToTomorrowTasks.filter((t) => !seen.has(t.id));
    return [...fromTasks, ...extras];
  }, [tasks, movedToTomorrowTasks, now]);

  const lockedAnchors = useMemo(() => {
    const ids = justClosed ? selectedAnchorIds : dayClosedAnchorIds;
    if (ids.length === 0) return [];
    const byId = new Map<string, Task>();
    for (const t of tomorrowCandidates) {
      if (!t.is_completed) byId.set(t.id, t);
    }
    const resolved: Task[] = [];
    for (const id of ids) {
      const task = byId.get(id);
      if (task) resolved.push(task);
    }
    return resolved;
  }, [justClosed, selectedAnchorIds, dayClosedAnchorIds, tomorrowCandidates]);

  const enterStep3 = useCallback(() => {
    if (!anchorsInitialized) {
      setSelectedAnchorIds(
        tomorrowCandidates.slice(0, MAX_TOMORROW_ANCHORS).map((t) => t.id),
      );
      setAnchorsInitialized(true);
    }
    setStep(3);
  }, [anchorsInitialized, tomorrowCandidates]);

  const remaining = Math.max(0, queue.length - index);
  const currentTask = remaining > 0 ? queue[index] : null;

  const advanceQueue = useCallback(() => {
    setStepFormOpen(false);
    setStepInput("");
    setIndex((prev) => prev + 1);
  }, []);

  const handleScheduleDecision = useCallback(
    (decision: "today" | "tomorrow" | "someday") => {
      if (!currentTask) return;
      trigger("tick");
      updateTask.mutate({
        id: currentTask.id,
        ...buildDayCutUpdate(decision, now),
      });
      if (decision === "tomorrow") {
        setMovedToTomorrowTasks((prev) =>
          prev.some((t) => t.id === currentTask.id)
            ? prev
            : [...prev, currentTask],
        );
      }
      setTallies((prev) => ({
        ...prev,
        [decision]: prev[decision] + 1,
      }));
      advanceQueue();
    },
    [currentTask, trigger, updateTask, now, advanceQueue],
  );

  const handleDrop = useCallback(() => {
    if (!currentTask) return;
    trigger("tick");
    deleteTask.mutate(currentTask.id);
    setTallies((prev) => ({
      ...prev,
      dropped: prev.dropped + 1,
    }));
    advanceQueue();
  }, [currentTask, trigger, deleteTask, advanceQueue]);

  const handleMoveRemainingToday = () => {
    if (remaining === 0) return;
    const remainingIds = queue.slice(index).map((t) => t.id);
    batchUpdateTasks.mutate({
      ids: remainingIds,
      updates: buildDayCutUpdate("today", now),
    });
    setTallies((prev) => ({
      ...prev,
      today: prev.today + remainingIds.length,
    }));
    setStepFormOpen(false);
    setStepInput("");
    setIndex(queue.length);
    notify.success(
      `Moved ${remainingIds.length} remaining ${remainingIds.length === 1 ? "task" : "tasks"} to today`,
    );
  };

  const handleLogWinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = winInput.trim();
    if (!trimmed) return;
    createTask.mutate(buildLogWinInput(trimmed, now));
    setLoggedWins((prev) => [...prev, trimmed]);
    setWinInput("");
  };

  const handleCheckOffHabit = useCallback(
    (habit: HabitWithEntries) => {
      trigger("tick");
      markHabitComplete.mutate({
        habitId: habit.id,
        date: todayKey,
        value: 1,
      });
    },
    [trigger, markHabitComplete, todayKey],
  );

  const handleBreakIntoStepSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTask) return;
    const trimmed = stepInput.trim();
    if (!trimmed) return;
    createTask.mutate(buildFirstStepInput(currentTask, trimmed));
    setStepInput("");
    setStepFormOpen(false);
    notify.success("Added step");
  };

  const toggleAnchor = useCallback(
    (taskId: string) => {
      const isSelected = selectedAnchorIds.includes(taskId);
      if (!isSelected && selectedAnchorIds.length >= MAX_TOMORROW_ANCHORS) {
        return;
      }
      trigger("tick");
      setSelectedAnchorIds((prev) =>
        prev.includes(taskId)
          ? prev.filter((id) => id !== taskId)
          : prev.length >= MAX_TOMORROW_ANCHORS
            ? prev
            : [...prev, taskId],
      );
    },
    [selectedAnchorIds, trigger],
  );

  const handleConfirmAnchors = useCallback(() => {
    const selectedSet = new Set(selectedAnchorIds);
    const unselectedOrders = tomorrowCandidates
      .filter((t) => !selectedSet.has(t.id))
      .map((t) => t.day_order);
    const baseOrder =
      unselectedOrders.length > 0
        ? Math.min(0, Math.min(...unselectedOrders) - selectedAnchorIds.length)
        : 0;

    selectedAnchorIds.forEach((id, idx) => {
      updateTask.mutate({
        id,
        do_date: tomorrowKey,
        day_order: baseOrder + idx,
      });
    });
    trigger("success");
    markDayClosed(todayKey, selectedAnchorIds);
    setJustClosed(true);
    setStep("closed");
  }, [
    selectedAnchorIds,
    tomorrowCandidates,
    updateTask,
    tomorrowKey,
    trigger,
    markDayClosed,
    todayKey,
  ]);

  const handleEditAnchors = useCallback(() => {
    const candidateIds = new Set(tomorrowCandidates.map((t) => t.id));
    const preserved = dayClosedAnchorIds.filter((id) => candidateIds.has(id));
    setSelectedAnchorIds(preserved.slice(0, MAX_TOMORROW_ANCHORS));
    setAnchorsInitialized(true);
    setStep(3);
  }, [tomorrowCandidates, dayClosedAnchorIds]);

  const handleTriageNew = useCallback(() => {
    const candidateIds = new Set(tomorrowCandidates.map((t) => t.id));
    const preserved = dayClosedAnchorIds.filter((id) => candidateIds.has(id));
    setQueue(getLingeringTasks(tasks, now));
    setIndex(0);
    setTallies(INITIAL_TALLIES);
    setSelectedAnchorIds(preserved.slice(0, MAX_TOMORROW_ANCHORS));
    setAnchorsInitialized(true);
    setStepFormOpen(false);
    setStepInput("");
    setStep(2);
  }, [tasks, now, tomorrowCandidates, dayClosedAnchorIds]);

  const handleRerunRitual = useCallback(() => {
    resetRitualState(1, [], now);
  }, [resetRitualState, now]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Never hijack Enter or single-key shortcuts when focus is on an interactive control.
      if (
        typeof target?.closest === "function" &&
        target.closest("button, a, [role='button'], [role='checkbox']")
      ) {
        return;
      }

      const key = e.key.toLowerCase();

      if (step === 1) {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          setStep(2);
          return;
        }
        const num = Number(e.key);
        if (num >= 1 && num <= 9 && pendingHabits[num - 1]) {
          e.preventDefault();
          e.stopPropagation();
          handleCheckOffHabit(pendingHabits[num - 1].habit);
        }
        return;
      }

      if (step === 2) {
        if (remaining > 0 && currentTask) {
          if (key === "t") {
            e.preventDefault();
            e.stopPropagation();
            handleScheduleDecision("today");
          } else if (key === "m") {
            e.preventDefault();
            e.stopPropagation();
            handleScheduleDecision("tomorrow");
          } else if (key === "s") {
            e.preventDefault();
            e.stopPropagation();
            handleScheduleDecision("someday");
          } else if (key === "x") {
            e.preventDefault();
            e.stopPropagation();
            handleDrop();
          }
        } else if (remaining === 0 && e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          enterStep3();
        }
        return;
      }

      if (step === 3) {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          handleConfirmAnchors();
          return;
        }
        const num = Number(e.key);
        if (num >= 1 && num <= 9 && tomorrowCandidates[num - 1]) {
          e.preventDefault();
          e.stopPropagation();
          toggleAnchor(tomorrowCandidates[num - 1].id);
        }
        return;
      }

      if (step === "closed" && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [
    open,
    step,
    remaining,
    currentTask,
    pendingHabits,
    tomorrowCandidates,
    handleCheckOffHabit,
    handleScheduleDecision,
    handleDrop,
    enterStep3,
    handleConfirmAnchors,
    toggleAnchor,
    onOpenChange,
  ]);

  const summaryParts = [
    tallies.today > 0 ? `${tallies.today} today` : null,
    tallies.tomorrow > 0 ? `${tallies.tomorrow} tomorrow` : null,
    tallies.someday > 0 ? `${tallies.someday} someday` : null,
    tallies.dropped > 0 ? `${tallies.dropped} dropped` : null,
  ].filter(Boolean);

  const headerEyebrow =
    step === "closed"
      ? "CLOSE THE DAY · COMPLETE"
      : `CLOSE THE DAY · STEP ${step} OF 3`;

  const headerTitle =
    step === 1
      ? "Review your day."
      : step === 2
        ? "Triage unfinished work."
        : step === 3
          ? "Pick tomorrow's anchor."
          : "Day closed.";

  return (
    <ResponsiveDialogContent className="sm:max-w-lg bg-card border border-border rounded-t-xl sm:rounded-xl p-0 overflow-hidden gap-0">
      <ResponsiveDialogHeader className="px-6 pt-5 pb-4 border-b border-border text-left">
        <p className="text-[10px] sm:text-xs font-mono uppercase tracking-wider font-semibold text-brand-text">
          {headerEyebrow}
        </p>
        <ResponsiveDialogTitle className="text-lg font-medium tracking-tight text-foreground mt-1">
          {headerTitle}
        </ResponsiveDialogTitle>
        <ResponsiveDialogDescription className="sr-only">
          Three-step Close the Day ritual to review progress, triage unfinished
          tasks, and pick tomorrow&apos;s anchors.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      {step === 1 && (
        <StepOneReview
          todayKey={todayKey}
          completedToday={completedToday}
          loggedWins={pendingLoggedWins}
          focusMinutes={focusMinutes}
          pendingHabits={pendingHabits}
          winInput={winInput}
          reflectionOpen={reflectionOpen}
          onToggleReflection={() => setReflectionOpen((prev) => !prev)}
          onWinInputChange={setWinInput}
          onLogWinSubmit={handleLogWinSubmit}
          onCheckOffHabit={handleCheckOffHabit}
          onContinue={() => setStep(2)}
        />
      )}

      {step === 2 && (
        <StepTwoTriage
          queueLength={queue.length}
          remaining={remaining}
          currentTask={currentTask}
          projectsMap={projectsMap}
          summaryParts={summaryParts}
          stepFormOpen={stepFormOpen}
          stepInput={stepInput}
          onOpenStepForm={() => setStepFormOpen(true)}
          onStepInputChange={setStepInput}
          onBreakIntoStepSubmit={handleBreakIntoStepSubmit}
          onScheduleDecision={handleScheduleDecision}
          onDrop={handleDrop}
          onMoveRemainingToday={handleMoveRemainingToday}
          onContinue={enterStep3}
        />
      )}

      {step === 3 && (
        <StepThreeAnchor
          candidates={tomorrowCandidates}
          selectedAnchorIds={selectedAnchorIds}
          onToggleAnchor={toggleAnchor}
          onConfirm={handleConfirmAnchors}
        />
      )}

      {step === "closed" && (
        <DayClosedView
          completedCount={completedToday.length + pendingLoggedWins.length}
          focusMinutes={focusMinutes}
          habitsDone={habitsToday.doneCount}
          habitsTotal={habitsToday.totalCount}
          anchors={lockedAnchors}
          lingeringCount={lingeringCount}
          animateEntrance={justClosed}
          onEditAnchors={handleEditAnchors}
          onTriageNew={handleTriageNew}
          onRerunRitual={handleRerunRitual}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialogContent>
  );
}

interface StepOneReviewProps {
  todayKey: string;
  completedToday: Task[];
  loggedWins: string[];
  focusMinutes: number;
  pendingHabits: ReturnType<typeof selectHabitsToday>["items"];
  winInput: string;
  reflectionOpen: boolean;
  onToggleReflection: () => void;
  onWinInputChange: (value: string) => void;
  onLogWinSubmit: (e: React.FormEvent) => void;
  onCheckOffHabit: (habit: HabitWithEntries) => void;
  onContinue: () => void;
}

function StepOneReview({
  todayKey,
  completedToday,
  loggedWins,
  focusMinutes,
  pendingHabits,
  winInput,
  reflectionOpen,
  onToggleReflection,
  onWinInputChange,
  onLogWinSubmit,
  onCheckOffHabit,
  onContinue,
}: StepOneReviewProps) {
  const totalCompleted = completedToday.length + loggedWins.length;

  return (
    <>
      <div className="p-6 flex flex-col gap-5 max-h-[65dvh] overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-foreground">
            <Check className="h-3.5 w-3.5 text-brand-text" strokeWidth={2.25} />
            {totalCompleted} completed
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-foreground">
            <Clock
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={2.25}
            />
            {focusMinutes}m focus
          </span>
        </div>

        {(completedToday.length > 0 || loggedWins.length > 0) && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              Completed today
            </p>
            <ul className="space-y-1 max-h-28 overflow-y-auto">
              {completedToday.slice(0, 5).map((task) => (
                <li
                  key={task.id}
                  className="text-xs text-foreground flex items-center gap-2"
                >
                  <Check
                    className="h-3 w-3 text-muted-foreground shrink-0"
                    strokeWidth={2.25}
                  />
                  <span className="truncate">
                    <ReadableText text={task.content} />
                  </span>
                </li>
              ))}
              {loggedWins.map((win, idx) => (
                <li
                  key={`win-${idx}`}
                  className="text-xs text-foreground flex items-center gap-2"
                >
                  <Sparkles
                    className="h-3 w-3 text-brand-text shrink-0"
                    strokeWidth={2.25}
                  />
                  <span className="truncate">{win}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {pendingHabits.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Repeat className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Remaining habits today</span>
            </div>
            <ul className="space-y-1.5">
              {pendingHabits.map((item) => {
                const name = item.habit.name ?? "Habit";
                return (
                  <li key={item.habit.id}>
                    <button
                      type="button"
                      onClick={() => onCheckOffHabit(item.habit)}
                      aria-label={`Check off ${name}`}
                      className="w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/60 hover:bg-accent px-3 py-2 text-left text-xs font-medium text-foreground transition-colors duration-150"
                    >
                      <span className="truncate">
                        <ReadableText text={name} />
                      </span>
                      <Check
                        className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                        strokeWidth={2.25}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <form onSubmit={onLogWinSubmit} className="space-y-1.5">
          <label
            htmlFor="close-day-log-win"
            className="text-xs font-medium text-muted-foreground block"
          >
            Log a win
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="close-day-log-win"
              aria-label="Log a win"
              value={winInput}
              onChange={(e) => onWinInputChange(e.target.value)}
              placeholder="Record an unplanned win..."
              className="h-9 text-xs"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={!winInput.trim()}
              className="h-9 shrink-0"
            >
              <Plus className="h-3.5 w-3.5 mr-1" strokeWidth={2.25} />
              Log win
            </Button>
          </div>
        </form>

        <div className="space-y-2 border-t border-border/60 pt-4">
          <button
            type="button"
            aria-expanded={reflectionOpen}
            onClick={onToggleReflection}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/80 bg-secondary/40 px-3 py-2 text-left text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
              <span>Add a daily reflection…</span>
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                reflectionOpen && "rotate-180",
              )}
              strokeWidth={2.25}
            />
          </button>
          <CollapsibleReveal open={reflectionOpen}>
            <div className="pt-2">
              <NoteView
                path={dailyNotePath(todayKey)}
                dailyDate={todayKey}
                showLedger={false}
                toolbarBgClassName="bg-card"
                placeholder="Write a brief reflection on today…"
              />
            </div>
          </CollapsibleReveal>
        </div>
      </div>

      <div className="px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex items-center justify-end">
        <Button type="button" onClick={onContinue} className="text-xs">
          Continue
        </Button>
      </div>
    </>
  );
}

interface StepTwoTriageProps {
  queueLength: number;
  remaining: number;
  currentTask: Task | null;
  projectsMap: Map<string, Project>;
  summaryParts: (string | null)[];
  stepFormOpen: boolean;
  stepInput: string;
  onOpenStepForm: () => void;
  onStepInputChange: (value: string) => void;
  onBreakIntoStepSubmit: (e: React.FormEvent) => void;
  onScheduleDecision: (decision: "today" | "tomorrow" | "someday") => void;
  onDrop: () => void;
  onMoveRemainingToday: () => void;
  onContinue: () => void;
}

function StepTwoTriage({
  queueLength,
  remaining,
  currentTask,
  projectsMap,
  summaryParts,
  stepFormOpen,
  stepInput,
  onOpenStepForm,
  onStepInputChange,
  onBreakIntoStepSubmit,
  onScheduleDecision,
  onDrop,
  onMoveRemainingToday,
  onContinue,
}: StepTwoTriageProps) {
  if (remaining === 0 || !currentTask) {
    return (
      <div className="px-6 py-10 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
          <Check className="h-5 w-5 text-muted-foreground" strokeWidth={2.25} />
        </div>
        <h3 className="text-base font-medium tracking-tight text-foreground">
          {queueLength === 0
            ? "Nothing unfinished to triage."
            : "Unfinished work triaged."}
        </h3>
        {summaryParts.length > 0 && (
          <p className="mt-1.5 font-mono text-xs tabular-nums text-muted-foreground">
            {summaryParts.join(" · ")}
          </p>
        )}
        <Button type="button" onClick={onContinue} className="mt-5 text-xs">
          Continue
        </Button>
      </div>
    );
  }

  const taskMetaParts: string[] = [];
  if (currentTask.do_date) {
    taskMetaParts.push(`Planned ${formatDueDate(currentTask.do_date)}`);
  }
  if (currentTask.due_date) {
    taskMetaParts.push(`Due ${formatDueDate(currentTask.due_date)}`);
  }
  const project = currentTask.project_id
    ? projectsMap.get(currentTask.project_id)
    : null;
  taskMetaParts.push(project?.name ?? "Inbox");
  if (currentTask.priority < 4) {
    taskMetaParts.push(`P${currentTask.priority}`);
  }

  const postponeCount = currentTask.postpone_count ?? 0;

  return (
    <>
      <div className="p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
          <span>{remaining} REMAINING</span>
          {postponeCount >= 3 && (
            <span
              data-testid="triage-postpone-tally"
              className="tabular-nums text-muted-foreground"
            >
              {postponeCount}×
            </span>
          )}
        </div>

        <div className="bg-secondary border border-border rounded-lg p-4 space-y-2.5">
          <p className="text-base font-medium text-foreground leading-snug break-words">
            <ReadableText text={currentTask.content} />
          </p>
          {taskMetaParts.length > 0 && (
            <p className="font-mono text-xs text-muted-foreground">
              {taskMetaParts.join(" · ")}
            </p>
          )}
          {currentTask.due_date && (
            <p className="text-xs text-muted-foreground">
              Someday clears Do Date only — Due Date (
              {formatDueDate(currentTask.due_date)}) stays intact.
            </p>
          )}

          {postponeCount >= 3 && (
            <div className="pt-1">
              {!stepFormOpen ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenStepForm}
                  className="h-9 sm:h-7 text-xs"
                >
                  Break into a Step
                </Button>
              ) : (
                <FirstStepForm
                  value={stepInput}
                  onChange={onStepInputChange}
                  onSubmit={onBreakIntoStepSubmit}
                  submitLabel="Add Step"
                  size="sm"
                  className="pt-1"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => onScheduleDecision("today")}
              className="h-10 px-3 rounded-lg bg-secondary hover:bg-accent border border-border text-xs font-medium text-foreground inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <Calendar
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
              />
              <span>Today</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-muted-foreground bg-card border border-border rounded px-1 py-0.5 leading-none">
                T
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onScheduleDecision("tomorrow")}
              className="h-10 px-3 rounded-lg bg-secondary hover:bg-accent border border-border text-xs font-medium text-foreground inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <CalendarArrowUp
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
              />
              <span>Tomorrow</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-muted-foreground bg-card border border-border rounded px-1 py-0.5 leading-none">
                M
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onScheduleDecision("someday")}
              className="h-10 px-3 rounded-lg bg-secondary hover:bg-accent border border-border text-xs font-medium text-foreground inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <Archive
                className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                strokeWidth={2.25}
              />
              <span>Someday</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-muted-foreground bg-card border border-border rounded px-1 py-0.5 leading-none">
                S
              </kbd>
            </button>

            <button
              type="button"
              onClick={onDrop}
              className="h-10 px-3 rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-150"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
              <span>Drop</span>
              <kbd className="hidden sm:inline-flex font-mono text-[10px] text-destructive-foreground/90 bg-destructive-foreground/15 border border-destructive-foreground/25 rounded px-1 py-0.5 leading-none">
                X
              </kbd>
            </button>
          </div>

          <p className="text-xs text-muted-foreground text-center">
            Dropping unneeded work is progress.
          </p>
        </div>
      </div>

      <div className="px-6 py-3.5 border-t border-border/80 bg-background flex items-center justify-end">
        <button
          type="button"
          onClick={onMoveRemainingToday}
          className="min-h-9 sm:min-h-0 px-2 -mx-2 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground transition-seijaku-fast"
        >
          Move remaining ({remaining}) to Today
        </button>
      </div>
    </>
  );
}

interface StepThreeAnchorProps {
  candidates: Task[];
  selectedAnchorIds: string[];
  onToggleAnchor: (taskId: string) => void;
  onConfirm: () => void;
}

function StepThreeAnchor({
  candidates,
  selectedAnchorIds,
  onToggleAnchor,
  onConfirm,
}: StepThreeAnchorProps) {
  return (
    <>
      <div className="p-6 flex flex-col gap-4 max-h-[65dvh] overflow-y-auto">
        <p className="text-xs text-muted-foreground">
          Select 1–3 tasks to place at the top of tomorrow&apos;s list.
        </p>

        {candidates.length === 0 ? (
          <div className="rounded-lg border border-border bg-secondary/50 px-4 py-6 text-center text-xs text-muted-foreground">
            No tasks scheduled for tomorrow yet.
          </div>
        ) : (
          <ul className="space-y-2">
            {candidates.map((task) => {
              const selectedIndex = selectedAnchorIds.indexOf(task.id);
              const isSelected = selectedIndex !== -1;
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleAnchor(task.id)}
                    className={cn(
                      "w-full flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left text-xs transition-colors duration-150",
                      isSelected
                        ? "border-brand bg-secondary text-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary/50",
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "h-5 w-5 rounded-full border inline-flex items-center justify-center font-mono text-[10px] shrink-0",
                          isSelected
                            ? "border-brand bg-brand text-brand-foreground"
                            : "border-border bg-background text-muted-foreground",
                        )}
                      >
                        {isSelected ? selectedIndex + 1 : ""}
                      </span>
                      <span className="truncate font-medium">
                        <ReadableText text={task.content} />
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex items-center justify-between">
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {selectedAnchorIds.length}/{MAX_TOMORROW_ANCHORS} selected
        </span>
        <Button type="button" onClick={onConfirm} className="text-xs">
          Close the Day
        </Button>
      </div>
    </>
  );
}

interface DayClosedViewProps {
  completedCount: number;
  focusMinutes: number;
  habitsDone: number;
  habitsTotal: number;
  anchors: Task[];
  lingeringCount: number;
  animateEntrance: boolean;
  onEditAnchors: () => void;
  onTriageNew: () => void;
  onRerunRitual: () => void;
  onDone: () => void;
}

function DayClosedView({
  completedCount,
  focusMinutes,
  habitsDone,
  habitsTotal,
  anchors,
  lingeringCount,
  animateEntrance,
  onEditAnchors,
  onTriageNew,
  onRerunRitual,
  onDone,
}: DayClosedViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = animateEntrance && !prefersReducedMotion;

  return (
    <>
      <m.div
        initial={
          shouldAnimate
            ? { opacity: 0, scale: 0.96, y: 6 }
            : prefersReducedMotion && animateEntrance
              ? { opacity: 0 }
              : false
        }
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={SEIJAKU_SPRING}
        className="p-6 flex flex-col gap-4 max-h-[65dvh] overflow-y-auto"
      >
        <div className="flex items-center gap-3">
          <m.div
            initial={shouldAnimate ? { scale: 0.92, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            transition={SEIJAKU_SPRING}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-brand/30 bg-brand/10"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5 text-brand-text"
            >
              <m.path
                d="M5 12.5 9.5 17 19 7.5"
                stroke="currentColor"
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={shouldAnimate ? { pathLength: 0, opacity: 0 } : false}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ ...SEIJAKU_SPRING, delay: 0.06 }}
              />
            </svg>
          </m.div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              {anchors.length > 0
                ? "Tomorrow's first step is ready."
                : "Everything's wrapped for today."}
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
              {completedCount} completed · {focusMinutes}m focus
              {habitsTotal > 0 ? ` · ${habitsDone}/${habitsTotal} habits` : ""}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-secondary/50 p-3.5 space-y-2.5">
          <p className="text-[10px] font-mono uppercase tracking-wider font-semibold text-muted-foreground">
            Tomorrow&apos;s anchors
          </p>
          {anchors.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No anchors picked for tomorrow.
            </p>
          ) : (
            <ol className="space-y-2">
              {anchors.map((task, idx) => (
                <li
                  key={task.id}
                  className="flex items-center gap-2.5 text-xs text-foreground"
                >
                  <span className="h-5 w-5 shrink-0 rounded-full border border-brand/40 bg-brand/10 text-brand-text inline-flex items-center justify-center font-mono text-[10px] tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="truncate font-medium">
                    <ReadableText text={task.content} />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </m.div>

      <div className="px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {lingeringCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onTriageNew}
              className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Triage {lingeringCount} new
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onEditAnchors}
            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            Edit tomorrow&apos;s anchors
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRerunRitual}
            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            Re-run ritual
          </Button>
        </div>
        <Button type="button" onClick={onDone} className="text-xs">
          Done
        </Button>
      </div>
    </>
  );
}
