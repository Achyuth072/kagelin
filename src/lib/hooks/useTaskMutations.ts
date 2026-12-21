"use client";

import type { TaskPlacement } from "@/lib/utils/task-dnd";
import {
  useMutation,
  useQueryClient,
  QueryClient,
} from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import type { Task, CreateTaskInput } from "@/lib/types/task";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { handleMutationError } from "@/lib/utils/mutation-error";
import { findCachedEntityVersion } from "@/lib/query-mutation-cache";
import { notify } from "@/lib/notify";

import { taskMutations } from "@/lib/mutations/task";
import { mockStore } from "@/lib/mock/mock-store";
import { useUiStore } from "@/lib/store/uiStore";
import { trackTelemetry } from "@/lib/telemetry/client";
import { markFirstAction } from "@/lib/telemetry/store";
import { applyReadableUpdate, requireReadable } from "@/lib/crypto/unreadable";
import {
  resolvePostponementPatch,
  shouldTriggerThreeStrike,
} from "@/lib/utils/postpone";
import { resolveTaskDayPart, syncDayPartWrite } from "@/lib/utils/day-part";
import {
  getActiveTodayTaskCount,
  getTodayLimitWarningMessage,
  isTaskPlannedOrDueToday,
} from "@/lib/utils/dayContext";
import { startOfDay } from "date-fns";
import {
  capturePreviousFields,
  type RollbackDescriptor,
} from "@/lib/sync/mutation-rollback";

// Matches the Undo toast duration — keyboard undo shouldn't outlive it.
const UNDO_TOAST_DURATION_MS = 5000;

function invalidateTaskCaches(queryClient: QueryClient): void {
  void Promise.all([
    queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    // useTask / useActiveTask copies; ["tasks"] does not prefix-match "task".
    queryClient.invalidateQueries({ queryKey: ["task"] }),
    queryClient.invalidateQueries({ queryKey: ["subtasks"] }),
    queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] }),
    queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] }),
    queryClient.invalidateQueries({ queryKey: ["goal-progress"] }),
    queryClient.invalidateQueries({ queryKey: ["heatmap-data"] }),
    queryClient.invalidateQueries({ queryKey: ["focus-tasks"] }),
    // Task Insights panel reads occurrences via ["task-series", …].
    queryClient.invalidateQueries({ queryKey: ["task-series"] }),
  ]);
}

type TasksSnapshot = {
  tasks: [readonly unknown[], Task[] | undefined][];
  subtasks: [readonly unknown[], Task[] | undefined][];
  singleTasks: [readonly unknown[], Task | null | undefined][];
};

async function prepareTasksSnapshot(
  queryClient: QueryClient,
): Promise<TasksSnapshot> {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: ["tasks"] }),
    queryClient.cancelQueries({ queryKey: ["subtasks"] }),
    queryClient.cancelQueries({ queryKey: ["task"] }),
  ]);

  return {
    tasks: queryClient.getQueriesData<Task[]>({ queryKey: ["tasks"] }),
    subtasks: queryClient.getQueriesData<Task[]>({ queryKey: ["subtasks"] }),
    singleTasks: queryClient.getQueriesData<Task | null>({
      queryKey: ["task"],
    }),
  };
}

function rollbackTasksSnapshot(
  queryClient: QueryClient,
  snapshot?: TasksSnapshot,
  err?: unknown,
) {
  if (snapshot) {
    snapshot.tasks.forEach(([key, data]) =>
      queryClient.setQueryData(key, data),
    );
    snapshot.subtasks.forEach(([key, data]) =>
      queryClient.setQueryData(key, data),
    );
    snapshot.singleTasks.forEach(([key, data]) =>
      queryClient.setQueryData(key, data),
    );
  }
  if (err) handleMutationError(err);
}

import { taskMatchesSlice, type TaskSliceParams } from "@/lib/utils/task-slice";

export { taskMatchesSlice, type TaskSliceParams };

