"use client";

import { useEffect, useCallback, useRef } from "react";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { focusMutations } from "@/lib/mutations/focus";
import { useUiStore } from "@/lib/store/uiStore";
import { useFocusHistoryStore } from "@/lib/store/focusHistoryStore";
import { useAuth } from "@/components/AuthProvider";
import { useFocusSounds } from "@/lib/hooks/useFocusSounds";
import { usePathname } from "next/navigation";
import { usePushNotifications } from "@/lib/hooks/usePushNotifications";
import { notify } from "@/lib/notify";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useTimerStore } from "@/lib/store/timerStore";
import { useTimerSync } from "@/lib/hooks/useTimerSync";
import { getDeviceId } from "@/lib/store/deviceId";
import { TimerState, getDurationForMode } from "@/lib/types/timer";
import { trackTelemetry } from "@/lib/telemetry/client";
import { markFirstAction } from "@/lib/telemetry/store";
import {
  FOCUS_DURATION_MINUTES_MIN,
  FOCUS_DURATION_MINUTES_MAX,
} from "@/lib/schemas/telemetry";

function clampFocusDurationMinutes(minutes: number): number {
  return Math.max(
    FOCUS_DURATION_MINUTES_MIN,
    Math.min(FOCUS_DURATION_MINUTES_MAX, Math.round(minutes) || 1),
  );
}

