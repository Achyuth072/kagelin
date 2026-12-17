import { format } from "date-fns";
import { HOUR_HEIGHT } from "@/lib/calendar/grid-constants";
import type { Task, UpdateTaskInput } from "@/lib/types/task";

const SNAP_INTERVAL_MINUTES = 15;
const MAX_SNAPPED_MINUTES = 23 * 60 + 45;

export interface TimeblockNotifyOptions {
  action?: {
    label: string;
    onClick: () => void;
  };
}

export type TimeblockNotifyFn = (
  message: string,
  opts?: TimeblockNotifyOptions,
) => unknown;

export type TimeblockUpdateTaskFn = (input: UpdateTaskInput) => unknown;

/**
 * Converts a vertical pixel offset inside a 24-hour day column into a local
 * Date on `columnDate`, snapped to the nearest 15-minute increment and clamped
 * to [00:00, 23:45] of that day.
 */
export function computeSnappedDropDate(
  columnDate: Date,
  offsetY: number,
  hourHeight: number = HOUR_HEIGHT,
): Date {
  const safeHourHeight = hourHeight > 0 ? hourHeight : HOUR_HEIGHT;
  const rawMinutes = (offsetY / safeHourHeight) * 60;
  const snappedMinutes =
    Math.round(rawMinutes / SNAP_INTERVAL_MINUTES) * SNAP_INTERVAL_MINUTES;
  const clampedMinutes = Math.min(
    MAX_SNAPPED_MINUTES,
    Math.max(0, snappedMinutes),
  );

  const hours = Math.floor(clampedMinutes / 60);
  const minutes = clampedMinutes % 60;

  return new Date(
    columnDate.getFullYear(),
    columnDate.getMonth(),
    columnDate.getDate(),
    hours,
    minutes,
    0,
    0,
  );
}

export interface ScheduleTaskTimeblockParams {
  task: Pick<
    Task,
    "id" | "content" | "do_date" | "postpone_count" | "original_do_date"
  >;
  snappedDate: Date;
  updateTask: TimeblockUpdateTaskFn;
  notifyFn: TimeblockNotifyFn;
  formatTime?: (date: Date) => string;
}

/**
 * Writes `snappedDate` to the task's `do_date` (leaving `due_date` untouched)
 * and surfaces an Undo toast that restores the exact prior `do_date` and
 * postponement metadata.
 */
export function scheduleTaskTimeblock({
  task,
  snappedDate,
  updateTask,
  notifyFn,
  formatTime = (date) => format(date, "h:mm a"),
}: ScheduleTaskTimeblockParams): void {
  const previousDoDate = task.do_date ?? null;
  const previousPostponeCount = task.postpone_count ?? 0;
  const previousOriginalDoDate = task.original_do_date ?? null;
  const label = task.content?.trim() || "Untitled task";

  updateTask({
    id: task.id,
    do_date: snappedDate.toISOString(),
  });

  notifyFn(`Scheduled "${label}" for ${formatTime(snappedDate)}`, {
    action: {
      label: "Undo",
      onClick: () => {
        updateTask({
          id: task.id,
          do_date: previousDoDate,
          postpone_count: previousPostponeCount,
          original_do_date: previousOriginalDoDate,
        });
      },
    },
  });
}