function applyOptimisticTaskInsert(
  queryClient: QueryClient,
  snapshot: TasksSnapshot,
  task: Task,
): void {
  if (task.parent_id) {
    snapshot.tasks.forEach(([key]) => {
      queryClient.setQueryData<Task[]>(key, (old) =>
        old?.map((parent) =>
          parent.id === task.parent_id
            ? {
                ...parent,
                subtasks: [
                  ...(parent.subtasks || []),
                  { id: task.id, is_completed: task.is_completed },
                ],
              }
            : parent,
        ),
      );
    });

    snapshot.subtasks.forEach(([key]) => {
      if (key[1] === task.parent_id) {
        queryClient.setQueryData<Task[]>(key, (old) => [...(old ?? []), task]);
      }
    });
  } else {
    snapshot.tasks.forEach(([key]) => {
      const params = key[1] as TaskSliceParams | undefined;
      if (taskMatchesSlice(task, params)) {
        queryClient.setQueryData<Task[]>(key, (old) => [task, ...(old ?? [])]);
      }
    });
  }
}

function reconcileTempTaskId(
  queryClient: QueryClient,
  tempId: string | undefined,
  serverTask: Task | null | undefined,
): void {
  if (!tempId || !serverTask?.id || serverTask.id === tempId) {
    return;
  }

  queryClient.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) =>
    old?.map((task) => {
      if (task.id === tempId) {
        return { ...serverTask, subtasks: task.subtasks || [] };
      }
      if (task.subtasks?.some((st) => st.id === tempId)) {
        return {
          ...task,
          subtasks: task.subtasks.map((st) =>
            st.id === tempId
              ? { id: serverTask.id, is_completed: st.is_completed }
              : st,
          ),
        };
      }
      return task;
    }),
  );

  queryClient.setQueriesData<Task[]>({ queryKey: ["subtasks"] }, (old) =>
    old?.map((task) => (task.id === tempId ? serverTask : task)),
  );
}

function findTaskInSnapshot(
  snapshot: TasksSnapshot,
  id: string,
): Task | undefined {
  for (const [, data] of [...snapshot.tasks, ...snapshot.subtasks]) {
    const found = data?.find((task) => task.id === id);
    if (found) return found;
  }
  return (
    snapshot.singleTasks.find(([, task]) => task?.id === id)?.[1] ?? undefined
  );
}

function findCachedTaskVersion(
  snapshot: TasksSnapshot,
  id: string,
): number | undefined {
  let maxVersion = findCachedEntityVersion(
    [...snapshot.tasks, ...snapshot.subtasks],
    id,
  );
  for (const [, task] of snapshot.singleTasks) {
    if (task?.id === id && typeof task.version === "number") {
      if (maxVersion === undefined || task.version > maxVersion) {
        maxVersion = task.version;
      }
    }
  }
  return maxVersion;
}

function writeServerTaskToCache(
  queryClient: QueryClient,
  serverTask: Task | undefined,
): void {
  if (!serverTask) return;

  queryClient.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) =>
    old?.map((task) => {
      if (task.id === serverTask.id) {
        return {
          ...serverTask,
          subtasks: serverTask.subtasks ?? task.subtasks,
        };
      }
      if (
        serverTask.parent_id === task.id &&
        task.subtasks?.some((st) => st.id === serverTask.id)
      ) {
        return {
          ...task,
          subtasks: task.subtasks.map((st) =>
            st.id === serverTask.id
              ? { id: serverTask.id, is_completed: serverTask.is_completed }
              : st,
          ),
        };
      }
      return task;
    }),
  );

  queryClient.setQueriesData<Task[]>({ queryKey: ["subtasks"] }, (old) =>
    old?.map((task) => (task.id === serverTask.id ? serverTask : task)),
  );

  queryClient.setQueriesData<Task | null>({ queryKey: ["task"] }, (old) =>
    old && old.id === serverTask.id
      ? { ...serverTask, subtasks: serverTask.subtasks ?? old.subtasks }
      : old,
  );
}

