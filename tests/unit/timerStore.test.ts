import { describe, it, expect, beforeEach, vi } from "vitest";
import { useTimerStore } from "@/lib/store/timerStore";
import { primeHabitFocus } from "@/lib/hooks/useStartTaskFocus";
import { DEFAULT_TIMER_SETTINGS } from "@/lib/types/timer";
import type { TimerSettings } from "@/lib/types/timer";
import { setServerOffset } from "@/lib/store/serverClock";

/**
 * Timer Store Test Perspectives
 *
 * | Perspective | Target | Verification |
 * |-------------|--------|--------------|
 * | Initialization | useTimerStore | Correct default values and loaded state |
 * | Controls | start/pause/stop | State transitions and endsAt timestamps |
 * | Ticking | tick | decrement remainingSeconds and handle completion |
 * | Settings | updateSettings | duration sync when idle |
 */

describe("useTimerStore", () => {
  beforeEach(() => {
    // Reset state before each test
    const { settings } = useTimerStore.getState();
    useTimerStore.setState({
      state: {
        mode: "focus",
        isRunning: false,
        remainingSeconds: settings.focusDuration * 60,
        completedSessions: 0,
        activeTaskId: null,
        endsAt: null,
        sourceDeviceId: null,
      },
      settings: DEFAULT_TIMER_SETTINGS,
      isLoaded: true,
    });
    // A live session has always probed the server clock; mark it ready so
    // deadline completion isn't deferred by the unprobed-clock guard.
    setServerOffset(0);
    vi.useFakeTimers();
  });

  it("should have correct initial values", () => {
    // Given: The store is initialized
    const { state, settings } = useTimerStore.getState();

    // Then: It should have default focus settings and idle state
    expect(state.mode).toBe("focus");
    expect(state.isRunning).toBe(false);
    expect(state.remainingSeconds).toBe(settings.focusDuration * 60);
  });

  it("should start the timer with a task ID", () => {
    // Given: A task ID
    const taskId = "task-123";

    // When: Starting the timer
    useTimerStore.getState().start(taskId);

    // Then: State should be running and activeTaskId set
    const { state } = useTimerStore.getState();
    expect(state.isRunning).toBe(true);
    expect(state.activeTaskId).toBe(taskId);
    expect(state.endsAt).not.toBeNull();
  });

  it("should pause the timer", () => {
    // Given: A running timer
    useTimerStore.getState().start();
    expect(useTimerStore.getState().state.isRunning).toBe(true);

    // When: Pausing the timer
    useTimerStore.getState().pause();

    // Then: State should not be running
    const { state } = useTimerStore.getState();
    expect(state.isRunning).toBe(false);
    expect(state.endsAt).toBeNull();
  });

  it("should decrement remainingSeconds on tick", () => {
    // Given: A running timer with 1500 seconds
    useTimerStore.getState().start();
    const initialSeconds = useTimerStore.getState().state.remainingSeconds;

    // When: A second of wall-clock passes and we tick (deadline recompute)
    vi.advanceTimersByTime(1000);
    useTimerStore.getState().tick();

    // Then: remainingSeconds should be 1499
    expect(useTimerStore.getState().state.remainingSeconds).toBe(
      initialSeconds - 1,
    );
  });

  it("should handle timer completion on tick", () => {
    // Given: A running timer whose deadline has already passed
    useTimerStore.setState((s) => ({
      state: {
        ...s.state,
        isRunning: true,
        remainingSeconds: 0,
        endsAt: Date.now() - 1000,
      },
    }));

    // When: Ticking once
    useTimerStore.getState().tick();

    // Then: It should transition to shortBreak (default)
    const { state } = useTimerStore.getState();
    expect(state.mode).toBe("shortBreak");
    expect(state.completedSessions).toBe(1);
  });

  it("should transition to longBreak once completedSessions reaches sessionsBeforeLongBreak", () => {
    // Given: one session away from the (lowered) long-break threshold
    useTimerStore.setState((s) => ({
      settings: { ...s.settings, sessionsBeforeLongBreak: 2 },
      state: {
        ...s.state,
        mode: "focus",
        isRunning: true,
        completedSessions: 1,
        endsAt: Date.now() - 1000,
      },
    }));

    // When: the focus session completes
    useTimerStore.getState().completeTimer({ skipLog: true });

    // Then: it crosses the threshold into longBreak rather than shortBreak
    const { state } = useTimerStore.getState();
    expect(state.mode).toBe("longBreak");
    expect(state.completedSessions).toBe(2);
  });

  it("should reset completedSessions to 0 only when completing FROM longBreak", () => {
    // Given: a completed longBreak, about to hand back to focus
    useTimerStore.setState((s) => ({
      settings: { ...s.settings, sessionsBeforeLongBreak: 2 },
      state: {
        ...s.state,
        mode: "longBreak",
        isRunning: true,
        completedSessions: 2,
        endsAt: Date.now() - 1000,
      },
    }));

    // When: the long break completes
    useTimerStore.getState().completeTimer({ skipLog: true });

    // Then: back to focus with the session counter reset
    const { state } = useTimerStore.getState();
    expect(state.mode).toBe("focus");
    expect(state.completedSessions).toBe(0);
  });

  it("should preserve completedSessions when completing FROM shortBreak (no reset)", () => {
    // Given: a completed shortBreak (not a longBreak) mid-cycle
    useTimerStore.setState((s) => ({
      settings: { ...s.settings, sessionsBeforeLongBreak: 4 },
      state: {
        ...s.state,
        mode: "shortBreak",
        isRunning: true,
        completedSessions: 1,
        endsAt: Date.now() - 1000,
      },
    }));

    // When: the short break completes
    useTimerStore.getState().completeTimer({ skipLog: true });

    // Then: back to focus, session counter unchanged (only longBreak resets it)
    const { state } = useTimerStore.getState();
    expect(state.mode).toBe("focus");
    expect(state.completedSessions).toBe(1);
  });

  it("should stop and reset the timer", () => {
    // Given: A running timer with some progress
    useTimerStore.getState().start();
    useTimerStore.getState().tick();
    expect(useTimerStore.getState().state.isRunning).toBe(true);

    // When: Stopping the timer
    useTimerStore.getState().stop();

    // Then: It should return to initial state
    const { state, settings } = useTimerStore.getState();
    expect(state.isRunning).toBe(false);
    expect(state.remainingSeconds).toBe(settings.focusDuration * 60);
    expect(state.completedSessions).toBe(0);
  });

  it("should update settings and sync idle timer", () => {
    // Given: An idle timer
    expect(useTimerStore.getState().state.isRunning).toBe(false);

    // When: Updating focusDuration to 30 minutes
    useTimerStore.getState().updateSettings({ focusDuration: 30 });

    // Then: settings should be updated AND remainingSeconds should sync to 1800
    const { state, settings } = useTimerStore.getState();
    expect(settings.focusDuration).toBe(30);
    expect(state.remainingSeconds).toBe(1800);
  });

  describe("cancel", () => {
    it("should preserve completedSessions while resetting all other timer state", () => {
      // Given: A running timer with 3 completed sessions and some progress
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          isRunning: true,
          remainingSeconds: 500,
          completedSessions: 3,
          activeTaskId: "task-1",
          endsAt: Date.now(),
        },
      }));

      // When: Cancelling the timer
      useTimerStore.getState().cancel();

      // Then: completedSessions preserved, everything else reset
      const { state, settings } = useTimerStore.getState();
      expect(state.mode).toBe("focus");
      expect(state.isRunning).toBe(false);
      expect(state.remainingSeconds).toBe(settings.focusDuration * 60);
      expect(state.activeTaskId).toBeNull();
      expect(state.endsAt).toBeNull();
      expect(state.completedSessions).toBe(3);
    });

    it("should preserve completedSessions at 3 after cancel", () => {
      // Given: A running timer with 3 completed sessions
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          isRunning: true,
          remainingSeconds: 800,
          completedSessions: 3,
          activeTaskId: "task-2",
          endsAt: Date.now(),
        },
      }));

      // When: Cancelling the timer
      useTimerStore.getState().cancel();

      // Then: completedSessions remains 3
      expect(useTimerStore.getState().state.completedSessions).toBe(3);
    });

    it("should allow stop() after cancel to reset completedSessions to 0 (stop semantics unchanged)", () => {
      // Given: A timer after cancel with completedSessions preserved at 3
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          isRunning: false,
          remainingSeconds: 1500,
          completedSessions: 3,
          activeTaskId: null,
          endsAt: null,
        },
      }));

      // When: Calling stop() after cancel
      useTimerStore.getState().stop();

      // Then: completedSessions resets to 0 (stop semantics unchanged)
      expect(useTimerStore.getState().state.completedSessions).toBe(0);
    });

    it("should NOT dispatch timer-complete event (no session logging triggered by cancel)", () => {
      // Given: A running timer
      const dispatchSpy = vi.spyOn(window, "dispatchEvent");
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          isRunning: true,
          remainingSeconds: 500,
          completedSessions: 2,
          activeTaskId: "task-1",
        },
      }));

      // When: Cancelling the timer
      useTimerStore.getState().cancel();

      // Then: No timer-complete custom event should be dispatched
      const timerCompleteCalls = dispatchSpy.mock.calls.filter(
        ([event]) =>
          event instanceof CustomEvent && event.type === "timer-complete",
      );
      expect(timerCompleteCalls).toHaveLength(0);
      dispatchSpy.mockRestore();
    });

    it("should produce state matching getInitialState except completedSessions is preserved", () => {
      // Given: A running timer with 4 completed sessions
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          isRunning: true,
          remainingSeconds: 700,
          completedSessions: 4,
          activeTaskId: "task-cancel",
          endsAt: Date.now(),
        },
      }));

      // When: Cancelling the timer
      useTimerStore.getState().cancel();

      // Then: State matches initial state structure
      const { state, settings } = useTimerStore.getState();
      expect(state.mode).toBe("focus");
      expect(state.isRunning).toBe(false);
      expect(state.remainingSeconds).toBe(settings.focusDuration * 60);
      expect(state.activeTaskId).toBeNull();
      expect(state.endsAt).toBeNull();
      // EXCEPT completedSessions is preserved
      expect(state.completedSessions).toBe(4);
    });

    // ── Gap test-4: rollback after silent completion ──

    it("should roll back completedSessions when cancel is called after silent focus completion (shortBreak case)", () => {
      // Given: 2 completed sessions, starting the 3rd
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          isRunning: true,
          completedSessions: 2,
          activeTaskId: "task-3",
          endsAt: Date.now(),
        },
      }));

      // When: completeTimer fires silently (e.g. via reconcile/tick with autoStartBreak=false)
      useTimerStore.getState().completeTimer({ skipLog: true });
      // Mode is now "shortBreak", completedSessions is 3
      expect(useTimerStore.getState().state.mode).toBe("shortBreak");
      expect(useTimerStore.getState().state.completedSessions).toBe(3);

      // When: User cancels
      useTimerStore.getState().cancel();

      // Then: completedSessions should roll back to 2
      expect(useTimerStore.getState().state.completedSessions).toBe(2);
    });

    it("should roll back completedSessions when cancel is called after silent focus completion (longBreak case)", () => {
      // Given: 3 completed sessions, sessionsBeforeLongBreak=4, starting the 4th
      const longBreakSettings: TimerSettings = {
        ...DEFAULT_TIMER_SETTINGS,
        sessionsBeforeLongBreak: 4,
      };
      useTimerStore.setState({
        settings: longBreakSettings,
        state: {
          mode: "focus",
          isRunning: true,
          remainingSeconds: longBreakSettings.focusDuration * 60,
          completedSessions: 3,
          activeTaskId: "task-4",
          endsAt: Date.now(),
          sourceDeviceId: null,
        },
      });

      // When: completeTimer fires silently
      useTimerStore.getState().completeTimer({ skipLog: true });
      // Mode is now "longBreak", completedSessions is 4
      expect(useTimerStore.getState().state.mode).toBe("longBreak");
      expect(useTimerStore.getState().state.completedSessions).toBe(4);

      // When: User cancels
      useTimerStore.getState().cancel();

      // Then: completedSessions should roll back to 3
      expect(useTimerStore.getState().state.completedSessions).toBe(3);
    });

    it("should preserve completedSessions when cancel is called from focus mode (no rollback needed)", () => {
      // Given: mode is "focus" with 2 completed sessions
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          mode: "focus",
          isRunning: true,
          remainingSeconds: 800,
          completedSessions: 2,
          activeTaskId: "task-5",
          endsAt: Date.now(),
        },
      }));

      // When: Cancelling directly from focus mode
      useTimerStore.getState().cancel();

      // Then: completedSessions preserved at 2
      expect(useTimerStore.getState().state.completedSessions).toBe(2);
    });

    it("should floor completedSessions at 0 when cancel is called from break mode with 0 completed", () => {
      // Given: degenerate state — mode is "shortBreak", completedSessions is 0
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          mode: "shortBreak",
          isRunning: false,
          remainingSeconds: 300,
          completedSessions: 0,
          activeTaskId: null,
          endsAt: null,
        },
      }));

      // When: Cancelling
      useTimerStore.getState().cancel();

      // Then: completedSessions stays at 0 (Math.max guard)
      expect(useTimerStore.getState().state.completedSessions).toBe(0);
    });
  });

  describe("Daily cycle rollover", () => {
    it("should reset completedSessions and mode to focus when idle and lastSessionDate is from a prior day", () => {
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          mode: "shortBreak",
          isRunning: false,
          remainingSeconds: 300,
          completedSessions: 2,
          lastSessionDate: "2026-01-01",
        },
      }));

      useTimerStore.getState().reconcile();

      const { state } = useTimerStore.getState();
      expect(state.completedSessions).toBe(0);
      expect(state.mode).toBe("focus");
      expect(state.remainingSeconds).toBe(25 * 60);
      expect(state.lastSessionDate).toBeNull();
    });

    it("should preserve completedSessions on reconcile when lastSessionDate is today", () => {
      const today = new Date().toISOString().split("T")[0];
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          mode: "focus",
          isRunning: false,
          remainingSeconds: 1500,
          completedSessions: 2,
          lastSessionDate: today,
        },
      }));

      useTimerStore.getState().reconcile();

      const { state } = useTimerStore.getState();
      expect(state.completedSessions).toBe(2);
      expect(state.lastSessionDate).toBe(today);
    });

    it("should not reset completedSessions if the timer is actively running", () => {
      useTimerStore.setState((s) => ({
        state: {
          ...s.state,
          mode: "focus",
          isRunning: true,
          remainingSeconds: 1200,
          endsAt: Date.now() + 1200 * 1000,
          completedSessions: 2,
          lastSessionDate: "2026-01-01",
        },
      }));

      useTimerStore.getState().reconcile();

      const { state } = useTimerStore.getState();
      expect(state.completedSessions).toBe(2);
      expect(state.isRunning).toBe(true);
    });
  });

  describe("mid-session settings & sessionDurationSeconds", () => {
    beforeEach(() => {
      useTimerStore.setState({
        state: {
          mode: "focus",
          isRunning: false,
          remainingSeconds: 25 * 60,
          completedSessions: 0,
          activeTaskId: null,
          sessionDurationSeconds: null,
          endsAt: null,
          sourceDeviceId: null,
        },
        settings: DEFAULT_TIMER_SETTINGS,
      });
    });

    it("stamps sessionDurationSeconds on start() and clears it on stop() and cancel()", () => {
      useTimerStore.getState().start();
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBe(1500);

      useTimerStore.getState().stop();
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBeNull();

      useTimerStore.getState().start();
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBe(1500);

      useTimerStore.getState().cancel();
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBeNull();
    });

    it("preserves remainingSeconds and sessionDurationSeconds when updateSettings is called while paused mid-session", () => {
      useTimerStore.getState().start();
      vi.advanceTimersByTime(5 * 60 * 1000);
      useTimerStore.getState().tick();
      useTimerStore.getState().pause();

      const pausedRemaining = useTimerStore.getState().state.remainingSeconds;
      expect(pausedRemaining).toBe(20 * 60);

      useTimerStore.getState().updateSettings({ focusDuration: 15 });

      const { state, settings } = useTimerStore.getState();
      expect(settings.focusDuration).toBe(15);
      expect(state.remainingSeconds).toBe(20 * 60);
      expect(state.sessionDurationSeconds).toBe(25 * 60);
    });

    it("preserves remainingSeconds, endsAt, and sessionDurationSeconds when updateSettings is called while running", () => {
      useTimerStore.getState().start();
      vi.advanceTimersByTime(60 * 1000);
      useTimerStore.getState().tick();

      const prevEndsAt = useTimerStore.getState().state.endsAt;
      useTimerStore.getState().updateSettings({ focusDuration: 10 });

      const { state } = useTimerStore.getState();
      expect(state.remainingSeconds).toBe(24 * 60);
      expect(state.endsAt).toBe(prevEndsAt);
      expect(state.sessionDurationSeconds).toBe(25 * 60);

      const total = state.sessionDurationSeconds ?? 10 * 60;
      const progress = Math.min(
        100,
        Math.max(0, ((total - state.remainingSeconds) / total) * 100),
      );
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThanOrEqual(100);
    });
  });

  describe("Habit session duration binding", () => {
    it("applies habit duration when idle and restores global focusDuration when switching to a task", () => {
      useTimerStore.getState().stop();
      useTimerStore.getState().setActiveHabitId("habit-1", 45);
      expect(useTimerStore.getState().state.activeHabitId).toBe("habit-1");
      expect(useTimerStore.getState().state.remainingSeconds).toBe(45 * 60);
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBe(
        45 * 60,
      );

      useTimerStore.getState().setActiveTaskId("task-1");
      expect(useTimerStore.getState().state.activeTaskId).toBe("task-1");
      expect(useTimerStore.getState().state.activeHabitId).toBeNull();
      expect(useTimerStore.getState().state.remainingSeconds).toBe(25 * 60);
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBeNull();
    });

    it("preserves remainingSeconds when switching to a habit mid-session while paused", () => {
      useTimerStore.getState().stop();
      useTimerStore.getState().start("task-1");
      vi.advanceTimersByTime(5 * 60 * 1000);
      useTimerStore.getState().tick();
      useTimerStore.getState().pause();

      useTimerStore.getState().setActiveHabitId("habit-1", 45);
      expect(useTimerStore.getState().state.activeHabitId).toBe("habit-1");
      expect(useTimerStore.getState().state.remainingSeconds).toBe(20 * 60);
    });

    it("primeHabitFocus cancels a paused other session so the habit starts with its own duration", () => {
      useTimerStore.getState().stop();
      useTimerStore.getState().start("task-1");
      vi.advanceTimersByTime(5 * 60 * 1000);
      useTimerStore.getState().tick();
      useTimerStore.getState().pause();

      primeHabitFocus({ id: "habit-1", default_duration_minutes: 45 });
      expect(useTimerStore.getState().state.activeHabitId).toBe("habit-1");
      expect(useTimerStore.getState().state.activeTaskId).toBeNull();
      expect(useTimerStore.getState().state.remainingSeconds).toBe(45 * 60);
      expect(useTimerStore.getState().state.sessionDurationSeconds).toBe(
        45 * 60,
      );
      expect(useTimerStore.getState().pendingFocusStart).toBe(true);
    });
  });
});