type TimerCompleteEvent = CustomEvent<{
  prevState: TimerState;
  nextState: TimerState;
  options?: {
    skipLog?: boolean;
    skipToast?: boolean;
    skipNotification?: boolean;
  };
}>;

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60)
    .toString()
    .padStart(2, "0");
  const secs = (safe % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

export function useFocusTimer() {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { showNotification } = usePushNotifications();
  const { isGuestMode } = useAuth();
  const { play } = useFocusSounds();
  const { trigger } = useHaptic();

  const {
    state,
    settings,
    isLoaded,
    start: storeStart,
    pause: storePause,
    stop: storeStop,
    cancel: storeCancel,
    skip: storeSkip,
    tick,
    reconcile,
    updateSettings: storeUpdateSettings,
    setLoaded,
  } = useTimerStore();

  const { upsertTimerState, claimTimerCompletion, hydrate } = useTimerSync();

  const syncToServer = useCallback(async () => {
    try {
      await upsertTimerState();
    } catch (err) {
      void recordDiagnosticError(err);
    }
  }, [upsertTimerState]);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setLoaded(true);
    }
  }, [setLoaded]);

  const { mutate: logFocusSessionMutation } = useMutation({
    mutationKey: ["logFocusSession"],
    mutationFn: focusMutations.logSession,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["goal-progress"] });
      queryClient.invalidateQueries({ queryKey: ["heatmap-data"] });
      queryClient.invalidateQueries({ queryKey: ["today-focus-count"] });
      queryClient.invalidateQueries({ queryKey: ["has-focus-log"] });
      queryClient.invalidateQueries({ queryKey: ["habit-focus-summary"] });
    },
  });

  useEffect(() => {
    const handleComplete = async (event: Event) => {
      const customEvent = event as TimerCompleteEvent;
      const { prevState, nextState, options } = customEvent.detail;

      // Atomic claim prevents duplicate session logs across concurrent devices.
      if (prevState.endsAt != null) {
        try {
          const won = await claimTimerCompletion(prevState.endsAt);
          if (!won) return;
        } catch (err) {
          void recordDiagnosticError(err);
        }
      } else {
        try {
          await syncToServer();
        } catch (err) {
          void recordDiagnosticError(err);
        }
      }

      if (!options?.skipLog && prevState.mode === "focus") {
        const completedSeconds =
          prevState.sessionDurationSeconds ?? settings.focusDuration * 60;
        if (prevState.activeTaskId || prevState.activeHabitId) {
          logFocusSessionMutation({
            task_id: prevState.activeTaskId,
            habit_id: prevState.activeHabitId,
            durationSeconds: completedSeconds,
          });
        }
        useFocusHistoryStore.getState().addSession({
          taskId: prevState.activeTaskId,
          habitId: prevState.activeHabitId,
          duration: completedSeconds,
          completedAt: new Date().toISOString(),
        });
      }

      if (prevState.mode === "focus") {
        const completedSeconds =
          prevState.sessionDurationSeconds ?? settings.focusDuration * 60;
        trackTelemetry("focus_session", {
          status: "completed",
          duration_minutes: clampFocusDurationMinutes(
            Math.round(completedSeconds / 60),
          ),
        });
        play("sessionComplete");
      } else {
        play("breakEnd");
      }
      trigger("thud");

      const title =
        prevState.mode === "focus"
          ? "Focus session completed"
          : "Break completed";

      const description =
        nextState.isRunning && nextState.mode !== prevState.mode
          ? `Automatically started ${
              nextState.mode === "shortBreak" ? "short break" : "focus"
            }`
          : "The timer is ready for your next session.";

      if (!options?.skipToast && !document.hidden) {
        const isPipActive = useUiStore.getState().isPipActive;
        const isOnFocusPage = pathname === "/focus";

        if (!isOnFocusPage && !isPipActive) {
          notify(`${title} — ${description}`, {
            duration: 4000,
            icon: null,
          });
        }
      }

      if (!options?.skipNotification) {
        const isPipActive = useUiStore.getState().isPipActive;
        const isOnFocusPage = pathname === "/focus";

        if (document.hidden || (!isOnFocusPage && !isPipActive)) {
          showNotification(
            prevState.mode === "focus" ? "Focus Complete" : "Break Complete",
            {
              body:
                prevState.mode === "focus"
                  ? "Your focus session is complete. Take a break!"
                  : "Your break is over. Time to focus!",
              // Replace existing push notifications rather than stacking.
              tag: "timer_end",
              renotify: true,
              data: { url: "/focus" },
            } as NotificationOptions,
          );
        }
      }
    };

    window.addEventListener("timer-complete", handleComplete);
    return () => window.removeEventListener("timer-complete", handleComplete);
  }, [
    logFocusSessionMutation,
    settings.focusDuration,
    play,
    trigger,
    pathname,
    showNotification,
    syncToServer,
    claimTimerCompletion,
  ]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        reconcile();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    reconcile();

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [reconcile]);

  useEffect(() => {
    if (state.isRunning) {
      intervalRef.current = setInterval(() => {
        const currentSeconds = useTimerStore.getState().state.remainingSeconds;

        if (currentSeconds === 61) {
          const currentMode = useTimerStore.getState().state.mode;
          if (currentMode === "focus") {
            play("sessionWarning");
          } else {
            play("breakWarning");
          }
        }

        tick();
      }, 1000);
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [state.isRunning, tick, play]);

  const start = useCallback(
    async (taskId?: string, habitId?: string) => {
      play("focusStart");
      markFirstAction();
      storeStart(taskId, habitId);
      syncToServer();
    },
    [play, storeStart, syncToServer],
  );

  const pause = useCallback(() => {
    storePause();
    syncToServer();
  }, [storePause, syncToServer]);

  const stop = useCallback(() => {
    storeStop();
    syncToServer();
  }, [storeStop, syncToServer]);

  const cancel = useCallback(() => {
    const currentState = useTimerStore.getState().state;
    const currentSettings = useTimerStore.getState().settings;
    if (
      currentState.mode === "focus" &&
      (currentState.isRunning ||
        currentState.remainingSeconds < currentSettings.focusDuration * 60)
    ) {
      const totalSeconds = currentSettings.focusDuration * 60;
      const elapsedSeconds = Math.max(
        0,
        totalSeconds - currentState.remainingSeconds,
      );
      const durationMinutes = clampFocusDurationMinutes(elapsedSeconds / 60);
      trackTelemetry("focus_session", {
        status: "abandoned",
        duration_minutes: durationMinutes,
      });
    }
    storeCancel();
    syncToServer();
  }, [storeCancel, syncToServer]);

  const updateSettings = useCallback(
    (newSettings: Parameters<typeof storeUpdateSettings>[0]) => {
      storeUpdateSettings(newSettings);
      syncToServer();
    },
    [storeUpdateSettings, syncToServer],
  );

  // Hydrate before syncing on mount to avoid clobbering state updated on another device (#129).
  const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (hasSyncedRef.current) return;
    hasSyncedRef.current = true;
    if (isGuestMode || !useTimerStore.getState().state.isRunning) return;

    (async () => {
      await hydrate();
      const freshState = useTimerStore.getState().state;
      if (freshState.isRunning && freshState.sourceDeviceId === getDeviceId()) {
        syncToServer();
      }
    })();
  }, [isGuestMode, hydrate, syncToServer]);

  // Keep document.title synchronized across all routes.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const modeLabel =
      state.mode === "focus"
        ? "Focus"
        : state.mode === "shortBreak"
          ? "Short Break"
          : "Long Break";
    const totalSeconds =
      state.sessionDurationSeconds ?? getDurationForMode(state.mode, settings);
    const isPausedMidSession =
      !state.isRunning &&
      (state.sessionDurationSeconds != null ||
        state.remainingSeconds < totalSeconds);

    if (state.isRunning) {
      document.title = `${formatMmSs(state.remainingSeconds)} · ${modeLabel} — Kagelin`;
    } else if (isPausedMidSession) {
      document.title = `Paused (${formatMmSs(state.remainingSeconds)}) · Kagelin`;
    } else {
      document.title = "Kagelin";
    }
  }, [
    state.isRunning,
    state.mode,
    state.remainingSeconds,
    state.sessionDurationSeconds,
    settings,
  ]);

  useEffect(() => {
    return () => {
      if (typeof document !== "undefined") {
        document.title = "Kagelin";
      }
    };
  }, []);

  return {
    state,
    settings,
    isLoaded,
    start,
    pause,
    stop,
    cancel,
    // Dispatches timer-complete synchronously, which handles persistence.
    skip: storeSkip,
    updateSettings,
  };
}