function collectUniqueTasks(snapshot: TasksSnapshot): Task[] {
  const byId = new Map<string, Task>();
  for (const [, list] of snapshot.tasks) {
    if (!list) continue;
    for (const task of list) {
      byId.set(task.id, task);
    }
  }
  return Array.from(byId.values());
}

function buildOptimisticTask(
  newTask: CreateTaskInput,
  clientId: string,
  isGuestMode: boolean,
  now: string,
  defaultDayOrder = 0,
): Task {
  return {
    id: clientId,
    user_id: isGuestMode ? "guest" : "",
    project_id: newTask.project_id || null,
    parent_id: newTask.parent_id || null,
    content: newTask.content,
    description: newTask.description || null,
    priority: newTask.priority || 4,
    due_date: newTask.due_date || null,
    do_date: newTask.do_date || null,
    postpone_count: newTask.postpone_count ?? 0,
    original_do_date: newTask.original_do_date ?? null,
    ...(() => {
      const synced = syncDayPartWrite({
        day_part: newTask.day_part,
        is_evening: newTask.is_evening ?? false,
      });
      return {
        day_part: synced.day_part ?? null,
        is_evening: synced.is_evening ?? false,
      };
    })(),
    is_completed: newTask.is_completed ?? false,
    completed_at: newTask.completed_at ?? null,
    day_order: newTask.day_order ?? defaultDayOrder,
    recurrence: newTask.recurrence ?? null,
    recurring_series_id: null,
    reminder_days: newTask.reminder_days ?? 127,
    google_event_id: null,
    google_etag: null,
    version: 1,
    created_at: now,
    updated_at: now,
    subtasks: [],
  };
}

export function useCreateTask() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["createTask"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.create,
    onMutate: async (newTask) => {
      const snapshot = await prepareTasksSnapshot(queryClient);

      const clientId =
        (newTask as CreateTaskInput & { _clientId?: string })._clientId ||
        crypto.randomUUID();
      (newTask as CreateTaskInput & { _clientId?: string })._clientId =
        clientId;

      const now = new Date().toISOString();
      const nowDate = new Date(now);
      const beforeTodayCount = getActiveTodayTaskCount(
        collectUniqueTasks(snapshot),
        nowDate,
      );
      const optimisticTask = buildOptimisticTask(
        newTask,
        clientId,
        isGuestMode,
        now,
      );

      applyOptimisticTaskInsert(queryClient, snapshot, optimisticTask);

      const todayLimit = useUiStore.getState().todayLimit;
      if (
        todayLimit > 0 &&
        !optimisticTask.is_completed &&
        !optimisticTask.parent_id &&
        isTaskPlannedOrDueToday(optimisticTask, startOfDay(nowDate))
      ) {
        const warning = getTodayLimitWarningMessage({
          beforeCount: beforeTodayCount,
          afterCount: beforeTodayCount + 1,
          todayLimit,
        });
        if (warning) {
          notify.warning(warning, { id: "today-limit-warning" });
        }
      }

      return {
        rollback: {
          kind: "createTask",
          clientId,
          parentId: newTask.parent_id ?? null,
        } satisfies RollbackDescriptor,
        clientId,
        tempId: clientId,
      };
    },
    onSuccess: (createdTask, _variables, context) => {
      markFirstAction();
      trackTelemetry("task_action", { action: "created" });

      reconcileTempTaskId(queryClient, context?.clientId, createdTask);
    },
    onSettled: (_data, _error, variables) => {
      invalidateTaskCaches(queryClient);
      if (variables.parent_id) {
        queryClient.invalidateQueries({
          queryKey: ["subtasks", variables.parent_id],
        });
      }
    },
  });
}

