import type {
  Mutation,
  MutationCache,
  QueryClient,
} from "@tanstack/react-query";
import type { VersionedEntityType } from "@/lib/data/errors";
import { useCalendarStore } from "@/lib/calendar/store";
import type { MaybeUnreadable } from "@/lib/crypto/unreadable";
import {
  taskMatchesSlice,
  type TaskSliceParams,
} from "@/lib/hooks/useTaskMutations";
import {
  toCalendarEventUI,
  toPartialCalendarEventUI,
  type CalendarEvent,
} from "@/lib/types/calendar-event";
import type { HabitEntry, HabitWithEntries } from "@/lib/types/habit";
import type { Project, Task } from "@/lib/types/task";

export type RollbackDescriptor =
  | { kind: "createTask"; clientId: string; parentId: string | null }
  | {
      kind: "createTasks";
      items: Array<{ clientId: string; parentId: string | null }>;
    }
  | {
      kind: "patchTask";
      id: string;
      parentId: string | null;
      previousFields: Partial<Task>;
    }
  | { kind: "deleteTask"; task: Task; subtasks: Task[] }
  | {
      kind: "reorderTasks";
      previousOrders: Array<{ id: string; day_order: number }>;
    }
  | { kind: "clearCompletedTasks"; removedTasks: Task[] }
  | { kind: "createHabit"; clientId: string }
  | {
      kind: "patchHabit";
      id: string;
      previousFields: Partial<HabitWithEntries>;
    }
  | { kind: "deleteHabit"; habit: HabitWithEntries }
  | {
      kind: "markHabitComplete";
      habitId: string;
      date: string;
      previousEntry: HabitEntry | null;
    }
  | { kind: "createCalendarEvent"; clientId: string }
  | {
      kind: "patchCalendarEvent";
      id: string;
      previousFields: Partial<CalendarEvent>;
    }
  | { kind: "deleteCalendarEvent"; event: CalendarEvent }
  | { kind: "createProject"; clientId: string }
  | { kind: "patchProject"; id: string; previousFields: Partial<Project> }
  | { kind: "archiveProject"; project: Project };

export const ROLLBACK_MUTATION_KEYS: Record<string, VersionedEntityType> = {
  createTask: "task",
  createTasks: "task",
  toggleTask: "task",
  updateTask: "task",
  deleteTask: "task",
  reorderTasks: "task",
  clearCompletedTasks: "task",
  createHabit: "habit",
  updateHabit: "habit",
  deleteHabit: "habit",
  markHabitComplete: "habit",
  createCalendarEvent: "event",
  updateCalendarEvent: "event",
  deleteCalendarEvent: "event",
  createProject: "project",
  updateProject: "project",
  archiveProject: "project",
};

const UNSET_FIELD_SENTINEL = "__kanso_unset__";

export function capturePreviousFields<T extends object>(
  existing: (T & MaybeUnreadable) | undefined,
  updates: Partial<T>,
): Partial<T> {
  const prev: Record<string, unknown> = {};
  if (!existing) return prev as Partial<T>;
  const existingRecord = existing as Record<string, unknown>;
  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined) {
      prev[key] =
        existingRecord[key] === undefined
          ? UNSET_FIELD_SENTINEL
          : existingRecord[key];
    }
  }
  if (existing.unreadable?.length) {
    prev.unreadable = [...existing.unreadable];
  }
  return prev as Partial<T>;
}

function mergePreviousFields<T extends object>(
  row: T,
  previousFields: Partial<T>,
): T {
  const merged = { ...row } as Record<string, unknown>;
  for (const [key, value] of Object.entries(previousFields)) {
    if (value === UNSET_FIELD_SENTINEL || value === undefined) {
      delete merged[key];
    } else {
      merged[key] = value;
    }
  }
  return merged as T;
}

function denormalizePreviousFields<T extends object>(
  previousFields: Partial<T>,
): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(previousFields)) {
    result[key] = value === UNSET_FIELD_SENTINEL ? undefined : value;
  }
  return result as Partial<T>;
}

