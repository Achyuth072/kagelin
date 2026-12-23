import { getDataAdapter } from "@/lib/data";
import { mockStore } from "@/lib/mock/mock-store";
import {
  normalizeExclusiveFocusTarget,
  type TimerSettings,
} from "@/lib/types/timer";

interface LogFocusSessionInput {
  task_id?: string | null;
  habit_id?: string | null;
  durationSeconds: number;
}

export interface UpsertTimerStateInput {
  user_id: string;
  mode: string;
  remaining_seconds: number;
  is_running: boolean;
  active_task_id: string | null;
  active_habit_id?: string | null;
  ends_at: string | null;
  source_device_id: string;
  completed_sessions: number;
  settings: TimerSettings;
  updated_at?: string;
}

interface ClaimTimerCompletionInput extends UpsertTimerStateInput {
  // The deadline (ISO) of the session being completed. The write only succeeds
  // if the DB row still shows that running session — so among several devices
  // finishing the same session at once, exactly one wins.
  claim_ends_at: string;
}

export const focusMutations = {
  logSession: async (input: LogFocusSessionInput): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const { task_id, habit_id, durationSeconds } = input;
    const { taskId: resolvedTaskId, habitId: resolvedHabitId } =
      normalizeExclusiveFocusTarget(task_id, habit_id);

    if (isGuest) {
      mockStore.addFocusLog({
        task_id: resolvedTaskId,
        habit_id: resolvedHabitId,
        user_id: "guest",
        start_time: new Date(Date.now() - durationSeconds * 1000).toISOString(),
        end_time: new Date().toISOString(),
        duration_seconds: durationSeconds,
      });
      return;
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    await adapter.focus.createFocusLog({
      task_id: resolvedTaskId,
      habit_id: resolvedHabitId,
      user_id: userId,
      start_time: new Date(Date.now() - durationSeconds * 1000).toISOString(),
      end_time: new Date().toISOString(),
      duration_seconds: durationSeconds,
    });
  },

  upsertTimerState: async (input: UpsertTimerStateInput): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const {
      user_id,
      mode,
      remaining_seconds,
      is_running,
      active_task_id,
      active_habit_id,
      ends_at,
      source_device_id,
      completed_sessions,
      settings,
    } = input;

    if (isGuest) {
      return; // No-op for guest users
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    const target = normalizeExclusiveFocusTarget(
      active_task_id,
      active_habit_id,
    );

    await adapter.focus.upsertTimerState({
      user_id,
      mode,
      remaining_seconds,
      is_running,
      active_task_id: target.taskId,
      active_habit_id: target.habitId,
      ends_at,
      source_device_id,
      completed_sessions,
      settings,
      updated_at: new Date().toISOString(),
    });
  },

  /**
   * claimTimerCompletion — atomically complete a session.
   *
   * Writes the next state only if the DB row still shows the running session
   * being completed (matched by its deadline). Returns whether this device won
   * the claim. The loser (a second device finishing the same session) gets
   * `false` and must not fire completion side-effects — it mirrors the winner's
   * state via realtime instead. Guests always win (single device, no DB).
   */
  claimTimerCompletion: async (
    input: ClaimTimerCompletionInput,
  ): Promise<boolean> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    if (isGuest) return true;

    const {
      user_id,
      mode,
      remaining_seconds,
      is_running,
      active_task_id,
      active_habit_id,
      ends_at,
      source_device_id,
      completed_sessions,
      settings,
      claim_ends_at,
    } = input;

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    const target = normalizeExclusiveFocusTarget(
      active_task_id,
      active_habit_id,
    );

    return adapter.focus.claimTimerCompletion(user_id, claim_ends_at, {
      mode,
      remaining_seconds,
      is_running,
      active_task_id: target.taskId,
      active_habit_id: target.habitId,
      ends_at,
      source_device_id,
      completed_sessions,
      settings,
      updated_at: new Date().toISOString(),
    });
  },
};
