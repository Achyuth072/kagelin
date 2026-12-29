import { describe, it, expect, beforeEach } from "vitest";
import { useUiStore } from "@/lib/store/uiStore";

describe("useUiStore", () => {
  beforeEach(() => {
    useUiStore.setState({
      isProjectsOpen: true,
      sortBy: "date",
      groupBy: "none",
      viewMode: "list",
      hapticsEnabled: true,
      isShortcutsHelpOpen: false,
    });
  });

  it("does not persist open dialogs, so none reopens on the next launch", () => {
    const { partialize } = useUiStore.persist.getOptions();
    const persisted = partialize!({
      ...useUiStore.getState(),
      isShortcutsHelpOpen: true,
      isArchivedProjectsOpen: true,
      isChangelogOpen: true,
    }) as Record<string, unknown>;

    expect(persisted).not.toHaveProperty("isShortcutsHelpOpen");
    expect(persisted).not.toHaveProperty("isArchivedProjectsOpen");
    expect(persisted).not.toHaveProperty("isChangelogOpen");
  });

  it("excludes activeDailyNoteDate from persistence partialize and merge", () => {
    const { partialize, merge } = useUiStore.persist.getOptions();
    const persisted = partialize!({
      ...useUiStore.getState(),
      activeDailyNoteDate: "2026-12-27",
    }) as Record<string, unknown>;

    expect(persisted).not.toHaveProperty("activeDailyNoteDate");
    expect(persisted).not.toHaveProperty("setActiveDailyNoteDate");

    const merged = merge!(
      { activeDailyNoteDate: "2026-12-27", sortBy: "priority" },
      useUiStore.getState(),
    );
    expect(merged.activeDailyNoteDate).toBeNull();
    expect(merged.sortBy).toBe("priority");
  });

  it("ignores an open dialog saved by an older build", () => {
    const { merge } = useUiStore.persist.getOptions();
    const merged = merge!(
      { isShortcutsHelpOpen: true, isChangelogOpen: true, sortBy: "priority" },
      useUiStore.getState(),
    );

    expect(merged.isShortcutsHelpOpen).toBe(false);
    expect(merged.isChangelogOpen).toBe(false);
    expect(merged.sortBy).toBe("priority");
  });

  it("should have correct initial values", () => {
    const state = useUiStore.getState();
    expect(state.isProjectsOpen).toBe(true);
    expect(state.sortBy).toBe("date");
    expect(state.viewMode).toBe("list");
  });

  it("should toggle projects visibility", () => {
    useUiStore.getState().toggleProjectsOpen();
    expect(useUiStore.getState().isProjectsOpen).toBe(false);

    useUiStore.getState().toggleProjectsOpen();
    expect(useUiStore.getState().isProjectsOpen).toBe(true);
  });

  it("should update sort options", () => {
    useUiStore.getState().setSortBy("priority");
    expect(useUiStore.getState().sortBy).toBe("priority");
  });

  it("should update view mode", () => {
    useUiStore.getState().setViewMode("board");
    expect(useUiStore.getState().viewMode).toBe("board");
  });

  it("should handle haptics toggle", () => {
    useUiStore.getState().setHapticsEnabled(false);
    expect(useUiStore.getState().hapticsEnabled).toBe(false);
  });

  it("should handle shortcutTipsEnabled toggle", () => {
    expect(useUiStore.getState().shortcutTipsEnabled).toBe(true);
    useUiStore.getState().setShortcutTipsEnabled(false);
    expect(useUiStore.getState().shortcutTipsEnabled).toBe(false);
  });

  it("persists shortcutTipsEnabled and shownShortcutTips but excludes ephemeral shortcutMouseCounts", () => {
    const { partialize } = useUiStore.persist.getOptions();
    useUiStore.setState({
      shortcutTipsEnabled: false,
      shownShortcutTips: { newTask: true },
      shortcutMouseCounts: { newTask: 2 },
    });
    const persisted = partialize!(useUiStore.getState()) as Record<
      string,
      unknown
    >;
    expect(persisted.shortcutTipsEnabled).toBe(false);
    expect(persisted.shownShortcutTips).toEqual({ newTask: true });
    expect(persisted.shortcutMouseCounts).toBeUndefined();
  });

  it("handles incrementShortcutMouseCount atomically up to threshold", () => {
    useUiStore.setState({
      shownShortcutTips: {},
      shortcutMouseCounts: {},
    });

    const first = useUiStore
      .getState()
      .incrementShortcutMouseCount("newTask", 3);
    expect(first).toBe(false);
    expect(useUiStore.getState().shortcutMouseCounts.newTask).toBe(1);
    expect(useUiStore.getState().shownShortcutTips.newTask).toBeUndefined();

    const second = useUiStore
      .getState()
      .incrementShortcutMouseCount("newTask", 3);
    expect(second).toBe(false);
    expect(useUiStore.getState().shortcutMouseCounts.newTask).toBe(2);

    const third = useUiStore
      .getState()
      .incrementShortcutMouseCount("newTask", 3);
    expect(third).toBe(true);
    expect(useUiStore.getState().shortcutMouseCounts.newTask).toBe(3);
    expect(useUiStore.getState().shownShortcutTips.newTask).toBe(true);

    // Once marked shown, subsequent increments return false and do not re-trigger
    const fourth = useUiStore
      .getState()
      .incrementShortcutMouseCount("newTask", 3);
    expect(fourth).toBe(false);
  });

  it("should handle shortcuts help dialog toggle", () => {
    useUiStore.getState().setShortcutsHelpOpen(true);
    expect(useUiStore.getState().isShortcutsHelpOpen).toBe(true);

    useUiStore.getState().setShortcutsHelpOpen((prev) => !prev);
    expect(useUiStore.getState().isShortcutsHelpOpen).toBe(false);
  });

  describe("isFullscreen", () => {
    it("should default to false", () => {
      expect(useUiStore.getState().isFullscreen).toBe(false);
    });

    it("should allow setting fullscreen state", () => {
      useUiStore.getState().setIsFullscreen(true);
      expect(useUiStore.getState().isFullscreen).toBe(true);

      useUiStore.getState().setIsFullscreen(false);
      expect(useUiStore.getState().isFullscreen).toBe(false);
    });
  });

  describe("isSynced", () => {
    it("should default to false", () => {
      expect(useUiStore.getState().isSynced).toBe(false);
    });

    it("should allow setting sync state", () => {
      useUiStore.getState().setIsSynced(true);
      expect(useUiStore.getState().isSynced).toBe(true);
    });
  });

  describe("registerOpenDialog", () => {
    it("tracks open dialog counts idempotently and survives corrupted/serialized legacy states", () => {
      // Simulate corrupted legacy state in storage or state: { _openDialogIds: {} }
      useUiStore.setState({
        ...useUiStore.getState(),
        // @ts-expect-error test corrupted legacy state
        _openDialogIds: {},
        openDialogIds: undefined,
        activeDialogCount: 0,
      });

      expect(() => {
        useUiStore.getState().registerOpenDialog("dialog-1", true);
      }).not.toThrow();

      expect(useUiStore.getState().activeDialogCount).toBe(1);

      // Duplicate registration of same ID does not increment count
      useUiStore.getState().registerOpenDialog("dialog-1", true);
      expect(useUiStore.getState().activeDialogCount).toBe(1);

      // Registering a second ID increments count
      useUiStore.getState().registerOpenDialog("dialog-2", true);
      expect(useUiStore.getState().activeDialogCount).toBe(2);

      // Closing dialog-1 leaves dialog-2 active
      useUiStore.getState().registerOpenDialog("dialog-1", false);
      expect(useUiStore.getState().activeDialogCount).toBe(1);

      // Closing dialog-2 resets count to 0
      useUiStore.getState().registerOpenDialog("dialog-2", false);
      expect(useUiStore.getState().activeDialogCount).toBe(0);
    });

    it("excludes openDialogIds and activeDialogCount from persistent storage", () => {
      const { partialize } = useUiStore.persist.getOptions();
      useUiStore.getState().registerOpenDialog("dialog-1", true);

      const persisted = partialize!(useUiStore.getState()) as Record<
        string,
        unknown
      >;

      expect(persisted.activeDialogCount).toBeUndefined();
      expect(persisted.openDialogIds).toBeUndefined();
      expect(persisted._openDialogIds).toBeUndefined();
    });
  });

  describe("startHereStates", () => {
    it("manages and persists startHereStates per user", () => {
      const state = {
        eligible: true,
        dismissed: false,
        done: ["task" as const],
      };
      useUiStore.getState().setStartHereState("user-1", state);

      expect(useUiStore.getState().startHereStates["user-1"]).toEqual(state);
      expect(localStorage.getItem("startHere:user-1")).toBe(
        JSON.stringify(state),
      );
    });
  });
});
