import { getDataAdapter } from "@/lib/data";
import { RecordNotFoundError } from "@/lib/data/errors";
import type { TaskPlacement } from "@/lib/utils/task-dnd";
import { mockStore } from "@/lib/mock/mock-store";
import { calculateNextDueDate } from "@/lib/utils/recurrence";
import { isCiphertext } from "@/lib/crypto/contentCipher";
import type { Task, CreateTaskInput, UpdateTaskInput } from "@/lib/types/task";
import { assertReadable, requireReadable } from "@/lib/crypto/unreadable";
import { applyTaskCrudTransition } from "@/lib/sync/crud-state";
import { notifyLocalEdit } from "@/lib/sync/sync-scheduler";
import { computePostponementUpdate } from "@/lib/utils/postpone";
import { resolveTaskDayPart, syncDayPartWrite } from "@/lib/utils/day-part";

async function getBoundVtodoCalendarMap(
  adapter: ReturnType<typeof getDataAdapter>,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const listFn = adapter.calendar?.listExternalCalendars;
  if (!listFn) return map;
  const calendars = await listFn();
  for (const cal of calendars) {
    if (
      cal.component_type === "vtodo" &&
      cal.linked_project_id &&
      cal.sync_enabled
    ) {
      map.set(cal.linked_project_id, cal.id);
    }
  }
  return map;
}

export async function enqueueTaskTombstones(
  adapter: ReturnType<typeof getDataAdapter>,
  tasks: Array<Task | null | undefined>,
): Promise<boolean> {
  const tombstones = tasks
    .filter(
      (t): t is Task =>
        Boolean(t && !t.parent_id && t.remote_calendar_id && t.remote_id) &&
        applyTaskCrudTransition(t!.sync_state, "delete").enqueueTombstone,
    )
    .map((t) => ({
      remote_calendar_id: t.remote_calendar_id!,
      remote_id: t.remote_id!,
      etag: t.etag ?? null,
    }));

  if (tombstones.length === 0) return false;
  await adapter.tasks.enqueuePendingDeletes(tombstones);
  notifyLocalEdit();
  return true;
}

function toRestorePayload(task: Task) {
  assertReadable(task);
  return {
    id: task.id,
    user_id: task.user_id,
    project_id: task.project_id,
    parent_id: task.parent_id,
    content: task.content,
    description: task.description,
    priority: task.priority,
    due_date: task.due_date,
    do_date: task.do_date,
    postpone_count: task.postpone_count ?? 0,
    original_do_date: task.original_do_date ?? null,
    is_evening: task.is_evening,
    day_part: resolveTaskDayPart(task),
    is_completed: task.is_completed,
    completed_at: task.completed_at,
    day_order: task.day_order,
    recurrence: task.recurrence,
    reminder_days: task.reminder_days,
    google_event_id: task.google_event_id,
    google_etag: task.google_etag,
  };
}

// Duplicated tasks strip recurrence so occurrences cannot rejoin a source series.
function toDuplicatePayload(task: Task, parentId: string | null) {
  assertReadable(task);
  return {
    content: requireReadable(task.content),
    description: task.description || null,
    priority: task.priority || 4,
    due_date: task.due_date || null,
    do_date: task.do_date || null,
    ...syncDayPartWrite({
      day_part: resolveTaskDayPart(task),
      is_evening: task.is_evening || false,
    }),
    project_id: task.project_id || null,
    parent_id: parentId,
    recurrence: null,
    recurring_series_id: null,
    is_completed: false,
    completed_at: null,
    google_event_id: null,
    google_etag: null,
  };
}

