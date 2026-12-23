"use client";

import { useRouter } from "next/navigation";
import { useTimerStore } from "@/lib/store/timerStore";
import { useHaptic } from "@/lib/hooks/useHaptic";
import type { Habit } from "@/lib/types/habit";

export function primeHabitFocus(
  habit: Pick<Habit, "id" | "default_duration_minutes">,
) {
  const store = useTimerStore.getState();
  const { state, settings } = store;
  const expectedSeconds =
    state.sessionDurationSeconds ?? settings.focusDuration * 60;
  const hasActiveOrPausedOtherSession =
    state.activeHabitId !== habit.id &&
    (state.isRunning ||
      state.endsAt != null ||
      state.mode !== "focus" ||
      state.remainingSeconds !== expectedSeconds);
  if (hasActiveOrPausedOtherSession) {
    store.cancel();
  }
  store.setActiveHabitId(habit.id, habit.default_duration_minutes);
  if (!useTimerStore.getState().state.isRunning) {
    store.requestFocusStart();
  }
}

export function useStartTaskFocus() {
  const router = useRouter();
  const { trigger } = useHaptic();

  return (taskId?: string) => {
    trigger("thud");
    const store = useTimerStore.getState();
    if (taskId) {
      store.setActiveTaskId(taskId);
    }
    store.requestFocusStart();
    router.push("/focus");
  };
}
