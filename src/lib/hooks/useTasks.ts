"use client";

import { parseISO } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { getDataAdapter, type TaskListFilter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import type { Task, SubtaskSummary } from "@/lib/types/task";

interface UseTasksOptions {
  projectId?: string | null;
  showCompleted?: boolean;
  filter?: TaskListFilter;
  enabled?: boolean;
}

export function useTasks(options: UseTasksOptions = {}) {
  const { projectId, showCompleted = false, filter, enabled = true } = options;
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["tasks", { projectId, showCompleted, filter, isGuestMode }],
    staleTime: 60000,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    enabled,
    queryFn: async (): Promise<Task[]> => {
      if (isGuestMode) {
        let tasks = mockStore.getTasks();

        if (filter === "today") {
          const today = new Date();
          today.setHours(23, 59, 59, 999);
          tasks = tasks.filter(
            (t) =>
              (t.do_date && parseISO(t.do_date) <= today) ||
              (t.due_date && parseISO(t.due_date) <= today),
          );
        } else if (filter === "p1") {
          tasks = tasks.filter((t) => t.priority === 1);
        }

        if (projectId === "inbox") {
          tasks = tasks.filter((t) => !t.project_id);
        } else if (projectId === "all") {
          const archivedProjectIds = new Set(
            mockStore
              .getProjects()
              .filter((p) => p.is_archived)
              .map((p) => p.id),
          );
          tasks = tasks.filter(
            (t) => !t.project_id || !archivedProjectIds.has(t.project_id),
          );
        } else if (projectId) {
          tasks = tasks.filter((t) => t.project_id === projectId);
        }

        if (!showCompleted) {
          tasks = tasks.filter((t) => {
            if (!t.is_completed) return true;
            if (!t.completed_at) return false;
            const completedDate = new Date(t.completed_at);
            const today = new Date();
            return (
              completedDate.getDate() === today.getDate() &&
              completedDate.getMonth() === today.getMonth() &&
              completedDate.getFullYear() === today.getFullYear()
            );
          });
        }

        const allTasks = mockStore.getTasks();
        const subtasksByParent = new Map<string, SubtaskSummary[]>();
        for (const t of allTasks) {
          if (t.parent_id) {
            const list = subtasksByParent.get(t.parent_id) || [];
            list.push({ id: t.id, is_completed: t.is_completed });
            subtasksByParent.set(t.parent_id, list);
          }
        }

        // Tie-break matches the Supabase query below (newest first) for consistent ordering.
        tasks = tasks
          .filter((t) => !t.parent_id)
          .sort((a, b) => {
            const diff = a.day_order - b.day_order;
            if (diff !== 0) return diff;
            return b.created_at.localeCompare(a.created_at);
          })
          .map((t) => ({
            ...t,
            subtasks: subtasksByParent.get(t.id) || [],
          }));

        return tasks;
      }

      const adapter = getDataAdapter();

      const tasksPromise = adapter.tasks.listTasks({
        projectId,
        filter,
        showCompleted,
        includeSubtasks: false,
      });

      const stepsPromise = adapter.tasks.listSubtaskSummaries();

      const [rawTasks, steps] = await Promise.all([tasksPromise, stepsPromise]);

      let tasks = rawTasks;
      if (projectId === "all" || !projectId) {
        tasks = tasks.filter((t) => !t.projects?.is_archived);
      }

      const stepsByParent = new Map<string, SubtaskSummary[]>();
      for (const step of steps) {
        const list = stepsByParent.get(step.parent_id) || [];
        list.push({ id: step.id, is_completed: step.is_completed });
        stepsByParent.set(step.parent_id, list);
      }

      return tasks.map((t) => ({
        ...t,
        subtasks: stepsByParent.get(t.id) || [],
      }));
    },
    placeholderData: (previousData) => previousData,
  });
}

export function useTask(taskId: string | null) {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["task", taskId, isGuestMode],
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    queryFn: async (): Promise<Task | null> => {
      if (!taskId) return null;

      if (isGuestMode) {
        return mockStore.getTask(taskId);
      }

      const data = await getDataAdapter().tasks.getTask(taskId);
      if (!data) {
        throw new Error("Task not found");
      }
      return data;
    },
    enabled: !!taskId,
  });
}

/**
 * All Occurrences (Task rows) sharing one recurring_series_id, for Task
 * Insights. Unlike useTasks(), this is unfiltered by completion/date so the
 * full history feeds the streak/on-time/heatmap math.
 */
export function useTaskSeries(seriesId: string | null) {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["task-series", seriesId, isGuestMode],
    staleTime: 60000,
    queryFn: async (): Promise<Task[]> => {
      if (!seriesId) return [];

      if (isGuestMode) {
        return mockStore
          .getTasks()
          .filter((t) => t.recurring_series_id === seriesId);
      }

      return getDataAdapter().tasks.listTasks({ seriesId });
    },
    enabled: !!seriesId,
  });
}

export function useInboxProject() {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["inbox-project", isGuestMode],
    queryFn: async () => {
      if (isGuestMode) {
        return mockStore.getProjects().find((p) => p.is_inbox) || null;
      }
      return getDataAdapter().tasks.getInboxProject();
    },
  });
}
