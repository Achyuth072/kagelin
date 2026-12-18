"use client";

import { compareReadable } from "@/lib/crypto/unreadable";
import { projectGroupTitle } from "@/lib/utils/task-dnd";
import { useMemo } from "react";
import {
  compareAsc,
  parseISO,
  isToday,
  isTomorrow,
  startOfDay,
} from "date-fns";
import type { Task, Project } from "@/lib/types/task";
import type { SortOption, GroupOption } from "@/lib/types/sorting";
import type { TaskGroup, TaskPresentation } from "@/lib/types/task-view";
import { categorizeTaskSchedule } from "@/lib/utils/task-metrics";
import { resolveTaskDayPart } from "@/lib/utils/day-part";

export type { TaskGroup, TaskPresentation };
export type ProcessedTasks = TaskPresentation;

interface useTaskViewDataProps {
  tasks: Task[] | undefined;
  sortBy: SortOption;
  groupBy: GroupOption;
  projects?: Project[];
}

// Board view columns: real groups if grouped, else Tasks, non-empty Morning/Afternoon, and This Evening.
// Empty "Tasks" and "This Evening" columns are kept as valid drop targets.
export function getBoardColumns({
  groups,
  active,
  morning = [],
  afternoon = [],
  evening,
}: ProcessedTasks): TaskGroup[] {
  if (groups && groups.length > 0) return groups;
  const columns: TaskGroup[] = [{ title: "Tasks", tasks: active }];
  if (morning.length > 0) {
    columns.push({ title: "Morning", tasks: morning });
  }
  if (afternoon.length > 0) {
    columns.push({ title: "Afternoon", tasks: afternoon });
  }
  columns.push({ title: "This Evening", tasks: evening });
  return columns;
}

