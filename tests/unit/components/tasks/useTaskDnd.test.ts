import React, { StrictMode } from "react";
import { render, renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useTaskDnd } from "@/components/tasks/useTaskDnd";
import type { TaskPresentation, TaskGroup } from "@/lib/types/task-view";
import type { Task } from "@/lib/types/task";
import { useUpdateTask, useReorderTasks } from "@/lib/hooks/useTaskMutations";
import { useUiStore } from "@/lib/store/uiStore";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { notify } from "@/lib/notify";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
} from "@dnd-kit/core";
import type {
  DragStartEvent,
  DragOverEvent,
  DragEndEvent,
} from "@dnd-kit/core";

vi.mock("@/lib/notify", () => ({
  notify: Object.assign(vi.fn(), {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useUpdateTask: vi.fn(),
  useReorderTasks: vi.fn(),
}));

vi.mock("@/lib/store/uiStore", () => ({
  useUiStore: vi.fn(),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: vi.fn(),
}));

describe("useTaskDnd", () => {
  let updateMutateMock: ReturnType<typeof vi.fn>;
  let reorderMutateMock: ReturnType<typeof vi.fn>;
  let hapticTriggerMock: ReturnType<typeof vi.fn>;
  let setSortByMock: ReturnType<typeof vi.fn>;
  let setCustomSortEnteredViaDragMock: ReturnType<typeof vi.fn>;

  const t1: Task = {
    id: "t1",
    user_id: "user1",
    content: "Task 1",
    description: null,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    priority: 2,
    project_id: null,
    parent_id: null,
    due_date: null,
    do_date: null,
    is_evening: false,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  const t2: Task = {
    id: "t2",
    user_id: "user1",
    content: "Task 2",
    description: null,
    is_completed: false,
    completed_at: null,
    day_order: 1,
    priority: 2,
    project_id: null,
    parent_id: null,
    due_date: null,
    do_date: null,
    is_evening: false,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  const t3: Task = {
    id: "t3",
    user_id: "user1",
    content: "Task 3",
    description: null,
    is_completed: false,
    completed_at: null,
    day_order: 2,
    priority: 1,
    project_id: null,
    parent_id: null,
    due_date: null,
    do_date: null,
    is_evening: false,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };

  const initialPresentation: TaskPresentation = {
    active: [t1, t2],
    evening: [],
    completed: [],
    groups: [
      { title: "High", tasks: [t1, t2] },
      { title: "Critical", tasks: [t3] },
    ],
  };

  beforeEach(() => {
    updateMutateMock = vi.fn();
    reorderMutateMock = vi.fn();
    hapticTriggerMock = vi.fn();
    setSortByMock = vi.fn();
    setCustomSortEnteredViaDragMock = vi.fn();

    vi.mocked(useUpdateTask).mockReturnValue({
      mutate: updateMutateMock,
      isPending: false,
    } as unknown as ReturnType<typeof useUpdateTask>);

    vi.mocked(useReorderTasks).mockReturnValue({
      mutate: reorderMutateMock,
      isPending: false,
    } as unknown as ReturnType<typeof useReorderTasks>);

    vi.mocked(useHaptic).mockReturnValue({
      trigger: hapticTriggerMock as unknown as (
        signature?: "tick" | "toggle" | "thud" | "success",
      ) => void,
      isPhone: false,
      hapticsEnabled: true,
    });

    vi.mocked(useUiStore).mockImplementation((selector) => {
      const state = {
        sortBy: "custom",
        setSortBy: setSortByMock,
        customSortEnteredViaDrag: false,
        setCustomSortEnteredViaDrag: setCustomSortEnteredViaDragMock,
        isDesktop: true,
      };
      return selector(state as unknown as Parameters<typeof selector>[0]);
    });
  });

  it("exposes single drag controller state and event handlers", () => {
    const { result } = renderHook(() =>
      useTaskDnd({
        presentation: initialPresentation,
        isDesktop: true,
      }),
    );

    expect(result.current.activeTask).toBeNull();
    expect(result.current.activeId).toBeNull();
    expect(result.current.isDragging).toBe(false);
    expect(result.current.displayPresentation).toEqual(initialPresentation);
    expect(result.current.sensors).toBeDefined();
    expect(result.current.collisionDetection).toBeDefined();
    expect(typeof result.current.onDragStart).toBe("function");
    expect(typeof result.current.onDragOver).toBe("function");
    expect(typeof result.current.onDragEnd).toBe("function");
    expect(typeof result.current.onDragCancel).toBe("function");
  });

  it("triggers toggle haptic on lift on mobile, but keeps desktop silent", () => {
    const { result: desktopResult } = renderHook(() =>
      useTaskDnd({
        presentation: initialPresentation,
        isDesktop: true,
      }),
    );

    act(() => {
      desktopResult.current.onDragStart({
        active: { id: "t1" },
      } as unknown as DragStartEvent);
    });

    expect(desktopResult.current.activeTask).toEqual(t1);
    expect(desktopResult.current.isDragging).toBe(true);
    expect(hapticTriggerMock).not.toHaveBeenCalled();

    act(() => {
      desktopResult.current.onDragStart({
        active: {
          id: "t1",
          rect: {
            current: {
              initial: { width: 640 },
            },
          },
        },
      } as unknown as DragStartEvent);
    });

    expect(desktopResult.current.activeWidth).toBe(640);

    act(() => {
      desktopResult.current.onDragCancel();
    });

    expect(desktopResult.current.activeWidth).toBeNull();

    const { result: mobileResult } = renderHook(() =>
      useTaskDnd({
        presentation: initialPresentation,
        isDesktop: false,
      }),
    );

    act(() => {
      mobileResult.current.onDragStart({
        active: { id: "t1" },
      } as unknown as DragStartEvent);
    });

    expect(mobileResult.current.activeTask).toEqual(t1);
    expect(hapticTriggerMock).toHaveBeenCalledWith("toggle");
  });

  it("blocks drops into derived groups such as Overdue when groupBy is date", () => {
    const dateGroups: TaskGroup[] = [
      { title: "Overdue", tasks: [] },
      { title: "Today", tasks: [t1] },
    ];
    const datePresentation: TaskPresentation = {
      active: [t1],
      evening: [],
      completed: [],
      groups: dateGroups,
    };

    const { result } = renderHook(() =>
      useTaskDnd({
        presentation: datePresentation,
        groupBy: "date",
        isDesktop: true,
      }),
    );

    act(() => {
      result.current.onDragStart({
        active: { id: "t1" },
      } as unknown as DragStartEvent);
    });

    // Attempt drag over the blocked "Overdue" group
    act(() => {
      result.current.onDragOver({
        active: {
          id: "t1",
          data: { current: { sortable: { containerId: "Today" } } },
        },
        over: {
          id: "Overdue",
          data: { current: { sortable: { containerId: "Overdue" } } },
        },
      } as unknown as DragOverEvent);
    });

    const overdueGroup = result.current.displayPresentation.groups?.find(
      (g) => g.title === "Overdue",
    );
    expect(overdueGroup?.tasks).toHaveLength(0);
  });

  it("reorders across grouped columns without waiting on onSettled", async () => {
    const { result } = renderHook(() =>
      useTaskDnd({
        presentation: initialPresentation,
        groupBy: "priority",
        sortBy: "custom",
        isDesktop: false,
      }),
    );

    act(() => {
      result.current.onDragStart({
        active: { id: "t1" },
      } as unknown as DragStartEvent);
    });

    act(() => {
      result.current.onDragOver({
        active: {
          id: "t1",
          data: { current: { sortable: { containerId: "High" } } },
        },
        over: {
          id: "Critical",
          data: { current: { sortable: { containerId: "Critical" } } },
        },
      } as unknown as DragOverEvent);
    });

    const criticalCol = result.current.displayPresentation.groups?.find(
      (g) => g.title === "Critical",
    );
    expect(criticalCol?.tasks.some((t) => t.id === "t1")).toBe(true);

    act(() => {
      result.current.onDragEnd({
        active: { id: "t1" },
        over: { id: "t3" },
      } as unknown as DragEndEvent);
    });

    expect(result.current.activeWidth).toBeNull();

    // Commit triggers haptic thud on mobile
    expect(hapticTriggerMock).toHaveBeenCalledWith("thud");

    expect(updateMutateMock).toHaveBeenCalled();
    expect(updateMutateMock.mock.calls[0][1]).toBeUndefined();

    // Lock is held synchronously right after drop
    expect(
      result.current.displayPresentation.groups
        ?.find((g) => g.title === "Critical")
        ?.tasks.some((t) => t.id === "t1"),
    ).toBe(true);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  });

  it("handles reordering in flat Active / Evening sections", () => {
    const flatPresentation: TaskPresentation = {
      active: [t1, t2],
      evening: [],
      completed: [],
      groups: null,
    };

    const { result } = renderHook(() =>
      useTaskDnd({
        presentation: flatPresentation,
        groupBy: "none",
        sortBy: "custom",
        isDesktop: true,
      }),
    );

    act(() => {
      result.current.onDragStart({
        active: { id: "t1" },
      } as unknown as DragStartEvent);
    });

    act(() => {
      result.current.onDragOver({
        active: {
          id: "t1",
          data: { current: { sortable: { containerId: "active-section" } } },
        },
        over: {
          id: "evening-section",
          data: { current: { sortable: { containerId: "evening-section" } } },
        },
      } as unknown as DragOverEvent);
    });

    expect(
      result.current.displayPresentation.evening.some((t) => t.id === "t1"),
    ).toBe(true);
    expect(
      result.current.displayPresentation.active.some((t) => t.id === "t1"),
    ).toBe(false);

    act(() => {
      result.current.onDragEnd({
        active: { id: "t1" },
        over: { id: "evening-section" },
      } as unknown as DragEndEvent);
    });

    expect(updateMutateMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1", is_evening: true }),
    );
  });

  it("ignores global flattened sortable indices from shared grouped-tasks context", () => {
    const t3: Task = {
      ...t1,
      id: "t3",
      content: "Task 3",
      priority: 3,
      day_order: 2,
    };
    const t4: Task = {
      ...t1,
      id: "t4",
      content: "Task 4",
      priority: 3,
      day_order: 3,
    };
    const virtualizedPresentation: TaskPresentation = {
      active: [t1, t2, t3, t4],
      evening: [],
      completed: [],
      groups: [
        { title: "High", tasks: [t1, t2] },
        { title: "Medium", tasks: [t3, t4] },
      ],
    };

    const { result } = renderHook(() =>
      useTaskDnd({
        presentation: virtualizedPresentation,
        groupBy: "priority",
        sortBy: "custom",
        isDesktop: true,
      }),
    );

    act(() => {
      result.current.onDragStart({
        active: { id: "t4" },
      } as unknown as DragStartEvent);
    });

    // In virtualized GroupedVirtuoso, dnd-kit reports flattened global indices (e.g. t3 is global index 2,
    // even though it is index 0 inside the Medium group). Reordering within Group 1+ must stay in-bounds.
    act(() => {
      result.current.onDragOver({
        active: {
          id: "t4",
          data: {
            current: { sortable: { containerId: "grouped-tasks", index: 3 } },
          },
        },
        over: {
          id: "t3",
          data: {
            current: { sortable: { containerId: "grouped-tasks", index: 2 } },
          },
        },
      } as unknown as DragOverEvent);
    });

    const mediumGroup = result.current.displayPresentation.groups?.find(
      (g) => g.title === "Medium",
    );
    expect(mediumGroup?.tasks.map((t) => t.id)).toEqual(["t4", "t3"]);
  });

  it("clears only do_date and toasts when dropping a deadlined task into No Date", () => {
    const deadlinedTask: Task = {
      ...t1,
      id: "t-deadline",
      do_date: "2026-12-17",
      due_date: "2026-12-20",
    };
    const datePresentation: TaskPresentation = {
      active: [deadlinedTask],
      evening: [],
      completed: [],
      groups: [
        { title: "Today", tasks: [deadlinedTask] },
        { title: "No Date", tasks: [] },
      ],
    };

    const { result } = renderHook(() =>
      useTaskDnd({
        presentation: datePresentation,
        tasks: [deadlinedTask],
        groupBy: "date",
        sortBy: "custom",
        isDesktop: true,
      }),
    );

    act(() => {
      result.current.onDragStart({
        active: { id: "t-deadline" },
      } as unknown as DragStartEvent);
    });

    act(() => {
      result.current.onDragOver({
        active: { id: "t-deadline" },
        over: { id: "No Date" },
      } as unknown as DragOverEvent);
    });

    act(() => {
      result.current.onDragEnd({
        active: { id: "t-deadline" },
        over: { id: "No Date" },
      } as unknown as DragEndEvent);
    });

    expect(updateMutateMock).toHaveBeenCalledWith({
      id: "t-deadline",
      do_date: null,
    });
    expect(updateMutateMock.mock.calls[0][0]).not.toHaveProperty("due_date");
    expect(notify).toHaveBeenCalledWith("Work date cleared; deadline kept");
  });

  it("keeps DndContext sensor count constant without useEffect errors when toggling desktop <-> mobile", () => {
    let fineMatches = true;
    const listeners = new Set<() => void>();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("pointer: fine") ? fineMatches : false,
      media: query,
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    }));

    function DndHarness({ isDesktop }: { isDesktop: boolean }) {
      const dnd = useTaskDnd({
        presentation: initialPresentation,
        groupBy: "priority",
        sortBy: "custom",
        isDesktop,
      });
      return React.createElement(DndContext, { sensors: dnd.sensors });
    }

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const { rerender } = render(
        React.createElement(
          StrictMode,
          null,
          React.createElement(DndHarness, { isDesktop: true }),
        ),
      );

      act(() => {
        fineMatches = false;
        listeners.forEach((cb) => cb());
      });
      rerender(
        React.createElement(
          StrictMode,
          null,
          React.createElement(DndHarness, { isDesktop: false }),
        ),
      );

      act(() => {
        fineMatches = true;
        listeners.forEach((cb) => cb());
      });
      rerender(
        React.createElement(
          StrictMode,
          null,
          React.createElement(DndHarness, { isDesktop: true }),
        ),
      );

      const hookSizeErrors = errorSpy.mock.calls.filter((args) =>
        String(args[0]).includes("changed size between renders"),
      );
      expect(hookSizeErrors).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
      window.matchMedia = originalMatchMedia;
    }
  });

  it("blocks MouseSensor activation on touch-only mobile viewports while keeping TouchSensor and KeyboardSensor", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    try {
      const { result: mobileResult } = renderHook(() =>
        useTaskDnd({
          presentation: initialPresentation,
          groupBy: "priority",
          sortBy: "custom",
          isDesktop: false,
        }),
      );
      const mobileSensorClasses = mobileResult.current.sensors.map(
        (s) => s.sensor,
      );
      expect(mobileSensorClasses).toContain(TouchSensor);
      expect(mobileSensorClasses).toContain(KeyboardSensor);

      const mobileMouseDescriptor = mobileResult.current.sensors.find(
        (s) =>
          s.sensor === MouseSensor || s.sensor.prototype instanceof MouseSensor,
      );
      expect(mobileMouseDescriptor).toBeDefined();
      const fakeMouseDown = {
        nativeEvent: new MouseEvent("mousedown", { button: 0 }),
      } as unknown as React.MouseEvent;
      expect(
        mobileMouseDescriptor!.sensor.activators[0].handler(
          fakeMouseDown,
          mobileMouseDescriptor!.options,
          { active: {} as never },
        ),
      ).toBe(false);

      const { result: desktopResult } = renderHook(() =>
        useTaskDnd({
          presentation: initialPresentation,
          groupBy: "priority",
          sortBy: "custom",
          isDesktop: true,
        }),
      );
      const desktopMouseDescriptor = desktopResult.current.sensors.find(
        (s) =>
          s.sensor === MouseSensor || s.sensor.prototype instanceof MouseSensor,
      );
      expect(desktopMouseDescriptor).toBeDefined();
      expect(
        desktopMouseDescriptor!.sensor.activators[0].handler(
          fakeMouseDown,
          desktopMouseDescriptor!.options,
          { active: {} as never },
        ),
      ).toBe(true);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("releases local list lock immediately without waiting on network onSettled", async () => {
    const updatedPresentation: TaskPresentation = {
      active: [t2, t1],
      evening: [],
      completed: [],
      groups: [
        { title: "High", tasks: [t1, t2] },
        { title: "Critical", tasks: [t3] },
      ],
    };

    const { result, rerender } = renderHook(
      ({ pres }) =>
        useTaskDnd({
          presentation: pres,
          tasks: [t1, t2, t3],
          groupBy: "priority",
          sortBy: "custom",
          isDesktop: false,
        }),
      { initialProps: { pres: initialPresentation } },
    );

    act(() => {
      result.current.onDragStart({
        active: { id: "t1" },
      } as unknown as DragStartEvent);
    });
    act(() => {
      result.current.onDragOver({
        active: { id: "t1" },
        over: { id: "Critical" },
      } as unknown as DragOverEvent);
    });
    act(() => {
      result.current.onDragEnd({
        active: { id: "t1" },
        over: { id: "t3" },
      } as unknown as DragEndEvent);
    });

    // Neither mutation received an onSettled callback; lock releases after the optimistic tick.
    expect(updateMutateMock.mock.calls[0][1]).toBeUndefined();

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    rerender({ pres: updatedPresentation });
    expect(result.current.displayPresentation).toBe(updatedPresentation);
  });
});
