import {
  parseISO,
  isToday,
  isTomorrow,
  format,
  isBefore,
  isSameDay,
  startOfDay,
} from "date-fns";
import type { Task } from "@/lib/types/task";
import { categorizeTaskSchedule } from "@/lib/utils/task-metrics";

export const priorityTextClasses: Record<1 | 2 | 3 | 4, string> = {
  1: "text-foreground font-bold",
  2: "text-foreground font-semibold",
  3: "text-foreground/90 font-medium",
  4: "text-muted-foreground",
};

// All priorities share the same high-contrast tokens, kept explicit per key
// for predictability.
export const priorityCheckboxClasses: Record<1 | 2 | 3 | 4, string> = {
  1: "border-foreground/80 data-[state=checked]:bg-foreground data-[state=checked]:border-foreground",
  2: "border-foreground/80 data-[state=checked]:bg-foreground data-[state=checked]:border-foreground",
  3: "border-foreground/80 data-[state=checked]:bg-foreground data-[state=checked]:border-foreground",
  4: "border-foreground/80 data-[state=checked]:bg-foreground data-[state=checked]:border-foreground",
};

export const TASK_TITLE_CREATE_ID = "task-content";
export const TASK_TITLE_EDIT_ID = "task-content-edit";

export function focusTextareaToEnd(
  el: HTMLTextAreaElement | HTMLInputElement | null,
): boolean {
  if (!el) return false;
  el.focus();
  const end = el.value.length;
  el.setSelectionRange(end, end);
  return true;
}

export function formatDueDate(dateString: string): string {
  const date = parseISO(dateString);
  if (isToday(date)) return "Today";
  if (isTomorrow(date)) return "Tomorrow";
  return format(date, "MMM d");
}

export function isOverdue(dateString: string | null | undefined): boolean {
  if (!dateString) return false;
  const date = parseISO(dateString);
  return isBefore(date, startOfDay(new Date())) && !isToday(date);
}

export function isRescheduleNeeded(
  dateString: string | null | undefined,
  isCompleted?: boolean,
  today: Date = new Date(),
): boolean {
  if (!dateString || isCompleted) return false;
  return (
    categorizeTaskSchedule(
      { do_date: dateString, is_completed: isCompleted },
      today,
    ) === "reschedule_needed"
  );
}

export function formatDoDate(
  dateString: string,
  isCompleted?: boolean,
  today: Date = new Date(),
): { text: string; isPlannedToday: boolean; isRescheduleNeeded: boolean } {
  const date = parseISO(dateString);
  if (isNaN(date.getTime())) {
    return {
      text: dateString,
      isPlannedToday: false,
      isRescheduleNeeded: false,
    };
  }
  const plannedToday = isSameDay(date, today);
  if (plannedToday) {
    return {
      text: "Planned Today",
      isPlannedToday: true,
      isRescheduleNeeded: false,
    };
  }
  const rescheduleNeeded = isRescheduleNeeded(dateString, isCompleted, today);
  if (rescheduleNeeded) {
    return {
      text: `Planned for ${format(date, "MMM d")}`,
      isPlannedToday: false,
      isRescheduleNeeded: true,
    };
  }
  return {
    text: format(date, "MMM d"),
    isPlannedToday: false,
    isRescheduleNeeded: false,
  };
}

export type TaskTemporalProminence = "active" | "deferred";

/**
 * Classifies whether an incomplete task belongs to Today's active ink
 * (overdue, due/planned today, needs rescheduling, or evening) or should
 * step down subtly in contrast (future scheduled or unscheduled).
 */
export function getTaskTemporalProminence(
  task: Partial<
    Pick<Task, "do_date" | "due_date" | "is_completed" | "is_evening">
  >,
  today: Date = new Date(),
): TaskTemporalProminence {
  if (task.is_completed) return "active";
  if (task.is_evening) return "active";
  const category = categorizeTaskSchedule(task, today);
  return category === "scheduled" || category === "unscheduled"
    ? "deferred"
    : "active";
}

/**
 * Stable DOM id for a task card, used as the `aria-activedescendant` target
 * on the scroll container that owns keyboard (Vim) navigation.
 */
export function taskDomId(taskId: string): string {
  return `task-item-${taskId}`;
}

import type { TaskFormValues } from "@/lib/types/task-view";

import { resolveTaskDayPart } from "@/lib/utils/day-part";

export type { TaskFormValues };

export function taskToFormValues(task: Task): TaskFormValues {
  const dayPart = resolveTaskDayPart(task);
  return {
    content: task.content ?? "",
    description: task.description || "",
    due_date: task.due_date ?? undefined,
    do_date: task.do_date ?? undefined,
    day_part: dayPart,
    is_evening: dayPart === "evening",
    priority: task.priority,
    project_id: task.project_id ?? undefined,
    recurrence: task.recurrence ?? null,
    reminder_days: task.reminder_days ?? 127,
  };
}

export function defaultTaskFormValues(initial?: {
  content?: string;
  dueDate?: Date | null;
}): TaskFormValues {
  return {
    content: initial?.content || "",
    description: "",
    due_date: initial?.dueDate?.toISOString() ?? undefined,
    do_date: undefined,
    day_part: null,
    is_evening: false,
    priority: 4,
    project_id: undefined,
    recurrence: null,
    reminder_days: 127,
  };
}
