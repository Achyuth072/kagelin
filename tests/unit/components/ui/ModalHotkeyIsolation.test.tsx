import { render, renderHook, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { GlobalHotkeys } from "@/components/layout/GlobalHotkeys";
import { useUiStore } from "@/lib/store/uiStore";

const mockSetTheme = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: vi.fn(() => ({ push: vi.fn(), prefetch: vi.fn() })),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: mockSetTheme, resolvedTheme: "light" }),
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: vi.fn(), isAddTaskOpen: false }),
}));
vi.mock("@/components/CompletedTasksProvider", () => ({
  useCompletedTasks: () => ({ openSheet: vi.fn() }),
}));
vi.mock("@/components/habits/HabitActionsProvider", () => ({
  useHabitActions: () => ({ openAddHabit: vi.fn(), isHabitSheetOpen: false }),
}));
vi.mock("@/components/ProjectActionsProvider", () => ({
  useProjectActions: () => ({
    openCreateProject: vi.fn(),
    isCreateProjectOpen: false,
  }),
}));
vi.mock("@/lib/calendar/store", () => ({
  useCalendarStore: () => ({
    openCreateEvent: vi.fn(),
    isCreateEventOpen: false,
  }),
}));
vi.mock("@/lib/hooks/useShortcutTips", () => ({
  useShortcutTips: () => ({
    recordMouseAction: vi.fn(),
    recordKeyAction: vi.fn(),
  }),
}));

describe("Modal hotkey isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState({
      isShortcutsHelpOpen: false,
      isArchivedProjectsOpen: false,
      isChangelogOpen: false,
      dayCutOpen: false,
      openDialogIds: {},
      activeDialogCount: 0,
    });
  });

  it("useIsAnyModalOpen returns true when dayCutOpen is true and suppresses GlobalHotkeys theme toggle", () => {
    const { result, rerender } = renderHook(() => useIsAnyModalOpen());
    expect(result.current).toBe(false);

    render(<GlobalHotkeys setCommandOpen={vi.fn()} setHelpOpen={vi.fn()} />);

    act(() => {
      useUiStore.setState({ dayCutOpen: true });
    });
    rerender();
    expect(result.current).toBe(true);

    fireEvent.keyDown(document, { key: "t", code: "KeyT" });
    expect(mockSetTheme).not.toHaveBeenCalled();

    act(() => {
      useUiStore.setState({ dayCutOpen: false });
    });
    rerender();
    expect(result.current).toBe(false);

    fireEvent.keyDown(document, { key: "t", code: "KeyT" });
    expect(mockSetTheme).toHaveBeenCalledWith("dark");
  });
});