export function useCreateTasks() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["createTasks"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.createMany,
    onMutate: async (newTasks) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const now = new Date().toISOString();
      const clientIds: string[] = [];
      const items: Array<{ clientId: string; parentId: string | null }> = [];

      newTasks.forEach((newTask, index) => {
        const taskWithId = newTask as CreateTaskInput & { _clientId?: string };
        const clientId = taskWithId._clientId || crypto.randomUUID();
        taskWithId._clientId = clientId;
        clientIds.push(clientId);
        items.push({ clientId, parentId: newTask.parent_id ?? null });

        const optimisticTask = buildOptimisticTask(
          newTask,
          clientId,
          isGuestMode,
          now,
          index,
        );

        applyOptimisticTaskInsert(queryClient, snapshot, optimisticTask);
      });

      return {
        rollback: {
          kind: "createTasks",
          items,
        } satisfies RollbackDescriptor,
        clientIds,
      };
    },
    onSuccess: (createdTasks, _variables, context) => {
      markFirstAction();
      trackTelemetry("task_action", { action: "created" });

      context?.clientIds.forEach((clientId, index) => {
        reconcileTempTaskId(queryClient, clientId, createdTasks[index]);
      });
    },
    onSettled: (_data, _error, variables) => {
      invalidateTaskCaches(queryClient);
      const parentIds = new Set(
        variables
          .map((v) => v.parent_id)
          .filter((id): id is string => Boolean(id)),
      );
      parentIds.forEach((parentId) => {
        queryClient.invalidateQueries({
          queryKey: ["subtasks", parentId],
        });
      });
    },
  });
}

export function useToggleTask() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["toggleTask"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.toggle,
    onMutate: async (variables: {
      id: string;
      is_completed: boolean;
      expectedVersion?: number;
    }) => {
      const { id, is_completed } = variables;
      const snapshot = await prepareTasksSnapshot(queryClient);
      if (variables.expectedVersion === undefined) {
        const cachedVersion = findCachedTaskVersion(snapshot, id);
        if (cachedVersion !== undefined) {
          variables.expectedVersion = cachedVersion;
        }
      }
      const existing = findTaskInSnapshot(snapshot, id);
      const previousFields: Partial<Task> = existing
        ? {
            is_completed: existing.is_completed,
            completed_at: existing.completed_at,
          }
        : { is_completed: !is_completed, completed_at: null };
      const completed_at = is_completed ? new Date().toISOString() : null;

      const patch = (old: Task[] | undefined) =>
        old?.map((task) => {
          if (task.id === id) {
            return {
              ...task,
              is_completed,
              completed_at,
            };
          }
          if (task.subtasks?.some((st) => st.id === id)) {
            return {
              ...task,
              subtasks: task.subtasks.map((st) =>
                st.id === id ? { ...st, is_completed } : st,
              ),
            };
          }
          return task;
        });

      for (const [key] of [...snapshot.tasks, ...snapshot.subtasks]) {
        queryClient.setQueryData<Task[]>(key, patch);
      }

      for (const [key] of snapshot.singleTasks) {
        queryClient.setQueryData<Task | null>(key, (old) =>
          old && old.id === id
            ? {
                ...old,
                is_completed,
                completed_at,
              }
            : old,
        );
      }

      return {
        rollback: {
          kind: "patchTask",
          id,
          parentId: existing?.parent_id ?? null,
          previousFields,
        } satisfies RollbackDescriptor,
      };
    },
    onSuccess: (data, variables) => {
      writeServerTaskToCache(queryClient, data?.task);
      markFirstAction();

      // Guests get a year of pre-seeded demo tasks; interacting with them
      // shouldn't inflate the "Engagement & Throughput" telemetry KPI.
      if (isGuestMode && mockStore.isSeedId(variables.id)) return;

      if (variables.is_completed) {
        trackTelemetry("task_action", { action: "completed" });
      }
    },
    onSettled: () => {
      invalidateTaskCaches(queryClient);
    },
  });
}