function removeTasksByClientIds(
  queryClient: QueryClient,
  items: Array<{ clientId: string; parentId: string | null }>,
): void {
  const clientIds = new Set(items.map((item) => item.clientId));
  const parentIds = new Set(
    items
      .map((item) => item.parentId)
      .filter((id): id is string => id !== null),
  );

  queryClient.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) =>
    old
      ?.filter((task) => !clientIds.has(task.id))
      .map((task) =>
        parentIds.has(task.id) &&
        task.subtasks?.some((st) => clientIds.has(st.id))
          ? {
              ...task,
              subtasks: task.subtasks.filter((st) => !clientIds.has(st.id)),
            }
          : task,
      ),
  );

  queryClient.setQueriesData<Task[]>({ queryKey: ["subtasks"] }, (old) =>
    old?.filter((task) => !clientIds.has(task.id)),
  );

  queryClient.setQueriesData<Task | null>({ queryKey: ["task"] }, (old) => {
    if (!old) return old;
    if (clientIds.has(old.id)) return null;
    if (
      parentIds.has(old.id) &&
      old.subtasks?.some((st) => clientIds.has(st.id))
    ) {
      return {
        ...old,
        subtasks: old.subtasks.filter((st) => !clientIds.has(st.id)),
      };
    }
    return old;
  });
}

function syncParentSubtaskCompletion(
  task: Task,
  subtaskId: string,
  parentId: string | null,
  isCompleted: boolean,
): Task {
  if (
    (parentId === null || task.id === parentId) &&
    task.subtasks?.some((st) => st.id === subtaskId)
  ) {
    return {
      ...task,
      subtasks: task.subtasks.map((st) =>
        st.id === subtaskId ? { ...st, is_completed: isCompleted } : st,
      ),
    };
  }
  return task;
}

function applyTaskPatch(
  queryClient: QueryClient,
  id: string,
  parentId: string | null,
  previousFields: Partial<Task>,
): void {
  const hasCompletedField = previousFields.is_completed !== undefined;

  queryClient.setQueriesData<Task[]>({ queryKey: ["tasks"] }, (old) =>
    old?.map((task) => {
      if (task.id === id) {
        return mergePreviousFields(task, previousFields);
      }
      return hasCompletedField
        ? syncParentSubtaskCompletion(
            task,
            id,
            parentId,
            previousFields.is_completed!,
          )
        : task;
    }),
  );

  queryClient.setQueriesData<Task[]>({ queryKey: ["subtasks"] }, (old) =>
    old?.map((task) =>
      task.id === id ? mergePreviousFields(task, previousFields) : task,
    ),
  );

  queryClient.setQueriesData<Task | null>({ queryKey: ["task"] }, (old) => {
    if (!old) return old;
    if (old.id === id) return mergePreviousFields(old, previousFields);
    return hasCompletedField
      ? syncParentSubtaskCompletion(
          old,
          id,
          parentId,
          previousFields.is_completed!,
        )
      : old;
  });
}

function restoreDeletedTask(
  queryClient: QueryClient,
  task: Task,
  subtasks: Task[],
): void {
  for (const [key] of queryClient.getQueriesData<Task[]>({
    queryKey: ["tasks"],
  })) {
    if (task.parent_id !== null) {
      queryClient.setQueryData<Task[]>(key, (old) =>
        old?.map((parent) => {
          if (parent.id !== task.parent_id) return parent;
          const existing = parent.subtasks ?? [];
          if (existing.some((st) => st.id === task.id)) return parent;
          return {
            ...parent,
            subtasks: [
              ...existing,
              { id: task.id, is_completed: task.is_completed },
            ],
          };
        }),
      );
    } else {
      const params = key[1] as TaskSliceParams | undefined;
      if (taskMatchesSlice(task, params)) {
        queryClient.setQueryData<Task[]>(key, (old) => {
          if (!old) return [task];
          return old.some((t) => t.id === task.id) ? old : [task, ...old];
        });
      }
    }
  }

  if (task.parent_id !== null) {
    queryClient.setQueriesData<Task[]>(
      { queryKey: ["subtasks", task.parent_id] },
      (old) => {
        if (!old) return [task];
        return old.some((t) => t.id === task.id) ? old : [...old, task];
      },
    );
  }

  queryClient.setQueriesData<Task | null>(
    { queryKey: ["task", task.id] },
    (old) => old ?? task,
  );

  if (subtasks.length > 0) {
    for (const [key] of queryClient.getQueriesData<Task[]>({
      queryKey: ["subtasks", task.id],
    })) {
      queryClient.setQueryData<Task[]>(key, (old) =>
        old && old.length > 0 ? old : subtasks,
      );
    }
    if (
      queryClient.getQueriesData({ queryKey: ["subtasks", task.id] }).length ===
      0
    ) {
      queryClient.setQueryData<Task[]>(["subtasks", task.id], subtasks);
    }
  }
}

