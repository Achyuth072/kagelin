import { format, parseISO, isSameDay } from "date-fns";
import type { Task } from "@/lib/types/task";
import { categorizeTaskSchedule } from "@/lib/utils/task-metrics";

function extractTaskTime(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;

  // Untimed date-only ISO strings (YYYY-MM-DD) do not contain a time portion.
  if (!dateStr.includes("T") && !dateStr.includes(" ")) {
    return null;
  }

  // Treat midnight (00:00) as an untimed date placeholder so false times aren't exported.
  const timeMatch = dateStr.match(/[T\s](\d{2}):(\d{2})/);
  if (timeMatch) {
    const hours = parseInt(timeMatch[1], 10);
    const minutes = parseInt(timeMatch[2], 10);
    if (hours === 0 && minutes === 0) {
      return null;
    }
  }

  const parsed = parseISO(dateStr);
  if (isNaN(parsed.getTime())) return null;

  return format(parsed, "h:mm a");
}

function formatTaskItem(task: Task, isCompleted: boolean): string {
  const checkbox = isCompleted ? "- [x]" : "- [ ]";
  const title = task.content?.trim() || "Untitled task";

  const priorityLabel =
    task.priority >= 1 && task.priority < 4 ? `P${task.priority}` : null;

  const timeStr =
    extractTaskTime(task.do_date) ?? extractTaskTime(task.due_date);

  const metaParts: string[] = [];
  if (priorityLabel) metaParts.push(priorityLabel);
  if (timeStr) metaParts.push(timeStr);

  const meta = metaParts.length > 0 ? ` (${metaParts.join(" · ")})` : "";
  return `${checkbox} ${title}${meta}`;
}

export function formatTodayAsMarkdown(
  tasks: Task[],
  now: Date = new Date(),
): string {
  const dateHeading = format(now, "EEE, MMM d");
  const focusTasks: Task[] = [];
  const overdueTasks: Task[] = [];
  const completedTasks: Task[] = [];

  for (const task of tasks) {
    if (task.is_completed) {
      if (!task.completed_at) {
        completedTasks.push(task);
      } else {
        const completedDate = parseISO(task.completed_at);
        if (!isNaN(completedDate.getTime()) && isSameDay(completedDate, now)) {
          completedTasks.push(task);
        }
      }
      continue;
    }

    const category = categorizeTaskSchedule(task, now);
    if (category === "planned_today" || category === "due_today") {
      focusTasks.push(task);
    } else if (category === "overdue") {
      overdueTasks.push(task);
    }
  }

  const sections: string[] = [];

  if (focusTasks.length > 0) {
    sections.push(
      `## Focus\n${focusTasks.map((t) => formatTaskItem(t, false)).join("\n")}`,
    );
  }

  if (overdueTasks.length > 0) {
    sections.push(
      `## Overdue\n${overdueTasks.map((t) => formatTaskItem(t, false)).join("\n")}`,
    );
  }

  if (completedTasks.length > 0) {
    sections.push(
      `## Completed\n${completedTasks.map((t) => formatTaskItem(t, true)).join("\n")}`,
    );
  }

  if (sections.length === 0) {
    return `# Today — ${dateHeading}\n\n_No tasks scheduled._`;
  }

  return `# Today — ${dateHeading}\n\n${sections.join("\n\n")}`;
}

export async function copyTodayAsMarkdown(
  tasks: Task[],
  now: Date = new Date(),
): Promise<boolean> {
  try {
    const markdown = formatTodayAsMarkdown(tasks, now);
    await navigator.clipboard.writeText(markdown);
    return true;
  } catch {
    return false;
  }
}