export function useUpdateTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["updateTask"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.update,
    onMutate: async (updates) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      if (updates.expectedVersion === undefined) {
        const cachedVersion = findCachedTaskVersion(snapshot, updates.id);
        if (cachedVersion !== undefined) {
          updates.expectedVersion = cachedVersion;
        }
      }
      const { id, expectedVersion: _expectedVersion, ...rawRest } = updates;
      const existing = findTaskInSnapshot(snapshot, id);
      const rest = syncDayPartWrite(
        rawRest,
        existing ? resolveTaskDayPart(existing) : undefined,
      );
      const completionPatch =
        rest.is_completed !== undefined && rest.completed_at === undefined
          ? {
              completed_at: rest.is_completed ? new Date().toISOString() : null,
            }
          : null;
      const postponePatch = resolvePostponementPatch(existing, rest);
      const optimisticRest = {
        ...rest,
        ...(completionPatch ?? {}),
        ...(postponePatch ?? {}),
      };
      const previousFields = capturePreviousFields(existing, optimisticRest);
      const nowDate = new Date();
      const todayStart = startOfDay(nowDate);
      const beforeTodayCount = getActiveTodayTaskCount(
        collectUniqueTasks(snapshot),
        nowDate,
      );
      const wasActiveToday = Boolean(
        existing &&
        !existing.is_completed &&
        !existing.parent_id &&
        isTaskPlannedOrDueToday(existing, todayStart),
      );
      const updatedCandidate = existing
        ? applyReadableUpdate(existing, optimisticRest)
        : null;
      const isActiveToday = Boolean(
        updatedCandidate &&
        !updatedCandidate.is_completed &&
        !updatedCandidate.parent_id &&
        isTaskPlannedOrDueToday(updatedCandidate, todayStart),
      );

      snapshot.tasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old?.map((task) => {
            if (task.id === id)
              return applyReadableUpdate(task, optimisticRest);
            if (task.subtasks?.some((st) => st.id === id)) {
              return {
                ...task,
                subtasks: task.subtasks.map((st) =>
                  st.id === id
                    ? {
                        ...st,
                        ...(optimisticRest.is_completed !== undefined
                          ? { is_completed: optimisticRest.is_completed }
                          : {}),
                      }
                    : st,
                ),
              };
            }
            return task;
          }),
        );
      });

      snapshot.subtasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old?.map((task) =>
            task.id === id ? applyReadableUpdate(task, optimisticRest) : task,
          ),
        );
      });

      snapshot.singleTasks.forEach(([key]) => {
        queryClient.setQueryData<Task | null>(key, (old) =>
          old && old.id === id ? applyReadableUpdate(old, optimisticRest) : old,
        );
      });

      if (!wasActiveToday && isActiveToday) {
        const warning = getTodayLimitWarningMessage({
          beforeCount: beforeTodayCount,
          afterCount: beforeTodayCount + 1,
          todayLimit: useUiStore.getState().todayLimit,
        });
        if (warning) {
          notify.warning(warning, { id: "today-limit-warning" });
        }
      }

      if (
        postponePatch &&
        shouldTriggerThreeStrike(postponePatch.postpone_count) &&
        !useUiStore.getState().dayCutOpen
      ) {
        useUiStore.getState().openThreeStrikePrompt({
          taskId: id,
          postponeCount: postponePatch.postpone_count,
          originalDoDate: postponePatch.original_do_date,
        });
      }

      return {
        rollback: {
          kind: "patchTask",
          id,
          parentId: existing?.parent_id ?? null,
          previousFields,
        } satisfies RollbackDescriptor,
      };
    },
    onSuccess: (updatedTask) => {
      writeServerTaskToCache(queryClient, updatedTask);
    },
    onSettled: () => {
      invalidateTaskCaches(queryClient);
    },
  });
}

