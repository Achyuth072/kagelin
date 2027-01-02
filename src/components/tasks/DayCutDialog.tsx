"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { addDays, format } from "date-fns";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { DayClosedView } from "@/components/tasks/day-cut/DayClosedView";
import { StepOneReview } from "@/components/tasks/day-cut/StepOneReview";
import { StepTwoTriage } from "@/components/tasks/day-cut/StepTwoTriage";
import { StepThreeAnchor } from "@/components/tasks/day-cut/StepThreeAnchor";
import { buildLogWinInput } from "@/components/tasks/LogWinPopover";
import { buildFirstStepInput } from "@/components/tasks/shared/FirstStepForm";
import { useTasks } from "@/lib/hooks/useTasks";
import { useProjects } from "@/lib/hooks/useProjects";
import { useHabits } from "@/lib/hooks/useHabits";
import { useMarkHabitComplete } from "@/lib/hooks/useHabitMutations";
import { useTodayFocusTotalSeconds } from "@/lib/hooks/useTodayFocusSessions";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useUiStore } from "@/lib/store/uiStore";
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
  getTomorrowAnchorCandidates,
} from "@/lib/utils/day-cut";
import { selectHabitsToday } from "@/lib/utils/habits-today";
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
    () => getCloseTheDayTriageQueue(tasks, now).length,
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
    setQueue(getCloseTheDayTriageQueue(tasks, now));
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

      // Always allow Escape to dismiss the closed screen even if focus was
      // restored to document.body after transitioning from CommandDialog.
      if (step === "closed" && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
        return;
      }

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

  const isFullCanvasClosed = step === "closed" && justClosed;
  const isFolioClosed = step === "closed" && !justClosed;

  return (
    <ResponsiveDialogContent
      showClose={!isFullCanvasClosed}
      showHandle={!isFullCanvasClosed}
      className={cn(
        isFullCanvasClosed
          ? "fixed inset-0 left-0 top-0 translate-x-0 translate-y-0 max-w-none sm:max-w-none w-screen h-dvh max-h-dvh rounded-none border-0 bg-background p-0 shadow-none gap-0 flex flex-col justify-center overflow-y-auto"
          : isFolioClosed
            ? "sm:max-w-md bg-card border border-border-strong rounded-t-xl sm:rounded-xl p-0 overflow-hidden gap-0"
            : "sm:max-w-lg bg-card border border-border rounded-t-xl sm:rounded-xl p-0 overflow-hidden gap-0",
      )}
    >
      {step === "closed" ? (
        <ResponsiveDialogDescription className="sr-only">
          Summary of completed work and tomorrow&apos;s locked anchors.
        </ResponsiveDialogDescription>
      ) : (
        <ResponsiveDialogHeader className="px-6 pt-5 pb-4 border-b border-border text-left">
          <p className="text-[10px] sm:text-xs font-mono uppercase tracking-wider font-semibold text-brand-text">
            {headerEyebrow}
          </p>
          <ResponsiveDialogTitle className="text-lg font-medium tracking-tight text-foreground mt-1">
            {headerTitle}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="sr-only">
            Three-step Close the Day ritual to review progress, triage
            unfinished tasks, and pick tomorrow&apos;s anchors.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
      )}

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
          maxAnchors={MAX_TOMORROW_ANCHORS}
          onToggleAnchor={toggleAnchor}
          onConfirm={handleConfirmAnchors}
        />
      )}

      {step === "closed" && (
        <DayClosedView
          now={now}
          completedCount={completedToday.length + pendingLoggedWins.length}
          focusMinutes={focusMinutes}
          habitsDone={habitsToday.doneCount}
          habitsTotal={habitsToday.totalCount}
          anchors={lockedAnchors}
          lingeringCount={lingeringCount}
          fullCanvas={justClosed}
          onEditAnchors={handleEditAnchors}
          onTriageNew={handleTriageNew}
          onRerunRitual={handleRerunRitual}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialogContent>
  );
}
