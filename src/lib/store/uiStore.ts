"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { GroupOption, SortOption, TaskViewMode } from "@/lib/types/sorting";
import { StatsPeriod } from "@/lib/types/stats";

const RETIRED_VIEW_MODES = new Set(["split", "grid"]);

export interface GoalsState {
  dailyFocusHours: number | null;
  weeklyFocusHours: number | null;
  dailyTasksCompleted: number | null;
  weeklyTasksCompleted: number | null;
}

export type ShortcutTipAction =
  "newTask" | "newHabit" | "newEvent" | "newProject" | "logbook";

export type MobileSwipeLeftAction =
  "delete" | "defer_tomorrow" | "defer_evening" | "focus";

export type StepId = "task" | "habit" | "focus" | "import";

export interface StartHereState {
  eligible?: boolean;
  dismissed: boolean;
  done: StepId[];
  tutorialProjectId?: string;
}

export function getStartHereState(
  userId: string,
  startHereStates: Record<string, StartHereState>,
): StartHereState | null {
  if (!userId) return null;
  if (startHereStates[userId] !== undefined) {
    return startHereStates[userId];
  }
  try {
    if (typeof window !== "undefined") {
      const raw = localStorage.getItem(`startHere:${userId}`);
      if (raw) return JSON.parse(raw) as StartHereState;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

interface UiState {
  isProjectsOpen: boolean;
  toggleProjectsOpen: () => void;

  sortBy: SortOption;
  groupBy: GroupOption;
  viewMode: TaskViewMode;
  setSortBy: (sort: SortOption) => void;
  setGroupBy: (group: GroupOption) => void;
  setViewMode: (mode: TaskViewMode) => void;
  // Set by drag handlers so the day_order-freeze effect skips drag-driven sortBy switches.
  customSortEnteredViaDrag: boolean;
  setCustomSortEnteredViaDrag: (value: boolean) => void;

  habitViewMode: "grid" | "compact";
  setHabitViewMode: (mode: "grid" | "compact") => void;

  showDailyBrief: boolean;
  setShowDailyBrief: (show: boolean) => void;

  // Soft active-task ceiling on Today (0 disables the indicator).
  todayLimit: number;
  setTodayLimit: (limit: number) => void;

  // Target daily working capacity in hours for meeting-aware Today readout (0 disables).
  dailyCapacityHours: number;
  setDailyCapacityHours: (hours: number) => void;

  statsPeriod: StatsPeriod;
  setStatsPeriod: (period: StatsPeriod) => void;
  timeFormat: "12h" | "24h" | "system";
  setTimeFormat: (format: "12h" | "24h" | "system") => void;
  density: "comfortable" | "compact";
  setDensity: (density: "comfortable" | "compact") => void;
  mobileSwipeLeftAction: MobileSwipeLeftAction;
  setMobileSwipeLeftAction: (action: MobileSwipeLeftAction) => void;
  calendarTaskRailOpen: boolean;
  setCalendarTaskRailOpen: (open: boolean) => void;
  toggleCalendarTaskRail: () => void;
  quietChrome: boolean;
  setQuietChrome: (enabled: boolean) => void;
  toggleQuietChrome: () => void;
  hapticsEnabled: boolean;
  setHapticsEnabled: (enabled: boolean) => void;
  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => void;
  backupReminderEnabled: boolean;
  setBackupReminderEnabled: (enabled: boolean) => void;
  backupReminderFrequencyDays: number;
  setBackupReminderFrequencyDays: (days: number) => void;
  autoLockEnabled: boolean;
  setAutoLockEnabled: (enabled: boolean) => void;
  autoLockMinutes: number;
  setAutoLockMinutes: (minutes: number) => void;

  shortcutTipsEnabled: boolean;
  setShortcutTipsEnabled: (enabled: boolean) => void;
  shownShortcutTips: Partial<Record<ShortcutTipAction, boolean>>;
  shortcutMouseCounts: Partial<Record<ShortcutTipAction, number>>;
  incrementShortcutMouseCount: (
    action: ShortcutTipAction,
    threshold: number,
  ) => boolean;
  setShortcutMouseCount: (action: ShortcutTipAction, count: number) => void;
  markShortcutTipShown: (action: ShortcutTipAction) => void;

  // Aggregate targets, not per-item (see CONTEXT.md "Goals").
  goals: GoalsState;
  setGoals: (goals: Partial<GoalsState>) => void;

  isShortcutsHelpOpen: boolean;
  setShortcutsHelpOpen: (open: boolean | ((prev: boolean) => boolean)) => void;

  isPipActive: boolean;
  setIsPipActive: (active: boolean) => void;

  isFullscreen: boolean;
  setIsFullscreen: (fullscreen: boolean) => void;

  isSynced: boolean;
  setIsSynced: (synced: boolean) => void;

  isArchivedProjectsOpen: boolean;
  setArchivedProjectsOpen: (open: boolean) => void;

  isConflictReviewOpen: boolean;
  setConflictReviewOpen: (open: boolean) => void;

  dayCutOpen: boolean;
  setDayCutOpen: (open: boolean) => void;
  dayClosedDate: string | null;
  dayClosedAnchorIds: string[];
  markDayClosed: (dateKey: string, anchorIds: string[]) => void;
  clearDayClosed: () => void;

  activeDailyNoteDate: string | null;
  setActiveDailyNoteDate: (date: string | null) => void;

  threeStrikePrompt: {
    taskId: string;
    postponeCount: number;
    originalDoDate: string | null;
  } | null;
  openThreeStrikePrompt: (prompt: {
    taskId: string;
    postponeCount: number;
    originalDoDate: string | null;
  }) => void;
  closeThreeStrikePrompt: () => void;

  selectedTaskId: string | null;
  setSelectedTaskId: (id: string | null) => void;
  editingTaskId: string | null;
  setEditingTaskId: (id: string | null) => void;

  isDesktop: boolean;
  setIsDesktop: (isDesktop: boolean) => void;
  isChangelogOpen: boolean;
  setChangelogOpen: (open: boolean) => void;
  lastSeenVersion: string;
  setLastSeenVersion: (version: string) => void;
  lastDismissedVersion: string;
  setLastDismissedVersion: (version: string) => void;
  // True when server has a version newer than lastDismissedVersion.
  hasChangelogUpdate: boolean;
  setHasChangelogUpdate: (has: boolean) => void;

  lastUndoAction: (() => void | Promise<void>) | null;
  setLastUndoAction: (action: (() => void | Promise<void>) | null) => void;
  triggerLastUndoAction: () => void | Promise<void>;

  // Yanked task ID resolved against cache at paste time to avoid stale data.
  yankedTaskId: string | null;
  setYankedTaskId: (id: string | null) => void;

  startHereStates: Record<string, StartHereState>;
  setStartHereState: (userId: string, state: StartHereState) => void;

  openDialogIds?: Record<string, boolean>;
  activeDialogCount: number;
  registerOpenDialog: (id: string, isOpen: boolean) => void;

  _hasHydrated: boolean;
  setHasHydrated: (state: boolean) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      isProjectsOpen: true,
      toggleProjectsOpen: () =>
        set((state) => ({ isProjectsOpen: !state.isProjectsOpen })),

      sortBy: "date",
      groupBy: "none",
      viewMode: "list",
      setSortBy: (sort) => set({ sortBy: sort }),
      setGroupBy: (group) => set({ groupBy: group }),
      setViewMode: (mode) => set({ viewMode: mode }),
      customSortEnteredViaDrag: false,
      setCustomSortEnteredViaDrag: (value) =>
        set({ customSortEnteredViaDrag: value }),

      habitViewMode: "grid",
      setHabitViewMode: (mode) => set({ habitViewMode: mode }),

      showDailyBrief: true,
      setShowDailyBrief: (show) => set({ showDailyBrief: show }),

      todayLimit: 0,
      setTodayLimit: (limit) =>
        set({
          todayLimit: Number.isFinite(limit)
            ? Math.max(0, Math.floor(limit))
            : 0,
        }),

      dailyCapacityHours: 0,
      setDailyCapacityHours: (hours) =>
        set({
          dailyCapacityHours: Number.isFinite(hours)
            ? Math.min(24, Math.max(0, Math.floor(hours)))
            : 0,
        }),

      statsPeriod: "30d",
      setStatsPeriod: (period) => set({ statsPeriod: period }),

      timeFormat: "system",
      setTimeFormat: (format) => set({ timeFormat: format }),
      density: "comfortable",
      setDensity: (density) => {
        if (typeof document !== "undefined") {
          document.documentElement.dataset.density = density;
        }
        set({ density });
      },
      mobileSwipeLeftAction: "delete",
      setMobileSwipeLeftAction: (action) =>
        set({ mobileSwipeLeftAction: action }),
      calendarTaskRailOpen: false,
      setCalendarTaskRailOpen: (open) => set({ calendarTaskRailOpen: open }),
      toggleCalendarTaskRail: () =>
        set((state) => ({ calendarTaskRailOpen: !state.calendarTaskRailOpen })),
      quietChrome: false,
      setQuietChrome: (enabled) => set({ quietChrome: enabled }),
      toggleQuietChrome: () =>
        set((state) => ({ quietChrome: !state.quietChrome })),
      hapticsEnabled: true,
      setHapticsEnabled: (enabled) => set({ hapticsEnabled: enabled }),
      notificationsEnabled: false,
      setNotificationsEnabled: (enabled) =>
        set({ notificationsEnabled: enabled }),
      backupReminderEnabled: true,
      setBackupReminderEnabled: (enabled) =>
        set({ backupReminderEnabled: enabled }),
      backupReminderFrequencyDays: 7,
      setBackupReminderFrequencyDays: (days) =>
        set({ backupReminderFrequencyDays: days }),
      autoLockEnabled: false,
      setAutoLockEnabled: (enabled) => set({ autoLockEnabled: enabled }),
      autoLockMinutes: 60,
      // Clamp to prevent corrupted/stale values (<= 0) from continuously auto-locking.
      setAutoLockMinutes: (minutes) =>
        set({ autoLockMinutes: Math.max(1, minutes) }),

      shortcutTipsEnabled: true,
      setShortcutTipsEnabled: (enabled) =>
        set({ shortcutTipsEnabled: enabled }),
      shownShortcutTips: {},
      shortcutMouseCounts: {},
      incrementShortcutMouseCount: (action, threshold) => {
        let reached = false;
        set((state) => {
          if (state.shownShortcutTips[action]) return state;
          const currentCount = state.shortcutMouseCounts[action] ?? 0;
          const nextCount = currentCount + 1;
          if (nextCount >= threshold) {
            reached = true;
            return {
              shortcutMouseCounts: {
                ...state.shortcutMouseCounts,
                [action]: nextCount,
              },
              shownShortcutTips: {
                ...state.shownShortcutTips,
                [action]: true,
              },
            };
          }
          return {
            shortcutMouseCounts: {
              ...state.shortcutMouseCounts,
              [action]: nextCount,
            },
          };
        });
        return reached;
      },
      setShortcutMouseCount: (action, count) =>
        set((state) => ({
          shortcutMouseCounts: {
            ...state.shortcutMouseCounts,
            [action]: count,
          },
        })),
      markShortcutTipShown: (action) =>
        set((state) => ({
          shownShortcutTips: { ...state.shownShortcutTips, [action]: true },
        })),

      goals: {
        dailyFocusHours: null,
        weeklyFocusHours: null,
        dailyTasksCompleted: null,
        weeklyTasksCompleted: null,
      },
      setGoals: (goals) => set((s) => ({ goals: { ...s.goals, ...goals } })),

      isShortcutsHelpOpen: false,
      setShortcutsHelpOpen: (open) =>
        set((state) => ({
          isShortcutsHelpOpen:
            typeof open === "function"
              ? (open as (prev: boolean) => boolean)(state.isShortcutsHelpOpen)
              : open,
        })),

      isPipActive: false,
      setIsPipActive: (active) => set({ isPipActive: active }),

      isFullscreen: false,
      setIsFullscreen: (fullscreen) => set({ isFullscreen: fullscreen }),

      isSynced: false,
      setIsSynced: (synced) => set({ isSynced: synced }),

      isArchivedProjectsOpen: false,
      setArchivedProjectsOpen: (open) => set({ isArchivedProjectsOpen: open }),

      isConflictReviewOpen: false,
      setConflictReviewOpen: (open) => set({ isConflictReviewOpen: open }),

      dayCutOpen: false,
      setDayCutOpen: (open) => set({ dayCutOpen: open }),
      dayClosedDate: null,
      dayClosedAnchorIds: [],
      markDayClosed: (dateKey, anchorIds) =>
        set({ dayClosedDate: dateKey, dayClosedAnchorIds: [...anchorIds] }),
      clearDayClosed: () =>
        set({ dayClosedDate: null, dayClosedAnchorIds: [] }),

      activeDailyNoteDate: null,
      setActiveDailyNoteDate: (date) => set({ activeDailyNoteDate: date }),

      threeStrikePrompt: null,
      openThreeStrikePrompt: (prompt) => set({ threeStrikePrompt: prompt }),
      closeThreeStrikePrompt: () => set({ threeStrikePrompt: null }),

      selectedTaskId: null,
      setSelectedTaskId: (id) => set({ selectedTaskId: id }),
      editingTaskId: null,
      setEditingTaskId: (id) => set({ editingTaskId: id }),

      isDesktop: true, // Avoids mobile layout flash during hydration
      setIsDesktop: (isDesktop) => set({ isDesktop }),

      isChangelogOpen: false,
      setChangelogOpen: (open) => set({ isChangelogOpen: open }),
      lastSeenVersion: "",
      setLastSeenVersion: (version) => set({ lastSeenVersion: version }),
      lastDismissedVersion: "",
      setLastDismissedVersion: (version) =>
        set({ lastDismissedVersion: version }),
      hasChangelogUpdate: false,
      setHasChangelogUpdate: (has) => set({ hasChangelogUpdate: has }),

      lastUndoAction: null,
      setLastUndoAction: (action) => set({ lastUndoAction: action }),
      triggerLastUndoAction: () => {
        const action = get().lastUndoAction;
        if (action) {
          set({ lastUndoAction: null });
          return action();
        }
      },

      yankedTaskId: null,
      setYankedTaskId: (id) => set({ yankedTaskId: id }),

      startHereStates: {},
      setStartHereState: (userId, state) => {
        try {
          if (typeof window !== "undefined") {
            localStorage.setItem(`startHere:${userId}`, JSON.stringify(state));
          }
        } catch {
          // Component state still holds for this page view.
        }
        set((prev) => ({
          startHereStates: {
            ...prev.startHereStates,
            [userId]: state,
          },
        }));
      },

      openDialogIds: {},
      activeDialogCount: 0,
      // Track open dialog IDs in an object map to remain idempotent across nested renders and avoid Set serialization crashes.
      registerOpenDialog: (id, isOpen) => {
        set((state) => {
          const next = { ...(state.openDialogIds || {}) };
          if (isOpen) {
            next[id] = true;
          } else {
            delete next[id];
          }
          return {
            openDialogIds: next,
            activeDialogCount: Object.keys(next).length,
          };
        });
      },

      _hasHydrated: false,
      setHasHydrated: (state) => set({ _hasHydrated: state }),
    }),
    {
      name: "kanso-ui-state",
      // Zustand only calls migrate() when this differs from the stored version.
      version: 1,
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
        if (state) {
          state.activeDialogCount = 0;
          state.openDialogIds = {};
          delete (state as unknown as { _openDialogIds?: unknown })
            ._openDialogIds;
        }
        if (state?.lastSeenVersion && !state.lastDismissedVersion) {
          state.setLastDismissedVersion(state.lastSeenVersion);
        }
        if (typeof document !== "undefined" && state?.density) {
          document.documentElement.dataset.density = state.density;
        }
      },
      partialize: (state) => {
        const {
          isDesktop: _isDesktop,
          setIsDesktop: _setIsDesktop,
          _hasHydrated: _hasHydrated,
          setHasHydrated: _setHasHydrated,
          isFullscreen: _isFullscreen,
          setIsFullscreen: _setIsFullscreen,
          isSynced: _isSynced,
          setIsSynced: _setIsSynced,
          hasChangelogUpdate: _hasChangelogUpdate,
          setHasChangelogUpdate: _setHasChangelogUpdate,
          customSortEnteredViaDrag: _customSortEnteredViaDrag,
          setCustomSortEnteredViaDrag: _setCustomSortEnteredViaDrag,
          lastUndoAction: _lastUndoAction,
          setLastUndoAction: _setLastUndoAction,
          triggerLastUndoAction: _triggerLastUndoAction,
          yankedTaskId: _yankedTaskId,
          setYankedTaskId: _setYankedTaskId,
          isShortcutsHelpOpen: _isShortcutsHelpOpen,
          setShortcutsHelpOpen: _setShortcutsHelpOpen,
          isArchivedProjectsOpen: _isArchivedProjectsOpen,
          setArchivedProjectsOpen: _setArchivedProjectsOpen,
          isConflictReviewOpen: _isConflictReviewOpen,
          setConflictReviewOpen: _setConflictReviewOpen,
          dayCutOpen: _dayCutOpen,
          setDayCutOpen: _setDayCutOpen,
          markDayClosed: _markDayClosed,
          clearDayClosed: _clearDayClosed,
          activeDailyNoteDate: _activeDailyNoteDate,
          setActiveDailyNoteDate: _setActiveDailyNoteDate,
          threeStrikePrompt: _threeStrikePrompt,
          openThreeStrikePrompt: _openThreeStrikePrompt,
          closeThreeStrikePrompt: _closeThreeStrikePrompt,
          isChangelogOpen: _isChangelogOpen,
          setChangelogOpen: _setChangelogOpen,
          shortcutMouseCounts: _shortcutMouseCounts,
          activeDialogCount: _activeDialogCount,
          openDialogIds: _openDialogIds,
          registerOpenDialog: _registerOpenDialog,
          quietChrome: _quietChrome,
          setQuietChrome: _setQuietChrome,
          toggleQuietChrome: _toggleQuietChrome,
          ...rest
        } = state as typeof state & { _openDialogIds?: unknown };
        delete (rest as Record<string, unknown>)._openDialogIds;
        return rest;
      },
      migrate: (persistedState: unknown, _version: number) => {
        const state = persistedState as Record<string, unknown> | undefined;
        if (!state) return state;
        delete state.activeDialogCount;
        delete state.openDialogIds;
        delete state._openDialogIds;
        // "split" and "grid" were retired in favor of "list".
        if (RETIRED_VIEW_MODES.has(state?.viewMode as string)) {
          return { ...state, viewMode: "list" };
        }
        return state;
      },
      // Older builds persisted these; an open dialog must not survive a reload.
      merge: (persisted, current) => {
        const {
          isShortcutsHelpOpen: _isShortcutsHelpOpen,
          isArchivedProjectsOpen: _isArchivedProjectsOpen,
          isConflictReviewOpen: _isConflictReviewOpen,
          dayCutOpen: _dayCutOpen,
          activeDailyNoteDate: _activeDailyNoteDate,
          threeStrikePrompt: _threeStrikePrompt,
          isChangelogOpen: _isChangelogOpen,
          quietChrome: _quietChrome,
          ...rest
        } = (persisted ?? {}) as Partial<UiState>;
        return { ...current, ...rest, quietChrome: false };
      },
    },
  ),
);