export function applyRollback(
  queryClient: QueryClient,
  descriptor: RollbackDescriptor,
): void {
  switch (descriptor.kind) {
    case "createTask":
      removeTasksByClientIds(queryClient, [
        { clientId: descriptor.clientId, parentId: descriptor.parentId },
      ]);
      break;

    case "createTasks":
      removeTasksByClientIds(queryClient, descriptor.items);
      break;

    case "patchTask":
      applyTaskPatch(
        queryClient,
        descriptor.id,
        descriptor.parentId,
        descriptor.previousFields,
      );
      break;

    case "deleteTask":
      restoreDeletedTask(queryClient, descriptor.task, descriptor.subtasks);
      break;

    case "reorderTasks": {
      const orderById = new Map(
        descriptor.previousOrders.map((p) => [p.id, p.day_order]),
      );
      const restoreOrder = (tasks: Task[] | undefined) =>
        tasks?.map((t) => {
          const prevOrder = orderById.get(t.id);
          return prevOrder === undefined ? t : { ...t, day_order: prevOrder };
        });

      queryClient.setQueriesData<Task[]>({ queryKey: ["tasks"] }, restoreOrder);
      queryClient.setQueriesData<Task[]>({ queryKey: ["subtasks"] }, (old) =>
        restoreOrder(old)?.sort(
          (a, b) =>
            (a.day_order ?? 0) - (b.day_order ?? 0) ||
            a.created_at.localeCompare(b.created_at),
        ),
      );
      break;
    }

    case "clearCompletedTasks": {
      for (const [key] of queryClient.getQueriesData<Task[]>({
        queryKey: ["tasks"],
      })) {
        const params = key[1] as TaskSliceParams | undefined;
        const matching = descriptor.removedTasks.filter((t) =>
          taskMatchesSlice(t, params),
        );
        if (matching.length === 0) continue;
        queryClient.setQueryData<Task[]>(key, (old) => {
          const current = old ?? [];
          const existingIds = new Set(current.map((t) => t.id));
          const toInsert = matching.filter((t) => !existingIds.has(t.id));
          return toInsert.length > 0 ? [...current, ...toInsert] : current;
        });
      }
      break;
    }

    case "createHabit":
      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"] },
        (old) => old?.filter((h) => h.id !== descriptor.clientId),
      );
      break;

    case "patchHabit":
      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"] },
        (old) =>
          old?.map((h) =>
            h.id === descriptor.id
              ? mergePreviousFields(h, descriptor.previousFields)
              : h,
          ),
      );
      break;

    case "deleteHabit": {
      for (const [key] of queryClient.getQueriesData<HabitWithEntries[]>({
        queryKey: ["habits"],
      })) {
        const params = key[1] as { includeArchived?: boolean } | undefined;
        const includeArchived = params?.includeArchived ?? true;
        if (!includeArchived && descriptor.habit.archived_at) continue;
        queryClient.setQueryData<HabitWithEntries[]>(key, (old) => {
          if (!old) return [descriptor.habit];
          if (old.some((h) => h.id === descriptor.habit.id)) return old;
          return [...old, descriptor.habit].sort(
            (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
          );
        });
      }
      break;
    }

    case "markHabitComplete":
      queryClient.setQueriesData<HabitWithEntries[]>(
        { queryKey: ["habits"] },
        (old) =>
          old?.map((habit) => {
            if (habit.id !== descriptor.habitId) return habit;
            if (descriptor.previousEntry === null) {
              return {
                ...habit,
                entries: habit.entries.filter(
                  (e) => e.date !== descriptor.date,
                ),
              };
            }
            const idx = habit.entries.findIndex(
              (e) => e.date === descriptor.date,
            );
            if (idx >= 0) {
              const updated = [...habit.entries];
              updated[idx] = descriptor.previousEntry;
              return { ...habit, entries: updated };
            }
            return {
              ...habit,
              entries: [...habit.entries, descriptor.previousEntry],
            };
          }),
      );
      break;

    case "createCalendarEvent":
      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) => old?.filter((e) => e.id !== descriptor.clientId),
      );
      useCalendarStore.getState().deleteEvent(descriptor.clientId);
      break;

    case "patchCalendarEvent":
      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) =>
          old?.map((e) =>
            e.id === descriptor.id
              ? mergePreviousFields(e, descriptor.previousFields)
              : e,
          ),
      );
      useCalendarStore
        .getState()
        .updateEvent(
          descriptor.id,
          toPartialCalendarEventUI(
            denormalizePreviousFields(descriptor.previousFields),
          ),
        );
      break;

    case "deleteCalendarEvent": {
      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) => {
          if (!old) return [descriptor.event];
          return old.some((e) => e.id === descriptor.event.id)
            ? old
            : [...old, descriptor.event];
        },
      );
      const store = useCalendarStore.getState();
      if (!store.events.some((e) => e.id === descriptor.event.id)) {
        store.addEvent(toCalendarEventUI(descriptor.event));
      }
      break;
    }

    case "createProject":
      queryClient.setQueriesData<Project[]>({ queryKey: ["projects"] }, (old) =>
        old?.filter((p) => p.id !== descriptor.clientId),
      );
      break;

    case "patchProject":
      queryClient.setQueriesData<Project[]>({ queryKey: ["projects"] }, (old) =>
        old?.map((p) =>
          p.id === descriptor.id
            ? mergePreviousFields(p, descriptor.previousFields)
            : p,
        ),
      );
      break;

    case "archiveProject": {
      const restoredProject: Project = {
        ...descriptor.project,
        is_archived: false,
      };
      for (const [key] of queryClient.getQueriesData<Project[]>({
        queryKey: ["projects"],
      })) {
        if (key[1] === "archived") continue;
        queryClient.setQueryData<Project[]>(key, (old) => {
          if (!old) return [restoredProject];
          return old.some((p) => p.id === restoredProject.id)
            ? old
            : [...old, restoredProject];
        });
      }
      break;
    }
  }
}