export const taskMutations = {
  create: async (
    input: CreateTaskInput & { _clientId?: string },
  ): Promise<Task> => {
    const [task] = await taskMutations.createMany([input]);
    if (!task) throw new Error("Task creation returned no task");
    return task;
  },

  // One round trip per batch instead of two per task.
  createMany: async (
    inputs: Array<CreateTaskInput & { _clientId?: string }>,
  ): Promise<Task[]> => {
    if (inputs.length === 0) return [];

    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      // mockStore defaults day_order to append at the end.
      return mockStore.addTasks(
        inputs.map((input) => ({
          id: input._clientId,
          content: input.content,
          description: input.description || null,
          priority: input.priority || 4,
          due_date: input.due_date || null,
          do_date: input.do_date || null,
          postpone_count: input.postpone_count ?? 0,
          original_do_date: input.original_do_date ?? null,
          ...syncDayPartWrite({
            day_part: input.day_part,
            is_evening: input.is_evening ?? false,
          }),
          project_id: input.project_id || null,
          parent_id: input.parent_id || null,
          recurrence: input.recurrence || null,
          recurring_series_id: input.recurrence ? crypto.randomUUID() : null,
          reminder_days: input.reminder_days ?? 127,
          is_completed: input.is_completed ?? false,
          completed_at: input.completed_at || null,
          day_order: input.day_order,
          created_at: input.created_at,
          google_event_id: null,
          google_etag: null,
        })),
      );
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    // DB column defaults to 0; append at bottom to avoid tying at the top.
    const firstDayOrder = (await adapter.tasks.getMaxDayOrder(userId)) + 1;

    const needsCalendarLookup = inputs.some(
      (input) => input.project_id && !input.parent_id,
    );
    const boundByProject = needsCalendarLookup
      ? await getBoundVtodoCalendarMap(adapter)
      : new Map<string, string>();
    let touchedBound = false;

    const rows = inputs.map((input, index) => {
      const boundCalId =
        !input.parent_id && input.project_id
          ? boundByProject.get(input.project_id)
          : undefined;
      if (boundCalId) touchedBound = true;
      return {
        id: input._clientId || crypto.randomUUID(),
        user_id: userId,
        content: input.content,
        description: input.description || null,
        priority: input.priority || 4,
        due_date: input.due_date || null,
        do_date: input.do_date || null,
        postpone_count: input.postpone_count ?? 0,
        original_do_date: input.original_do_date ?? null,
        ...syncDayPartWrite({
          day_part: input.day_part,
          is_evening: input.is_evening ?? false,
        }),
        project_id: input.project_id || null,
        parent_id: input.parent_id || null,
        recurrence: input.recurrence || null,
        recurring_series_id: input.recurrence ? crypto.randomUUID() : null,
        reminder_days: input.reminder_days ?? 127,
        is_completed: input.is_completed ?? false,
        completed_at: input.completed_at || null,
        day_order:
          input.day_order !== undefined
            ? input.day_order
            : firstDayOrder + index,
        ...(input.created_at ? { created_at: input.created_at } : {}),
        ...(boundCalId
          ? {
              remote_calendar_id: boundCalId,
              ics_uid: crypto.randomUUID(),
              sync_state: "pending_create" as const,
            }
          : {}),
      };
    });

    const created = await adapter.tasks.createTasks(rows);
    if (touchedBound) notifyLocalEdit();
    return created;
  },

  toggle: async ({
    id,
    is_completed,
    expectedVersion,
  }: {
    id: string;
    is_completed: boolean;
    expectedVersion?: number;
  }): Promise<{ task: Task; newRecurringTask?: Task }> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      const updatedTask = mockStore.updateTask(id, {
        is_completed,
        completed_at: is_completed ? new Date().toISOString() : null,
      });

      if (!updatedTask) throw new Error("Task not found");

      if (is_completed) {
        mockStore.addFocusLog({
          user_id: "guest",
          task_id: id,
          start_time: new Date(Date.now() - 25 * 60000).toISOString(),
          end_time: new Date().toISOString(),
          duration_seconds: 25 * 60,
        });
      }

      let newRecurringTask: Task | undefined;
      let recurrenceRule = updatedTask.recurrence;
      if (typeof recurrenceRule === "string") {
        try {
          recurrenceRule = JSON.parse(recurrenceRule);
        } catch {
          recurrenceRule = null;
        }
      }

      if (is_completed && recurrenceRule) {
        const now = new Date();
        const nextDueDateIso = calculateNextDueDate(
          now,
          recurrenceRule,
          updatedTask.due_date,
        ).toISOString();
        const nextDoDateIso = updatedTask.do_date
          ? calculateNextDueDate(
              now,
              recurrenceRule,
              updatedTask.do_date,
            ).toISOString()
          : null;

        // Self-heal: generate series id if parent lacks one (legacy row)
        let seriesId = updatedTask.recurring_series_id;
        if (!seriesId) {
          seriesId = crypto.randomUUID();
          mockStore.updateTask(id, { recurring_series_id: seriesId });
          updatedTask.recurring_series_id = seriesId;
        }

        const alreadyExists = mockStore
          .getTasks()
          .some(
            (t) =>
              t.content === updatedTask.content &&
              t.project_id === updatedTask.project_id &&
              t.due_date === nextDueDateIso &&
              !t.is_completed,
          );

        if (!alreadyExists) {
          newRecurringTask = mockStore.addTask({
            project_id: updatedTask.project_id,
            content: requireReadable(updatedTask.content),
            description: updatedTask.description,
            priority: updatedTask.priority,
            due_date: nextDueDateIso,
            do_date: nextDoDateIso,
            is_evening: updatedTask.is_evening || false,
            recurrence: recurrenceRule,
            recurring_series_id: seriesId,
            reminder_days: updatedTask.reminder_days ?? 127,
            is_completed: false,
            completed_at: null,
            google_event_id: null,
            google_etag: null,
            parent_id: null,
          });
        }
      }

      return { task: updatedTask, newRecurringTask };
    }

    const adapter = getDataAdapter();
    const currentTask = await adapter.tasks.getTask(id);
    if (!currentTask) {
      throw new RecordNotFoundError({ entityType: "task", entityId: id });
    }
    if (currentTask.sync_state === "readonly_recurring") {
      throw new Error("Recurring CalDAV tasks are read-only in Kagelin");
    }
    // Checked before completing, so a series is never closed without its next Occurrence.
    if (is_completed && currentTask.recurrence) assertReadable(currentTask);

    let recurrenceRule = currentTask.recurrence;
    if (typeof recurrenceRule === "string") {
      try {
        recurrenceRule = JSON.parse(recurrenceRule);
      } catch {
        recurrenceRule = null;
      }
    }

    // Self-heal: fold missing recurring_series_id into the primary update so
    // version increments once and matches the returned row.
    const seriesId =
      is_completed && recurrenceRule
        ? (currentTask.recurring_series_id ?? crypto.randomUUID())
        : currentTask.recurring_series_id;

    const syncUpdates: Record<string, unknown> = {};
    let shouldNotifySync = false;
    if (!currentTask.parent_id && currentTask.remote_calendar_id) {
      const transition = applyTaskCrudTransition(
        currentTask.sync_state,
        "edit",
      );
      syncUpdates.sync_state = transition.newState;
      shouldNotifySync = true;
    }

    const togglePayload = {
      is_completed,
      completed_at: is_completed ? new Date().toISOString() : null,
      ...(seriesId && !currentTask.recurring_series_id
        ? { recurring_series_id: seriesId }
        : {}),
      ...syncUpdates,
    };
    const updatedTask =
      expectedVersion !== undefined
        ? await adapter.tasks.updateTask(id, togglePayload, { expectedVersion })
        : await adapter.tasks.updateTask(id, togglePayload);
    if (shouldNotifySync) notifyLocalEdit();
    let newRecurringTask: Task | undefined;

    if (is_completed && recurrenceRule) {
      // Do not copy ciphertext into the next occurrence if read while locked.
      if (isCiphertext(currentTask.content)) {
        throw new Error(
          "Cannot generate the next recurring Occurrence: content encryption key is unavailable (locked, or not yet unlocked on this device).",
        );
      }

      const now = new Date();
      const nextDueDateIso = calculateNextDueDate(
        now,
        recurrenceRule,
        currentTask.due_date,
      ).toISOString();
      const nextDoDateIso = currentTask.do_date
        ? calculateNextDueDate(
            now,
            recurrenceRule,
            currentTask.do_date,
          ).toISOString()
        : null;

      // `content` is encrypted at rest and matched client-side after decryption.
      const existingTasks = await adapter.tasks.findOpenRecurringDuplicates({
        userId: currentTask.user_id,
        projectId: currentTask.project_id,
        dueDateIso: nextDueDateIso,
      });

      const hasDuplicate = existingTasks.some(
        (t) => t.content === currentTask.content,
      );

      if (!hasDuplicate) {
        // DB column defaults to 0; append at bottom to avoid tying at the top.
        const nextDayOrder =
          (await adapter.tasks.getMaxDayOrder(currentTask.user_id)) + 1;

        try {
          newRecurringTask = await adapter.tasks.createTask({
            id: crypto.randomUUID(),
            user_id: currentTask.user_id,
            project_id: currentTask.project_id,
            content: currentTask.content,
            description: currentTask.description,
            priority: currentTask.priority,
            due_date: nextDueDateIso,
            do_date: nextDoDateIso,
            ...syncDayPartWrite({
              day_part: resolveTaskDayPart(currentTask),
              is_evening: currentTask.is_evening || false,
            }),
            recurrence: recurrenceRule,
            recurring_series_id: seriesId,
            reminder_days: currentTask.reminder_days ?? 127,
            is_completed: false,
            day_order: nextDayOrder,
          });
        } catch {
          // Best-effort creation; don't fail the toggle if duplicate insert races
        }
      }
    }

    return { task: updatedTask, newRecurringTask };
  },

  update: async (input: UpdateTaskInput): Promise<Task> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const { id, expectedVersion, ...rawUpdates } = input;

    if (isGuest) {
      const existing = mockStore.getTask(id);
      if (!existing) throw new Error("Task not found");

      const updates = syncDayPartWrite(
        rawUpdates,
        resolveTaskDayPart(existing),
      );

      if (updates.recurrence && !existing.recurring_series_id) {
        updates.recurring_series_id = crypto.randomUUID();
      }

      if (
        "do_date" in updates &&
        updates.postpone_count === undefined &&
        updates.original_do_date === undefined
      ) {
        const postponePatch = computePostponementUpdate(
          existing,
          updates.do_date,
        );
        if (postponePatch) {
          Object.assign(updates, postponePatch);
        }
      }

      const result = mockStore.updateTask(id, updates);
      if (!result) throw new Error("Task not found");
      return result;
    }

    const adapter = getDataAdapter();
    const current = adapter.tasks.getTask
      ? await adapter.tasks.getTask(id)
      : undefined;
    if (current === null) {
      throw new RecordNotFoundError({ entityType: "task", entityId: id });
    }

    if (current?.sync_state === "readonly_recurring") {
      throw new Error("Recurring CalDAV tasks are read-only in Kagelin");
    }

    const updates = syncDayPartWrite(
      rawUpdates,
      current ? resolveTaskDayPart(current) : undefined,
    );

    if (updates.recurrence && current && !current.recurring_series_id) {
      updates.recurring_series_id = crypto.randomUUID();
    }

    const syncUpdates: Record<string, unknown> = { ...updates };
    if (
      "do_date" in updates &&
      updates.postpone_count === undefined &&
      updates.original_do_date === undefined &&
      current
    ) {
      const postponePatch = computePostponementUpdate(current, updates.do_date);
      if (postponePatch) {
        Object.assign(syncUpdates, postponePatch);
      }
    }
    let shouldNotifySync = false;
    let pendingDelete: {
      remote_calendar_id: string;
      remote_id: string;
      etag: string | null;
    } | null = null;

    if (current && !current.parent_id) {
      const isProjectMove =
        updates.project_id !== undefined &&
        updates.project_id !== current.project_id;

      if (isProjectMove) {
        if (current.remote_calendar_id && current.remote_id) {
          pendingDelete = {
            remote_calendar_id: current.remote_calendar_id,
            remote_id: current.remote_id,
            etag: current.etag ?? null,
          };
          shouldNotifySync = true;
        }

        const boundByProject = await getBoundVtodoCalendarMap(adapter);
        const destCalId = updates.project_id
          ? boundByProject.get(updates.project_id)
          : undefined;

        if (destCalId) {
          syncUpdates.remote_calendar_id = destCalId;
          syncUpdates.remote_id = null;
          syncUpdates.etag = null;
          syncUpdates.ics_uid = crypto.randomUUID();
          syncUpdates.sync_state = "pending_create";
          shouldNotifySync = true;
        } else if (current.remote_calendar_id) {
          syncUpdates.remote_calendar_id = null;
          syncUpdates.remote_id = null;
          syncUpdates.etag = null;
          syncUpdates.ics_uid = null;
          syncUpdates.sync_state = null;
          shouldNotifySync = true;
        }
      } else if (current.remote_calendar_id) {
        const transition = applyTaskCrudTransition(current.sync_state, "edit");
        syncUpdates.sync_state = transition.newState;
        shouldNotifySync = true;
      }
    }

    const updated =
      expectedVersion !== undefined
        ? await adapter.tasks.updateTask(id, syncUpdates, { expectedVersion })
        : await adapter.tasks.updateTask(id, syncUpdates);
    // Enqueue CalDAV remote delete tombstones strictly after updateTask succeeds
    // so a rejected 412/404 write never schedules a remote deletion.
    if (pendingDelete) {
      await adapter.tasks.enqueuePendingDeletes([pendingDelete]);
    }
    if (shouldNotifySync) notifyLocalEdit();
    return updated;
  },

  // tasks.parent_id cascades in DB; returns deleted subtasks for undo restore.
  delete: async (id: string): Promise<Task[]> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      // mockStore doesn't cascade delete, so subtasks are not lost.
      mockStore.deleteTask(id);
      return [];
    }

    const adapter = getDataAdapter();
    const [current, subtasks] = await Promise.all([
      adapter.tasks.getTask?.(id),
      adapter.tasks.listSubtasks(id),
    ]);
    await enqueueTaskTombstones(adapter, [current]);
    await adapter.tasks.deleteTask(id);
    return subtasks;
  },

  deleteMany: async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;

    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      mockStore.deleteTasks(ids);
      return;
    }

    const adapter = getDataAdapter();
    const tasks = await Promise.all(
      ids.map((id) => adapter.tasks.getTask?.(id) ?? Promise.resolve(null)),
    );
    await enqueueTaskTombstones(adapter, tasks);

    await adapter.tasks.deleteTasks(ids);
  },

  batchUpdate: async ({
    ids,
    updates,
  }: {
    ids: string[];
    updates: Partial<
      Pick<
        Task,
        "do_date" | "due_date" | "is_completed" | "project_id" | "priority"
      >
    >;
  }): Promise<void> => {
    if (ids.length === 0) return;

    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    const payload: Partial<Task> = { ...updates };
    if (updates.is_completed !== undefined) {
      payload.completed_at = updates.is_completed
        ? new Date().toISOString()
        : null;
    }

    if (isGuest) {
      if (updates.do_date !== undefined) {
        for (const id of ids) {
          const existing = mockStore.getTask(id);
          if (!existing) continue;
          const postponePatch = computePostponementUpdate(
            existing,
            updates.do_date,
          );
          mockStore.updateTask(
            id,
            postponePatch ? { ...payload, ...postponePatch } : payload,
          );
        }
        return;
      }
      mockStore.updateTasks(ids, payload);
      return;
    }

    const adapter = getDataAdapter();
    const existingTasks = await Promise.all(
      ids.map((id) => adapter.tasks.getTask?.(id) ?? Promise.resolve(null)),
    );
    const hasSyncedOrMove = existingTasks.some(
      (t) => t && (t.remote_calendar_id || updates.project_id !== undefined),
    );
    const postponePatches =
      updates.do_date !== undefined
        ? existingTasks.map((t) =>
            t ? computePostponementUpdate(t, updates.do_date) : null,
          )
        : existingTasks.map(() => null);
    const hasPostponeChange = postponePatches.some(Boolean);

    if (!hasSyncedOrMove && !hasPostponeChange) {
      await adapter.tasks.updateTasks(ids, payload);
      return;
    }

    const boundByProject =
      updates.project_id !== undefined
        ? await getBoundVtodoCalendarMap(adapter)
        : new Map<string, string>();
    const destCalId = updates.project_id
      ? boundByProject.get(updates.project_id)
      : undefined;

    let shouldNotifySync = false;
    const tombstones: Task[] = [];
    const plainIds: string[] = [];

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const current = existingTasks[i];
      const taskPayload = postponePatches[i]
        ? { ...payload, ...postponePatches[i] }
        : payload;
      if (!current || current.parent_id) {
        if (postponePatches[i]) {
          await adapter.tasks.updateTask(id, taskPayload);
        } else {
          plainIds.push(id);
        }
        continue;
      }
      if (current.sync_state === "readonly_recurring") {
        continue;
      }

      const isProjectMove =
        updates.project_id !== undefined &&
        updates.project_id !== current.project_id;

      if (isProjectMove) {
        if (current.remote_calendar_id && current.remote_id) {
          tombstones.push(current);
        }
        if (destCalId) {
          await adapter.tasks.updateTask(id, {
            ...taskPayload,
            remote_calendar_id: destCalId,
            remote_id: null,
            etag: null,
            ics_uid: crypto.randomUUID(),
            sync_state: "pending_create",
          });
          shouldNotifySync = true;
        } else if (current.remote_calendar_id) {
          await adapter.tasks.updateTask(id, {
            ...taskPayload,
            remote_calendar_id: null,
            remote_id: null,
            etag: null,
            ics_uid: null,
            sync_state: null,
          });
          shouldNotifySync = true;
        } else if (postponePatches[i]) {
          await adapter.tasks.updateTask(id, taskPayload);
        } else {
          plainIds.push(id);
        }
      } else if (current.remote_calendar_id) {
        const transition = applyTaskCrudTransition(current.sync_state, "edit");
        await adapter.tasks.updateTask(id, {
          ...taskPayload,
          sync_state: transition.newState,
        });
        shouldNotifySync = true;
      } else if (postponePatches[i]) {
        await adapter.tasks.updateTask(id, taskPayload);
      } else {
        plainIds.push(id);
      }
    }

    if (tombstones.length > 0) {
      await enqueueTaskTombstones(adapter, tombstones);
    }
    if (plainIds.length > 0) {
      await adapter.tasks.updateTasks(plainIds, payload);
    }
    if (shouldNotifySync) notifyLocalEdit();
  },

  // Insert parent first for foreign key constraints.
  // Cascade deleted all subtasks; restore readable siblings even if some cannot be read.
  restore: async (task: Task, subtasks: Task[] = []): Promise<number> => {
    const parent = toRestorePayload(task);
    const readable = subtasks.filter((subtask) => !("unreadable" in subtask));
    const adapter = getDataAdapter();

    await adapter.tasks.createTask(parent, { returning: false });

    if (readable.length > 0) {
      await adapter.tasks.createTasks(readable.map(toRestorePayload), {
        returning: false,
      });
    }
    return subtasks.length - readable.length;
  },

  // Accepts slot-swapped day_orders (not sequential indices) to preserve sort order across groups.
  reorder: async (
    pairs: { id: string; day_order: number }[],
  ): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      pairs.forEach(({ id, day_order }) => {
        mockStore.updateTask(id, { day_order });
      });
      return;
    }

    const adapter = getDataAdapter();

    for (const { id, day_order } of pairs) {
      await adapter.tasks.updateTask(id, { day_order });
    }
  },

  clearCompleted: async (): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      const completedTasks = mockStore.getTasks().filter((t) => t.is_completed);
      completedTasks.forEach((t) => mockStore.deleteTask(t.id));
      return;
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    const allTasks = (await adapter.tasks.listTasks?.()) ?? [];
    await enqueueTaskTombstones(
      adapter,
      allTasks.filter((t) => t.is_completed),
    );

    await adapter.tasks.deleteCompletedTasks(userId);
  },

  duplicate: async (
    sourceTask: Task,
    overrides?: TaskPlacement,
  ): Promise<Task> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      const duplicatedTask = mockStore.addTask({
        ...toDuplicatePayload(sourceTask, sourceTask.parent_id || null),
        ...overrides,
      });

      const duplicateSubtasksRecursively = (
        originalParentId: string,
        newParentId: string,
      ) => {
        for (const subtask of mockStore.getSubtasks(originalParentId)) {
          const newSubtask = mockStore.addTask(
            toDuplicatePayload(subtask, newParentId),
          );
          duplicateSubtasksRecursively(subtask.id, newSubtask.id);
        }
      };

      duplicateSubtasksRecursively(sourceTask.id, duplicatedTask.id);

      return duplicatedTask;
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    // Validate the tree before inserting to avoid partial copies if a subtask is unreadable.
    interface SubtaskTree {
      subtask: Task;
      children: SubtaskTree[];
    }
    const readSubtaskTrees = async (
      parentId: string,
    ): Promise<SubtaskTree[]> => {
      const subtasks = await adapter.tasks.listSubtasks(parentId);

      return Promise.all(
        subtasks.map(async (subtask) => {
          assertReadable(subtask);
          return { subtask, children: await readSubtaskTrees(subtask.id) };
        }),
      );
    };
    const subtaskTrees = await readSubtaskTrees(sourceTask.id);

    const nextDayOrder = (await adapter.tasks.getMaxDayOrder(userId)) + 1;

    const duplicatedTask = await adapter.tasks.createTask({
      id: crypto.randomUUID(),
      user_id: userId,
      ...toDuplicatePayload(sourceTask, sourceTask.parent_id || null),
      ...overrides,
      day_order: nextDayOrder,
    });

    const insertSubtaskTrees = async (
      trees: SubtaskTree[],
      newParentId: string,
    ) => {
      for (const { subtask, children } of trees) {
        const newSubtask = await adapter.tasks.createTask({
          id: crypto.randomUUID(),
          user_id: userId,
          ...toDuplicatePayload(subtask, newParentId),
          day_order: subtask.day_order ?? 0,
        });

        await insertSubtaskTrees(children, newSubtask.id);
      }
    };

    await insertSubtaskTrees(subtaskTrees, duplicatedTask.id);

    return duplicatedTask;
  },
};