export function useDeleteTask() {
  const queryClient = useQueryClient();
  const { trigger } = useHaptic();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["deleteTask"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.delete,
    onMutate: async (id) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const deletedTask = findTaskInSnapshot(snapshot, id);
      const subtasksMap = new Map<string, Task>();
      for (const [, list] of queryClient.getQueriesData<Task[]>({
        queryKey: ["subtasks", id],
      })) {
        for (const st of list ?? []) {
          if (!subtasksMap.has(st.id)) subtasksMap.set(st.id, st);
        }
      }
      const subtasks = Array.from(subtasksMap.values());

      snapshot.tasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old
            ?.filter((task) => task.id !== id)
            .map((task) =>
              task.subtasks?.some((st) => st.id === id)
                ? {
                    ...task,
                    subtasks: task.subtasks.filter((st) => st.id !== id),
                  }
                : task,
            ),
        );
      });

      snapshot.subtasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old?.filter((task) => task.id !== id),
        );
      });

      snapshot.singleTasks.forEach(([key]) => {
        queryClient.setQueryData<Task | null>(key, (old) =>
          old && old.id === id ? null : old,
        );
      });

      // Cascades at the DB level — clear cached subtasks now, not orphaned later.
      for (const [queryKey] of queryClient.getQueriesData<Task[]>({
        queryKey: ["subtasks", id],
      })) {
        queryClient.setQueryData<Task[]>(queryKey, []);
      }

      return deletedTask
        ? {
            rollback: {
              kind: "deleteTask",
              task: deletedTask,
              subtasks,
            } satisfies RollbackDescriptor,
          }
        : {};
    },
    // Uses the delete's cascaded subtasks, not onMutate's cache (may be
    // empty); confirmed first so Undo isn't offered for a delete that never landed.
    onSuccess: (deletedSubtasks, _id, context) => {
      const deletedTask =
        context?.rollback?.kind === "deleteTask"
          ? context.rollback.task
          : undefined;
      if (!deletedTask) return;

      const taskToRestore = { ...deletedTask };
      const subtasksToRestore = deletedSubtasks;

      trigger("success");

      const undoAction = async () => {
        useUiStore.getState().setLastUndoAction(null);
        if (isGuestMode) {
          mockStore.addTask({
            ...taskToRestore,
            content: requireReadable(taskToRestore.content),
          });
          queryClient.invalidateQueries({ queryKey: ["tasks"] });
          if (taskToRestore.parent_id) {
            queryClient.invalidateQueries({
              queryKey: ["subtasks", taskToRestore.parent_id],
            });
          }
          trigger("success");
          notify(taskToRestore.parent_id ? "Step restored" : "Task restored");
          return;
        }

        // Hard delete, so undo re-inserts rather than updates.
        try {
          const leftOut = await taskMutations.restore(
            taskToRestore,
            subtasksToRestore,
          );
          trigger("success");
          notify(
            leftOut === 0
              ? taskToRestore.parent_id
                ? "Step restored"
                : "Task restored"
              : `${taskToRestore.parent_id ? "Step" : "Task"} restored. ${leftOut === 1 ? "1 subtask" : `${leftOut} subtasks`} that can't be read stayed deleted.`,
          );
        } catch (err) {
          console.error("Failed to restore task:", err);
          trigger("thud");
          notify.error(
            taskToRestore.parent_id
              ? "Failed to restore step"
              : "Failed to restore task",
          );
        }
        queryClient.invalidateQueries({ queryKey: ["tasks"] });
        queryClient.invalidateQueries({
          queryKey: ["subtasks", taskToRestore.parent_id || taskToRestore.id],
        });
      };

      useUiStore.getState().setLastUndoAction(undoAction);
      // Reference-equality guard: no-op if already run or replaced by a later delete.
      setTimeout(() => {
        if (useUiStore.getState().lastUndoAction === undoAction) {
          useUiStore.getState().setLastUndoAction(null);
        }
      }, UNDO_TOAST_DURATION_MS);

      // Dropped, not folded into the title — task content is unbounded user text (ADR 0008).
      notify(taskToRestore.parent_id ? "Step deleted" : "Task deleted", {
        duration: UNDO_TOAST_DURATION_MS,
        action: {
          label: "Undo",
          onClick: undoAction,
        },
      });
    },
    onSettled: () => {
      invalidateTaskCaches(queryClient);
    },
  });
}

