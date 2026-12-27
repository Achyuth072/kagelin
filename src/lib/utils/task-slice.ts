import { parseISO } from "date-fns";
import type { Task } from "@/lib/types/task";

export interface TaskSliceParams {
  projectId?: string | null;
  showCompleted?: boolean;
  filter?: string;
  isGuestMode?: boolean;
}

export function taskMatchesSlice(
  task: Task,
  params?: TaskSliceParams,
): boolean {
  if (!params) return true;

  if (params.showCompleted === false && task.is_completed) {
    if (!task.completed_at) return false;
    const completedDate = new Date(task.completed_at);
    const today = new Date();
    const isToday =
      completedDate.getDate() === today.getDate() &&
      completedDate.getMonth() === today.getMonth() &&
      completedDate.getFullYear() === today.getFullYear();
    if (!isToday) return false;
  }

  if (params.projectId === "inbox") {
    if (task.project_id) return false;
  } else if (params.projectId && params.projectId !== "all") {
    if (task.project_id !== params.projectId) return false;
  }

  if (params.filter === "p1") {
    if (task.priority !== 1) return false;
  } else if (params.filter === "today") {
    if (!task.due_date && !task.do_date) return false;
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    const hasDoToday = task.do_date && parseISO(task.do_date) <= todayEnd;
    const hasDueToday = task.due_date && parseISO(task.due_date) <= todayEnd;
    if (!hasDoToday && !hasDueToday) return false;
  }

  return true;
}
