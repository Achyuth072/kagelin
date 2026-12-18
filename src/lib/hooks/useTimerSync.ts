"use client";

import { useEffect, useRef, useCallback } from "react";
import { format } from "date-fns";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { useTimerStore } from "@/lib/store/timerStore";
import { useUiStore } from "@/lib/store/uiStore";
import { focusMutations } from "@/lib/mutations/focus";
import type { UpsertTimerStateInput } from "@/lib/mutations/focus";
import { getDeviceId } from "@/lib/store/deviceId";
import { computeOffset, setServerOffset } from "@/lib/store/serverClock";
import {
  normalizeExclusiveFocusTarget,
  type TimerMode,
  type TimerState,
  type TimerSettings,
} from "@/lib/types/timer";
import { notify } from "@/lib/notify";

const VALID_MODES: TimerMode[] = ["focus", "shortBreak", "longBreak"];

const PROBE_MAX_ATTEMPTS = 3;
const PROBE_RETRY_DELAY_MS = 200;
const PROBE_ATTEMPT_TIMEOUT_MS = 3000;

function timerStateToRow(
  userId: string,
  state: TimerState,
  settings: TimerSettings,
): UpsertTimerStateInput {
  const target = normalizeExclusiveFocusTarget(
    state.activeTaskId,
    state.activeHabitId,
  );
  return {
    user_id: userId,
    mode: state.mode,
    remaining_seconds: state.remainingSeconds,
    is_running: state.isRunning,
    active_task_id: target.taskId,
    active_habit_id: target.habitId,
    ends_at: state.endsAt ? new Date(state.endsAt).toISOString() : null,
    source_device_id: getDeviceId(),
    completed_sessions: state.completedSessions,
    settings,
  };
}

function parseMode(raw: unknown, fallback: TimerMode): TimerMode {
  if (typeof raw === "string" && VALID_MODES.includes(raw as TimerMode)) {
    return raw as TimerMode;
  }
  return fallback;
}

// Applied verbatim without local reconciliation to prevent spurious completions or auto-starts.
function remoteRowToState(
  remote: Record<string, unknown>,
  current: TimerState,
): TimerState {
  const isRunning =
    typeof remote.is_running === "boolean"
      ? remote.is_running
      : current.isRunning;
  const rawCompleted =
    typeof remote.completed_sessions === "number"
      ? remote.completed_sessions
      : current.completedSessions;

  const today = format(new Date(), "yyyy-MM-dd");
  const remoteDate =
    typeof remote.updated_at === "string"
      ? format(new Date(remote.updated_at), "yyyy-MM-dd")
      : null;
  const isStaleDay = !isRunning && remoteDate !== null && remoteDate < today;

  const { taskId: activeTaskId, habitId: activeHabitId } =
    normalizeExclusiveFocusTarget(
      typeof remote.active_task_id === "string" ? remote.active_task_id : null,
      typeof remote.active_habit_id === "string"
        ? remote.active_habit_id
        : null,
    );

  return {
    ...current,
    mode: isStaleDay ? "focus" : parseMode(remote.mode, current.mode),
    remainingSeconds: isStaleDay
      ? current.remainingSeconds
      : typeof remote.remaining_seconds === "number"
        ? remote.remaining_seconds
        : current.remainingSeconds,
    isRunning,
    activeTaskId,
    activeHabitId,
    completedSessions: isStaleDay ? 0 : rawCompleted,
    endsAt:
      typeof remote.ends_at === "string" ? Date.parse(remote.ends_at) : null,
    sourceDeviceId:
      typeof remote.source_device_id === "string"
        ? remote.source_device_id
        : null,
    lastSessionDate: remoteDate,
  };
}

function remoteRowToSettings(
  remote: Record<string, unknown>,
  current: TimerSettings,
): TimerSettings {
  if (remote.settings && typeof remote.settings === "object") {
    return { ...current, ...(remote.settings as Partial<TimerSettings>) };
  }
  return current;
}