export function useReorderTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["reorderTasks"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.reorder,
    onMutate: async (pairs: { id: string; day_order: number }[]) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const previousOrders: Array<{ id: string; day_order: number }> = [];
      for (const pair of pairs) {
        const existing = findTaskInSnapshot(snapshot, pair.id);
        if (existing) {
          previousOrders.push({
            id: pair.id,
            day_order: existing.day_order ?? 0,
          });
        }
      }

      const pairById = new Map(pairs.map((p) => [p.id, p.day_order]));
      const applyDayOrders = (tasks: Task[] | undefined) =>
        tasks?.map((task) => {
          const newOrder = pairById.get(task.id);
          return newOrder === undefined || task.day_order === newOrder
            ? task
            : { ...task, day_order: newOrder };
        });

      for (const [queryKey] of snapshot.tasks) {
        queryClient.setQueryData<Task[]>(queryKey, (old) =>
          applyDayOrders(old),
        );
      }

      for (const [queryKey] of snapshot.subtasks) {
        queryClient.setQueryData<Task[]>(queryKey, (old) =>
          applyDayOrders(old)?.sort(
            (a, b) =>
              (a.day_order ?? 0) - (b.day_order ?? 0) ||
              a.created_at.localeCompare(b.created_at),
          ),
        );
      }

      return {
        rollback: {
          kind: "reorderTasks",
          previousOrders,
        } satisfies RollbackDescriptor,
      };
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["subtasks"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["goal-progress"] });
      queryClient.invalidateQueries({ queryKey: ["heatmap-data"] });
    },
  });
}

export function useClearCompletedTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["clearCompletedTasks"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.clearCompleted,
    onMutate: async () => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const removedMap = new Map<string, Task>();
      for (const [, data] of snapshot.tasks) {
        for (const task of data ?? []) {
          if (task.is_completed && !removedMap.has(task.id)) {
            removedMap.set(task.id, task);
          }
        }
      }

      snapshot.tasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (oldData) =>
          oldData?.filter((task) => !task.is_completed),
        );
      });

      return {
        rollback: {
          kind: "clearCompletedTasks",
          removedTasks: Array.from(removedMap.values()),
        } satisfies RollbackDescriptor,
      };
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["goal-progress"] });
      queryClient.invalidateQueries({ queryKey: ["heatmap-data"] });
    },
  });
}

export function useDuplicateTask() {
  const queryClient = useQueryClient();
  const { trigger } = useHaptic();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["duplicateTask"],
    scope: { id: "tasks" },
    mutationFn: ({
      sourceTask,
      overrides,
    }: {
      sourceTask: Task;
      overrides?: TaskPlacement;
    }) => taskMutations.duplicate(sourceTask, overrides),
    onMutate: async ({ sourceTask, overrides }) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const tempId = crypto.randomUUID();
      const now = new Date().toISOString();

      const optimisticDuplicate: Task = {
        ...sourceTask,
        id: tempId,
        user_id: isGuestMode ? "guest" : sourceTask.user_id,
        version: 1,
        created_at: now,
        updated_at: now,
        ...overrides,
        subtasks: (sourceTask.subtasks || []).map((st) => ({
          ...st,
          id: crypto.randomUUID(),
        })),
      };

      applyOptimisticTaskInsert(queryClient, snapshot, optimisticDuplicate);

      return { snapshot, tempId };
    },
    onSuccess: (newTask, variables, context) => {
      // Guests get a year of pre-seeded demo tasks; interacting with them
      // shouldn't inflate the "Engagement & Throughput" telemetry KPI.
      if (!(isGuestMode && mockStore.isSeedId(variables.sourceTask.id))) {
        trackTelemetry("task_action", { action: "created" });
      }
      trigger("success");
      notify("Task duplicated");

      reconcileTempTaskId(queryClient, context?.tempId, newTask);

      if (newTask.parent_id) {
        queryClient.invalidateQueries({
          queryKey: ["subtasks", newTask.parent_id],
        });
      }
    },
    onError: (err, _vars, context) => {
      rollbackTasksSnapshot(queryClient, context?.snapshot, err);
    },
    onSettled: () => {
      invalidateTaskCaches(queryClient);
    },
  });
}