type PatchDescriptor = Extract<
  RollbackDescriptor,
  { kind: "patchTask" | "patchHabit" | "patchProject" | "patchCalendarEvent" }
>;

function isPatchDescriptor(
  descriptor: RollbackDescriptor,
): descriptor is PatchDescriptor {
  return (
    descriptor.kind === "patchTask" ||
    descriptor.kind === "patchHabit" ||
    descriptor.kind === "patchProject" ||
    descriptor.kind === "patchCalendarEvent"
  );
}

export function rebasePendingRollbackFields(
  cache: MutationCache,
  failedMutation: Mutation<unknown, unknown, unknown, unknown>,
  descriptor: RollbackDescriptor,
): void {
  if (!isPatchDescriptor(descriptor)) return;

  const failedPrev = descriptor.previousFields as Record<string, unknown>;

  for (const pending of cache.getAll()) {
    if (pending === failedMutation || pending.state.status !== "pending") {
      continue;
    }

    const pendingContext = pending.state.context as
      { rollback?: RollbackDescriptor } | undefined;
    const pendingRollback = pendingContext?.rollback;
    if (
      !pendingRollback ||
      !isPatchDescriptor(pendingRollback) ||
      pendingRollback.kind !== descriptor.kind ||
      pendingRollback.id !== descriptor.id
    ) {
      continue;
    }

    const pendingPrev = pendingRollback.previousFields as Record<
      string,
      unknown
    >;
    let overlapped = false;
    for (const key of Object.keys(failedPrev)) {
      if (key === "unreadable") continue;
      if (key in pendingPrev) {
        pendingPrev[key] = failedPrev[key];
        overlapped = true;
      }
    }
    if (overlapped && "unreadable" in failedPrev) {
      pendingPrev.unreadable = failedPrev.unreadable;
    }
  }
}