export function useTimerSync() {
  const { user, isGuestMode, loading } = useAuth();

  const lastKnownUpdatedAt = useRef<string | null>(null);
  const resyncPromiseRef = useRef<Promise<void> | null>(null);

  const upsertTimerState = useCallback(async () => {
    if (!user) return;
    const { state, settings } = useTimerStore.getState();

    await focusMutations.upsertTimerState({
      ...timerStateToRow(user.id, state, settings),
      updated_at: new Date().toISOString(),
    });
  }, [user]);

  const claimTimerCompletion = useCallback(
    async (prevEndsAt: number): Promise<boolean> => {
      if (!user) return true;
      const { state, settings } = useTimerStore.getState();
      return focusMutations.claimTimerCompletion({
        ...timerStateToRow(user.id, state, settings),
        claim_ends_at: new Date(prevEndsAt).toISOString(),
      });
    },
    [user],
  );

  // Fall back to local clock if offline, RPC times out, or RPC fails so reconcile() does not stall at 00:00.
  const probeServerOffset = useCallback(async () => {
    for (let attempt = 1; attempt <= PROBE_MAX_ATTEMPTS; attempt++) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        break;
      }
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        const t0 = Date.now();
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error("server_now_ms timeout")),
            PROBE_ATTEMPT_TIMEOUT_MS,
          );
        });
        const serverMs = await Promise.race([
          getDataAdapter().focus.getServerNowMs(),
          timeoutPromise,
        ]);
        const t1 = Date.now();
        if (serverMs !== null && Number.isFinite(serverMs)) {
          setServerOffset(computeOffset(serverMs, t0, t1));
          return;
        }
      } catch {
        // Network/transport error or timeout
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
      }
      if (attempt < PROBE_MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, PROBE_RETRY_DELAY_MS * attempt));
      }
    }
    setServerOffset(0);
  }, []);

  // Fetch initial state on connect since postgres_changes only delivers future events.
  const hydrate = useCallback(async () => {
    if (!user) return;
    const data = await getDataAdapter().focus.getTimerState(user.id);
    if (!data) return;

    if (typeof data.updated_at === "string") {
      lastKnownUpdatedAt.current = data.updated_at;
    }
    const { state: current, settings: currentSettings } =
      useTimerStore.getState();
    useTimerStore.setState({
      state: remoteRowToState(data, current),
      settings: remoteRowToSettings(data, currentSettings),
    });
    useTimerStore.getState().reconcile();
  }, [user]);

  // Refresh clock and state when foregrounded or connecting to recover dropped realtime connections.
  const resync = useCallback(async () => {
    if (resyncPromiseRef.current) return resyncPromiseRef.current;
    const promise = Promise.allSettled([probeServerOffset(), hydrate()])
      .then(() => {
        useTimerStore.getState().reconcile();
      })
      .finally(() => {
        resyncPromiseRef.current = null;
      });
    resyncPromiseRef.current = promise;
    return promise;
  }, [probeServerOffset, hydrate]);

  useEffect(() => {
    // Wait until auth resolves before trusting local clock over a persisted session on reload.
    if (loading) return;

    // Guest and signed-out users have no server clock to probe; mark local clock ready immediately.
    if (isGuestMode || !user) {
      setServerOffset(0);
      useTimerStore.getState().reconcile();
      return;
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible") void resync();
    };
    const handleOnline = () => {
      void resync();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);

    // Probe clock and hydrate immediately instead of waiting solely for Realtime SUBSCRIBED,
    // which never arrives when offline or when WebSocket connection fails/delays.
    void resync();

    const unsubscribe = getDataAdapter().focus.subscribeTimerUpdates(
      user.id,
      (remote) => {
        if (remote.source_device_id === getDeviceId()) return;

        if (
          lastKnownUpdatedAt.current &&
          typeof remote.updated_at === "string" &&
          remote.updated_at <= lastKnownUpdatedAt.current
        )
          return;

        lastKnownUpdatedAt.current =
          typeof remote.updated_at === "string"
            ? remote.updated_at
            : new Date().toISOString();

        const { state: current, settings: currentSettings } =
          useTimerStore.getState();
        const wasRunning = current.isRunning;

        useTimerStore.setState({
          state: remoteRowToState(remote, current),
          settings: remoteRowToSettings(remote, currentSettings),
        });

        if (wasRunning && remote.is_running === false) {
          const message =
            (remote.remaining_seconds as number) === 0
              ? "Timer stopped from another device"
              : "Timer paused from another device";
          notify(message, { duration: 3000 });
        }

        useUiStore.getState().setIsSynced(true);
      },
      () => {
        useUiStore.getState().setIsSynced(true);
        void resync();
      },
    );

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
      unsubscribe();
      useUiStore.getState().setIsSynced(false);
    };
  }, [loading, isGuestMode, user, resync]);

  return { upsertTimerState, claimTimerCompletion, hydrate };
}