export type BatchUpdateTasksInput = {
  ids: string[];
  updates: Partial<
    Pick<
      Task,
      "do_date" | "due_date" | "is_completed" | "project_id" | "priority"
    >
  >;
};

export function useBatchUpdateTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["batchUpdateTasks"],
    scope: { id: "tasks" },
    mutationFn: taskMutations.batchUpdate,
    onMutate: async ({ ids, updates }: BatchUpdateTasksInput) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const idSet = new Set(ids);
      const patch = {
        ...updates,
        ...(updates.is_completed !== undefined
          ? {
              completed_at: updates.is_completed
                ? new Date().toISOString()
                : null,
            }
          : {}),
      };

      const applyTaskPatch = (task: Task): Task => {
        const postponePatch = resolvePostponementPatch(task, patch);
        return applyReadableUpdate(
          task,
          postponePatch ? { ...patch, ...postponePatch } : patch,
        );
      };

      snapshot.tasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old?.map((task) => {
            if (idSet.has(task.id)) return applyTaskPatch(task);
            if (task.subtasks?.some((st) => idSet.has(st.id))) {
              return {
                ...task,
                subtasks: task.subtasks.map((st) =>
                  idSet.has(st.id)
                    ? {
                        ...st,
                        ...(patch.is_completed !== undefined
                          ? { is_completed: patch.is_completed }
                          : {}),
                      }
                    : st,
                ),
              };
            }
            return task;
          }),
        );
      });

      snapshot.subtasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old?.map((task) =>
            idSet.has(task.id) ? applyTaskPatch(task) : task,
          ),
        );
      });

      snapshot.singleTasks.forEach(([key]) => {
        queryClient.setQueryData<Task | null>(key, (old) =>
          old && idSet.has(old.id) ? applyTaskPatch(old) : old,
        );
      });

      return { snapshot };
    },
    onError: (err, _vars, context) => {
      rollbackTasksSnapshot(queryClient, context?.snapshot, err);
    },
    onSettled: () => {
      invalidateTaskCaches(queryClient);
    },
  });
}

export function useBatchDeleteTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["batchDeleteTasks"],
    scope: { id: "tasks" },
    mutationFn: (ids: string[]) => taskMutations.deleteMany(ids),
    onMutate: async (ids: string[]) => {
      const snapshot = await prepareTasksSnapshot(queryClient);
      const idSet = new Set(ids);

      snapshot.tasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old
            ?.filter((task) => !idSet.has(task.id))
            .map((task) =>
              task.subtasks?.some((st) => idSet.has(st.id))
                ? {
                    ...task,
                    subtasks: task.subtasks.filter((st) => !idSet.has(st.id)),
                  }
                : task,
            ),
        );
      });

      snapshot.subtasks.forEach(([key]) => {
        queryClient.setQueryData<Task[]>(key, (old) =>
          old?.filter((task) => !idSet.has(task.id)),
        );
      });

      snapshot.singleTasks.forEach(([key]) => {
        queryClient.setQueryData<Task | null>(key, (old) =>
          old && idSet.has(old.id) ? null : old,
        );
      });

      for (const id of ids) {
        for (const [queryKey] of queryClient.getQueriesData<Task[]>({
          queryKey: ["subtasks", id],
        })) {
          queryClient.setQueryData<Task[]>(queryKey, []);
        }
      }

      return { snapshot };
    },
    onError: (err, _vars, context) => {
      rollbackTasksSnapshot(queryClient, context?.snapshot, err);
    },
    onSettled: () => {
      invalidateTaskCaches(queryClient);
    },
  });
}