export function useTaskViewData({
  tasks,
  sortBy,
  groupBy,
  projects,
}: useTaskViewDataProps): ProcessedTasks {
  return useMemo(() => {
    if (!tasks)
      return {
        active: [],
        morning: [],
        afternoon: [],
        evening: [],
        completed: [],
        groups: null,
      };

    const tasksToProcess = tasks;

    const completed: Task[] = [];
    const active: Task[] = [];
    const morning: Task[] = [];
    const afternoon: Task[] = [];
    const evening: Task[] = [];
    const allActive: Task[] = [];

    // Grouping state
    const groupMap: Record<string, Task[]> = {};
    const groupOrder: string[] = [];

    // 0. Pre-map projects for O(1) lookup in the loop
    const projectsMap = new Map<string, Project>();
    if (projects) {
      for (let i = 0; i < projects.length; i++) {
        projectsMap.set(projects[i].id, projects[i]);
      }
    }

    // Initialize groups if needed
    if (groupBy === "priority") {
      const labels: Record<number, string> = {
        1: "Critical",
        2: "High",
        3: "Medium",
        4: "Low",
      };
      [1, 2, 3, 4].forEach((p) => {
        const key = labels[p as 1 | 2 | 3 | 4];
        groupMap[key] = [];
        groupOrder.push(key);
      });
    } else if (groupBy === "date") {
      groupOrder.push(
        "Overdue",
        "Needs Rescheduling",
        "Today",
        "Tomorrow",
        "Upcoming",
        "No Date",
      );
      groupOrder.forEach((k) => (groupMap[k] = []));
    }

    const today = startOfDay(new Date());

    // Pre-parse dates once in a separate map to avoid O(N log N) parseISO calls during sort
    const dateCache = new Map<string, Date>();
    const getParsedDate = (task: Task) => {
      const dateStr = task.do_date || task.due_date;
      if (!dateStr) return null;
      let date = dateCache.get(dateStr);
      if (!date) {
        date = parseISO(dateStr);
        dateCache.set(dateStr, date);
      }
      return date;
    };

    // Single-pass O(N) loop
    for (let i = 0; i < tasksToProcess.length; i++) {
      const task = tasksToProcess[i];

      const completedAtDate = task.completed_at
        ? parseISO(task.completed_at)
        : null;
      const isCompletedToday =
        task.is_completed && completedAtDate && isToday(completedAtDate);

      if (task.is_completed) {
        if (!isCompletedToday) {
          completed.push(task);
          continue;
        }
      }

      allActive.push(task);
      const dayPart = resolveTaskDayPart(task);
      if (dayPart === "morning") {
        morning.push(task);
      } else if (dayPart === "afternoon") {
        afternoon.push(task);
      } else if (dayPart === "evening") {
        evening.push(task);
      } else {
        active.push(task);
      }

      // Grouping logic in the same pass
      if (groupBy === "priority") {
        const labels: Record<number, string> = {
          1: "Critical",
          2: "High",
          3: "Medium",
          4: "Low",
        };
        const key = labels[task.priority];
        groupMap[key].push(task);
      } else if (groupBy === "date") {
        const category = categorizeTaskSchedule(task, today);
        if (category === "overdue") {
          groupMap["Overdue"].push(task);
        } else if (category === "reschedule_needed") {
          groupMap["Needs Rescheduling"].push(task);
        } else if (category === "planned_today" || category === "due_today") {
          groupMap["Today"].push(task);
        } else {
          const date = getParsedDate(task);
          if (!date) {
            groupMap["No Date"].push(task);
          } else if (isTomorrow(date)) {
            groupMap["Tomorrow"].push(task);
          } else {
            groupMap["Upcoming"].push(task);
          }
        }
      } else if (groupBy === "project") {
        const projectId = task.project_id || "inbox";
        const project = projectsMap.get(projectId);
        const title = projectGroupTitle(project, projectId);

        if (!groupMap[title]) {
          groupMap[title] = [];
          groupOrder.push(title);
        }
        groupMap[title].push(task);
      }
    }

    // Sorting Helper - uses the pre-parsed dates from dateCache indirectly
    const sortFn = (a: Task, b: Task) => {
      if (sortBy === "custom") {
        const diff = a.day_order - b.day_order;
        if (diff !== 0) return diff;
        // Ties (e.g. not-yet-backfilled rows) break newest-first, matching
        // the Supabase fetch order so display doesn't depend on which path
        // fetched the data.
        return b.created_at.localeCompare(a.created_at);
      }

      if (sortBy === "priority") {
        const diff = a.priority - b.priority;
        if (diff !== 0) return diff;
      }

      if (sortBy === "date" || sortBy === undefined) {
        const aDate = getParsedDate(a);
        const bDate = getParsedDate(b);
        if (!aDate && !bDate) return 0;
        if (!aDate) return 1;
        if (!bDate) return -1;
        const diff = compareAsc(aDate, bDate);
        if (diff !== 0) return diff;
      }

      if (sortBy === "alphabetical") {
        return compareReadable(a.content, b.content);
      }

      const aDate = getParsedDate(a);
      const bDate = getParsedDate(b);
      if (!aDate && !bDate) return 0;
      if (!aDate) return 1;
      if (!bDate) return -1;
      return compareAsc(aDate, bDate);
    };

    active.sort(sortFn);
    morning.sort(sortFn);
    afternoon.sort(sortFn);
    evening.sort(sortFn);
    allActive.sort(sortFn);

    // Sort tasks within groups as well
    if (groupBy !== "none") {
      for (const key of groupOrder) {
        groupMap[key].sort(sortFn);
      }
    }

    const finalGroups =
      groupBy === "none"
        ? null
        : groupOrder
            .filter((key) => groupMap[key].length > 0)
            .map((key) => ({ title: key, tasks: groupMap[key] }));

    return {
      active,
      morning,
      afternoon,
      evening,
      completed,
      groups: finalGroups,
    };
  }, [tasks, sortBy, groupBy, projects]);
}
