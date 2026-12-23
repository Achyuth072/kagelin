import { describe, expect, it, vi } from "vitest";
import {
  computeSnappedDropDate,
  scheduleTaskTimeblock,
} from "@/lib/calendar/timeblock-dnd";
import type { Task } from "@/lib/types/task";

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "guest",
    project_id: null,
    parent_id: null,
    content: "Write release notes",
    description: null,
    priority: 4,
    due_date: "2026-12-05T17:00:00.000Z",
    do_date: null,
    is_evening: false,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("computeSnappedDropDate", () => {
  const columnDate = new Date(2026, 11, 3, 0, 0, 0, 0); // Dec 3, 2026 local

  it("snaps vertical pixel offsets to the nearest 15-minute increment", () => {
    // HOUR_HEIGHT = 120px => 2px per minute, 30px per 15 minutes
    // 9:00 AM = 9 * 120 = 1080px; + 14px (7 min) -> snaps to 9:00
    const nineAm = computeSnappedDropDate(columnDate, 1080 + 14, 120);
    expect(nineAm.getFullYear()).toBe(2026);
    expect(nineAm.getMonth()).toBe(11);
    expect(nineAm.getDate()).toBe(3);
    expect(nineAm.getHours()).toBe(9);
    expect(nineAm.getMinutes()).toBe(0);
    expect(nineAm.getSeconds()).toBe(0);

    // 9:00 AM + 16px (8 min) -> snaps to 9:15
    const nineFifteen = computeSnappedDropDate(columnDate, 1080 + 16, 120);
    expect(nineFifteen.getHours()).toBe(9);
    expect(nineFifteen.getMinutes()).toBe(15);

    // 14:30 = 14.5 * 120 = 1740px
    const twoThirtyPm = computeSnappedDropDate(columnDate, 1740, 120);
    expect(twoThirtyPm.getHours()).toBe(14);
    expect(twoThirtyPm.getMinutes()).toBe(30);
  });

  it("clamps negative offsets to 00:00 and past-midnight offsets to 23:45", () => {
    const clampedStart = computeSnappedDropDate(columnDate, -50, 120);
    expect(clampedStart.getDate()).toBe(3);
    expect(clampedStart.getHours()).toBe(0);
    expect(clampedStart.getMinutes()).toBe(0);

    const clampedEnd = computeSnappedDropDate(columnDate, 24 * 120 + 100, 120);
    expect(clampedEnd.getDate()).toBe(3);
    expect(clampedEnd.getHours()).toBe(23);
    expect(clampedEnd.getMinutes()).toBe(45);
  });
});

function createNotifySpy() {
  let undoCallback: (() => void) | undefined;
  const notifyFn = vi.fn(
    (
      _msg: string,
      opts?: { action?: { label: string; onClick: () => void } },
    ) => {
      undoCallback = opts?.action?.onClick;
    },
  );
  return {
    notifyFn,
    triggerUndo: () => undoCallback?.(),
    hasUndo: () => undoCallback !== undefined,
  };
}

describe("scheduleTaskTimeblock", () => {
  it("updates only do_date (leaving due_date untouched) and wires Undo to restore prior do_date", () => {
    const task = makeTask({
      do_date: "2026-12-03",
      due_date: "2026-12-05T17:00:00.000Z",
    });
    const snappedDate = new Date(2026, 11, 3, 10, 30, 0, 0);
    const updateTask = vi.fn();
    const { notifyFn, triggerUndo, hasUndo } = createNotifySpy();

    scheduleTaskTimeblock({
      task,
      snappedDate,
      updateTask,
      notifyFn,
    });

    expect(updateTask).toHaveBeenCalledTimes(1);
    expect(updateTask).toHaveBeenCalledWith({
      id: "task-1",
      do_date: snappedDate.toISOString(),
    });
    // Ensure due_date was not passed in updates
    expect(updateTask.mock.calls[0][0]).not.toHaveProperty("due_date");

    expect(notifyFn).toHaveBeenCalledTimes(1);
    expect(notifyFn.mock.calls[0][1]?.action?.label).toBe("Undo");
    expect(hasUndo()).toBe(true);

    // Trigger Undo
    triggerUndo();
    expect(updateTask).toHaveBeenCalledTimes(2);
    expect(updateTask).toHaveBeenNthCalledWith(2, {
      id: "task-1",
      do_date: "2026-12-03",
      postpone_count: 0,
      original_do_date: null,
    });
  });

  it("restores null when the task previously had no do_date", () => {
    const task = makeTask({ do_date: null });
    const snappedDate = new Date(2026, 11, 3, 14, 0, 0, 0);
    const updateTask = vi.fn();
    const { notifyFn, triggerUndo } = createNotifySpy();

    scheduleTaskTimeblock({
      task,
      snappedDate,
      updateTask,
      notifyFn,
    });

    triggerUndo();
    expect(updateTask).toHaveBeenNthCalledWith(2, {
      id: "task-1",
      do_date: null,
      postpone_count: 0,
      original_do_date: null,
    });
  });

  it("restores prior postpone_count and original_do_date on Undo after forward move", () => {
    const task = makeTask({
      do_date: "2026-12-03",
      postpone_count: 1,
      original_do_date: "2026-12-01",
    });
    const snappedDate = new Date(2026, 11, 5, 11, 0, 0, 0);
    const updateTask = vi.fn();
    const { notifyFn, triggerUndo } = createNotifySpy();

    scheduleTaskTimeblock({
      task,
      snappedDate,
      updateTask,
      notifyFn,
    });

    triggerUndo();
    expect(updateTask).toHaveBeenNthCalledWith(2, {
      id: "task-1",
      do_date: "2026-12-03",
      postpone_count: 1,
      original_do_date: "2026-12-01",
    });
  });
});
