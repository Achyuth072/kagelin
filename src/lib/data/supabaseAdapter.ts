import { createClient } from "@/lib/supabase/client";
import { fetchAllRows } from "@/lib/supabase/paginate";
import type {
  CalDavPendingDelete,
  Project,
  SubtaskSummary,
  Task,
} from "@/lib/types/task";
import type { Habit, HabitEntry } from "@/lib/types/habit";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { FocusLog } from "@/lib/types/focus";
import type { Profile } from "@/lib/types/profile";
import {
  collectCloudBackup,
  replaceCloudBackup,
} from "@/lib/backup/cloud-data";
import {
  RecordNotFoundError,
  VersionConflictError,
  type VersionedEntityType,
} from "./errors";
import type {
  AuthSession,
  CalendarTaskRow,
  DataAdapter,
  DeploymentCapabilities,
  LabelRecord,
  SendPushResult,
  TaskLabelLink,
  UpdateConcurrencyOptions,
  UserTimerStateRow,
} from "./types";
import pkg from "../../../package.json";

const CLOUD_CAPABILITIES: DeploymentCapabilities = {
  mode: "cloud",
  version: pkg.version,
  setupComplete: true,
  registrationOpen: true,
  e2eeEnabled: true,
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
  resetPasswordEnvActive: false,
  requestIsHttps: true,
};

type AdapterSourceError = {
  message: string;
  name?: string;
  hint?: string;
  code?: string;
};

function toAdapterError(err: AdapterSourceError): Error {
  return Object.assign(new Error(err.message), {
    ...(err.name ? { name: err.name } : {}),
    ...(err.hint ? { hint: err.hint } : {}),
    ...(err.code ? { code: err.code } : {}),
  });
}

function unwrap<T>(result: {
  data: T | null;
  error: AdapterSourceError | null;
}): T {
  if (result.error) throw toAdapterError(result.error);
  return result.data as T;
}

function unwrapVoid(result: { error: AdapterSourceError | null }): void {
  if (result.error) throw toAdapterError(result.error);
}

type VersionedTable = "projects" | "tasks" | "habits" | "calendar_events";

async function insertVersionedRecord<T>(
  table: VersionedTable,
  input: Record<string, unknown>,
): Promise<T> {
  const res = await createClient().from(table).insert(input).select().single();
  if (
    res.error?.code === "23505" &&
    typeof input.id === "string" &&
    input.id.length > 0
  ) {
    const existing = await createClient()
      .from(table)
      .select("*")
      .eq("id", input.id)
      .maybeSingle();
    if (!existing.error && existing.data) {
      return existing.data as T;
    }
  }
  return unwrap<T>(res);
}

async function updateVersionedRecord<T>(
  table: VersionedTable,
  entityType: VersionedEntityType,
  id: string,
  updates: Record<string, unknown>,
  options?: UpdateConcurrencyOptions,
): Promise<T> {
  const cleanUpdates = { ...updates };
  delete cleanUpdates.version;

  if (options?.expectedVersion !== undefined) {
    const res = await createClient()
      .from(table)
      .update(cleanUpdates)
      .eq("id", id)
      .eq("version", options.expectedVersion)
      .select()
      .maybeSingle();
    if (res.error) throw toAdapterError(res.error);
    if (res.data) return res.data as T;

    const lookup = await createClient()
      .from(table)
      .select("id, version")
      .eq("id", id)
      .maybeSingle();
    if (lookup.error) throw toAdapterError(lookup.error);
    if (lookup.data) {
      const rawVersion = (lookup.data as { version?: unknown }).version;
      throw new VersionConflictError({
        entityType,
        entityId: id,
        expectedVersion: options.expectedVersion,
        actualVersion: typeof rawVersion === "number" ? rawVersion : null,
      });
    }
    throw new RecordNotFoundError({ entityType, entityId: id });
  }

  const res = await createClient()
    .from(table)
    .update(cleanUpdates)
    .eq("id", id)
    .select()
    .single();
  return unwrap<T>(res);
}

export const supabaseAdapter: DataAdapter = {
  getCapabilities: async () => CLOUD_CAPABILITIES,

  tasks: {
    async listProjects(options) {
      // eslint-disable-next-line local/no-unbounded-supabase-select -- project definitions, not tasks
      const base = createClient().from("projects").select("*");
      const res =
        options?.isArchived !== undefined
          ? await base.eq("is_archived", options.isArchived)
          : await base.order("sort_order", { ascending: true });
      return unwrap<Project[]>(res);
    },

    async getProject(id) {
      const res = await createClient()
        .from("projects")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      return unwrap<Project | null>(res);
    },

    async getInboxProject() {
      const res = await createClient()
        .from("projects")
        .select("*")
        .eq("is_inbox", true)
        .single();
      return unwrap<Project | null>(res);
    },

    async createProject(input) {
      return insertVersionedRecord<Project>("projects", input);
    },

    async updateProject(id, updates, options) {
      return updateVersionedRecord<Project>(
        "projects",
        "project",
        id,
        updates,
        options,
      );
    },

    async deleteProject(id) {
      const res = await createClient().from("projects").delete().eq("id", id);
      unwrapVoid(res);
    },

    async deleteProjects(ids) {
      if (ids.length === 0) return;
      const res = await createClient().from("projects").delete().in("id", ids);
      unwrapVoid(res);
    },

    listTasks: (options) =>
      fetchAllRows<Task & { projects?: { is_archived: boolean } | null }>(
        (from, to) => {
          if (options?.seriesId) {
            return createClient()
              .from("tasks")
              .select("*")
              .eq("recurring_series_id", options.seriesId)
              .order("id", { ascending: true })
              .range(from, to);
          }

          if (options?.focusPicker) {
            const { startISO, endISO } = options.focusPicker;
            return createClient()
              .from("tasks")
              .select("*")
              .is("parent_id", null)
              .or(
                `and(is_completed.eq.false,or(do_date.lte.${endISO},due_date.lte.${endISO})),and(is_completed.eq.true,or(and(do_date.gte.${startISO},do_date.lte.${endISO}),and(due_date.gte.${startISO},due_date.lte.${endISO})))`,
              )
              .order("day_order", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to);
          }

          const todayEnd = new Date();
          todayEnd.setHours(23, 59, 59, 999);
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);

          let query =
            options?.includeSubtasks === false
              ? // eslint-disable-next-line local/no-unbounded-supabase-select -- paginated via .range(from, to) below
                createClient()
                  .from("tasks")
                  .select("*, projects!left(is_archived)")
              : // eslint-disable-next-line local/no-unbounded-supabase-select -- paginated via .range(from, to) below
                createClient().from("tasks").select("*");

          if (options?.includeSubtasks === false) {
            query = query
              .is("parent_id", null)
              .order("day_order", { ascending: true })
              .order("created_at", { ascending: false })
              .order("id", { ascending: true });
          } else {
            query = query.order("created_at", { ascending: true });
          }

          if (options?.filter === "today") {
            query = query.or(
              `do_date.lte.${todayEnd.toISOString()},due_date.lte.${todayEnd.toISOString()}`,
            );
          } else if (options?.filter === "p1") {
            query = query.eq("priority", 1);
          }

          if (options?.projectId === "inbox") {
            query = query.is("project_id", null);
          } else if (options?.projectId && options.projectId !== "all") {
            query = query.eq("project_id", options.projectId);
          }

          if (options?.showCompleted === false) {
            query = query.or(
              `is_completed.eq.false,completed_at.gte.${todayStart.toISOString()}`,
            );
          }

          return query.range(from, to);
        },
      ),

    listSubtaskSummaries: () =>
      fetchAllRows<SubtaskSummary & { parent_id: string }>((from, to) =>
        createClient()
          .from("tasks")
          .select("id, parent_id, is_completed")
          .not("parent_id", "is", null)
          .order("id", { ascending: true })
          .range(from, to),
      ),

    async getTask(id) {
      const res = await createClient()
        .from("tasks")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      return unwrap<Task | null>(res);
    },

    async listSubtasks(parentId, options) {
      // eslint-disable-next-line local/no-unbounded-supabase-select -- subtasks of one parent
      const base = createClient()
        .from("tasks")
        .select("*")
        .eq("parent_id", parentId);
      if (options?.ordered) {
        const res = await base
          .order("day_order", { ascending: true })
          .order("created_at", { ascending: true });
        return unwrap<Task[]>(res);
      }
      const res = await base;
      return unwrap<Task[]>(res);
    },

    async getMaxDayOrder(userId) {
      const { data } = await createClient()
        .from("tasks")
        .select("day_order")
        .eq("user_id", userId)
        .order("day_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as { day_order?: number } | null)?.day_order ?? -1;
    },

    async findOpenRecurringDuplicates({ userId, projectId, dueDateIso }) {
      let query = createClient()
        .from("tasks")
        .select("id, content")
        .eq("user_id", userId)
        .eq("due_date", dueDateIso)
        .eq("is_completed", false);
      query =
        projectId === null
          ? query.is("project_id", null)
          : query.eq("project_id", projectId);
      const res = await query.limit(500);
      return unwrap<Array<{ id: string; content: string | null }>>(res);
    },

    async createTask(
      input: Record<string, unknown>,
      options?: { returning?: boolean },
    ): Promise<Task & void> {
      if (options?.returning === false) {
        const res = await createClient().from("tasks").insert(input);
        if (
          res.error?.code === "23505" &&
          typeof input.id === "string" &&
          input.id.length > 0
        ) {
          const existing = await createClient()
            .from("tasks")
            .select("id")
            .eq("id", input.id)
            .maybeSingle();
          if (!existing.error && existing.data) {
            return undefined as unknown as Task & void;
          }
        }
        unwrapVoid(res);
        return undefined as unknown as Task & void;
      }
      return insertVersionedRecord<Task>("tasks", input) as Promise<
        Task & void
      >;
    },

    async createTasks(
      inputs: Record<string, unknown>[],
      options?: { returning?: boolean },
    ): Promise<Task[] & void> {
      if (inputs.length === 0) return [] as unknown as Task[] & void;
      const allHaveIds = inputs.every(
        (row) => typeof row.id === "string" && row.id.length > 0,
      );

      if (options?.returning === false) {
        if (!allHaveIds) {
          const res = await createClient().from("tasks").insert(inputs);
          unwrapVoid(res);
          return undefined as unknown as Task[] & void;
        }
        const uniqueIds = Array.from(
          new Set(inputs.map((r) => r.id as string)),
        );
        const res = await createClient()
          .from("tasks")
          .upsert(inputs, { onConflict: "id", ignoreDuplicates: true })
          .select("id");
        const inserted = unwrap<Array<{ id: string }>>(res);
        if (inserted.length < uniqueIds.length) {
          const fetched = await createClient()
            .from("tasks")
            .select("id")
            .in("id", uniqueIds)
            .limit(uniqueIds.length);
          const rows = unwrap<Array<{ id: string }>>(fetched);
          if (rows.length !== uniqueIds.length) {
            throw toAdapterError({
              message: `createTasks conflict check failed: expected ${uniqueIds.length} visible tasks, found ${rows.length}`,
              code: "23505",
            });
          }
        }
        return undefined as unknown as Task[] & void;
      }

      if (!allHaveIds) {
        const res = await createClient().from("tasks").insert(inputs).select();
        return unwrap<Task[]>(res) as Task[] & void;
      }

      const uniqueIds = Array.from(new Set(inputs.map((r) => r.id as string)));
      const res = await createClient()
        .from("tasks")
        .upsert(inputs, { onConflict: "id", ignoreDuplicates: true })
        .select();
      const inserted = unwrap<Task[]>(res);
      if (inserted.length < uniqueIds.length) {
        const fetched = await createClient()
          .from("tasks")
          .select("*")
          .in("id", uniqueIds)
          .limit(uniqueIds.length);
        const rows = unwrap<Task[]>(fetched);
        if (rows.length !== uniqueIds.length) {
          throw toAdapterError({
            message: `createTasks conflict check failed: expected ${uniqueIds.length} visible tasks, found ${rows.length}`,
            code: "23505",
          });
        }
        return rows as Task[] & void;
      }
      return inserted as Task[] & void;
    },

    async updateTask(id, updates, options) {
      return updateVersionedRecord<Task>("tasks", "task", id, updates, options);
    },

    async updateTasks(ids, updates) {
      if (ids.length === 0) return;
      const res = await createClient()
        .from("tasks")
        .update(updates)
        .in("id", ids);
      unwrapVoid(res);
    },

    async moveTasksToInbox(projectId) {
      const res = await createClient()
        .from("tasks")
        .update({ project_id: null })
        .eq("project_id", projectId);
      unwrapVoid(res);
    },

    async deleteTasksForProject(projectId) {
      const res = await createClient()
        .from("tasks")
        .delete()
        .eq("project_id", projectId);
      unwrapVoid(res);
    },

    async deleteCompletedTasks(userId) {
      const res = await createClient()
        .from("tasks")
        .delete()
        .eq("user_id", userId)
        .eq("is_completed", true);
      unwrapVoid(res);
    },

    async deleteTask(id) {
      const res = await createClient().from("tasks").delete().eq("id", id);
      unwrapVoid(res);
    },

    async deleteTasks(ids) {
      if (ids.length === 0) return;
      const res = await createClient().from("tasks").delete().in("id", ids);
      unwrapVoid(res);
    },

    listLabels: () =>
      fetchAllRows<LabelRecord>((from, to) =>
        createClient()
          .from("labels")
          .select("*")
          .order("name", { ascending: true })
          .range(from, to),
      ),

    async createLabel(input) {
      const res = await createClient()
        .from("labels")
        .insert(input)
        .select()
        .single();
      return unwrap<LabelRecord>(res);
    },

    listTaskLabels: () =>
      fetchAllRows<TaskLabelLink>((from, to) =>
        createClient()
          .from("task_labels")
          .select("task_id, label_id")
          .order("task_id", { ascending: true })
          .order("label_id", { ascending: true })
          .range(from, to),
      ),

    async upsertTaskLabels(rows) {
      if (rows.length === 0) return;
      const res = await createClient()
        .from("task_labels")
        .upsert(rows, { onConflict: "task_id,label_id" });
      unwrapVoid(res);
    },

    async deleteTaskLabelsForTask(taskId) {
      const res = await createClient()
        .from("task_labels")
        .delete()
        .eq("task_id", taskId);
      unwrapVoid(res);
    },

    listTasksByRemoteCalendar: (calendarId) =>
      fetchAllRows<Task>((from, to) =>
        createClient()
          .from("tasks")
          .select("*")
          .eq("remote_calendar_id", calendarId)
          .range(from, to),
      ),

    listPendingTasks: (calendarId) =>
      fetchAllRows<Task>((from, to) =>
        createClient()
          .from("tasks")
          .select("*")
          .eq("remote_calendar_id", calendarId)
          .in("sync_state", ["pending_create", "pending_update"])
          .range(from, to),
      ),

    async batchUpsertSyncedTasks(rows) {
      if (rows.length === 0) return;
      const res = await createClient()
        .from("tasks")
        .upsert(rows, { onConflict: "id" });
      unwrapVoid(res);
    },

    async compareAndClearTaskSyncState(id, expectedUpdatedAt, updates) {
      const { data, error } = await createClient()
        .from("tasks")
        .update(updates)
        .eq("id", id)
        .eq("updated_at", expectedUpdatedAt)
        .select("id");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },

    listPendingDeletes: (calendarId) =>
      fetchAllRows<CalDavPendingDelete>((from, to) =>
        createClient()
          .from("caldav_pending_deletes")
          .select("*")
          .eq("remote_calendar_id", calendarId)
          .order("created_at", { ascending: true })
          .range(from, to),
      ),

    async enqueuePendingDeletes(rows) {
      if (rows.length === 0) return;
      const {
        data: { user },
      } = await createClient().auth.getUser();
      if (!user) throw new Error("Not authenticated");
      const payload = rows.map((row) => ({ ...row, user_id: user.id }));
      const res = await createClient()
        .from("caldav_pending_deletes")
        .insert(payload);
      unwrapVoid(res);
    },

    async removePendingDelete(id) {
      const res = await createClient()
        .from("caldav_pending_deletes")
        .delete()
        .eq("id", id);
      unwrapVoid(res);
    },

    async unlinkProjectTasks(projectId) {
      const res = await createClient()
        .from("tasks")
        .update({
          remote_calendar_id: null,
          remote_id: null,
          etag: null,
          ics_uid: null,
          sync_state: null,
        })
        .eq("project_id", projectId);
      unwrapVoid(res);
    },
  },

  habits: {
    async listHabits(options) {
      // eslint-disable-next-line local/no-unbounded-supabase-select -- habit definitions, not entries
      let query = createClient().from("habits").select("*");
      if (options?.ordered !== false) {
        query = query.order("sort_order", { ascending: true });
      }
      if (!options?.includeArchived) {
        query = query.is("archived_at", null);
      }
      const res = await query;
      return unwrap<Habit[]>(res);
    },

    listHabitEntries: (habitIds) => {
      if (habitIds.length === 0) return Promise.resolve([]);
      return fetchAllRows<HabitEntry>((from, to) =>
        createClient()
          .from("habit_entries")
          .select("*")
          .in("habit_id", habitIds)
          .order("date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      );
    },

    async getMaxSortOrder(userId) {
      const { data } = await createClient()
        .from("habits")
        .select("sort_order")
        .eq("user_id", userId)
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as { sort_order?: number } | null)?.sort_order ?? -1;
    },

    async createHabit(input) {
      return insertVersionedRecord<Habit>("habits", input);
    },

    async updateHabit(id, updates, options) {
      return updateVersionedRecord<Habit>(
        "habits",
        "habit",
        id,
        updates,
        options,
      );
    },

    async deleteHabit(id) {
      const res = await createClient().from("habits").delete().eq("id", id);
      unwrapVoid(res);
    },

    async reorderHabits(updates) {
      const res = await createClient().rpc("reorder_habits", { updates });
      unwrapVoid(res);
    },

    async findHabitEntryId(habitId, date) {
      const res = await createClient()
        .from("habit_entries")
        .select("id")
        .eq("habit_id", habitId)
        .eq("date", date)
        .maybeSingle();
      const row = unwrap<{ id: string } | null>(res);
      return row?.id ?? null;
    },

    async findHabitEntryIds(habitIds, dates) {
      if (habitIds.length === 0 || dates.length === 0) return [];
      const res = await createClient()
        .from("habit_entries")
        .select("id, habit_id, date")
        .in("habit_id", habitIds)
        .in("date", dates)
        .limit(habitIds.length * dates.length);
      return unwrap<Array<{ id: string; habit_id: string; date: string }>>(res);
    },

    async upsertHabitEntry(input) {
      const res = await createClient()
        .from("habit_entries")
        .upsert(input, { onConflict: "habit_id,date" })
        .select()
        .single();
      return unwrap<HabitEntry>(res);
    },

    async insertHabitEntries(inputs) {
      if (inputs.length === 0) return;
      const res = await createClient().from("habit_entries").insert(inputs);
      unwrapVoid(res);
    },

    async upsertHabitEntries(inputs) {
      if (inputs.length === 0) return;
      const res = await createClient()
        .from("habit_entries")
        .upsert(inputs, { onConflict: "habit_id,date" });
      unwrapVoid(res);
    },

    async deleteHabitEntry(habitId, date) {
      const res = await createClient()
        .from("habit_entries")
        .delete()
        .eq("habit_id", habitId)
        .eq("date", date);
      unwrapVoid(res);
    },

    async deleteRestHabitEntries(habitIds, dates, restValue) {
      if (habitIds.length === 0 || dates.length === 0) return;
      const res = await createClient()
        .from("habit_entries")
        .delete()
        .in("habit_id", habitIds)
        .in("date", dates)
        .eq("value", restValue);
      unwrapVoid(res);
    },

    async createHabitImport(input) {
      const res = await createClient().from("habit_imports").insert(input);
      unwrapVoid(res);
    },
  },

  calendar: {
    listEvents: (options) =>
      fetchAllRows<CalendarEvent>((from, to) => {
        let query = createClient().from("calendar_events").select("*");
        if (options?.isArchived !== undefined) {
          query = query.eq("is_archived", options.isArchived);
        }
        if (options?.startIso) query = query.gte("end_time", options.startIso);
        if (options?.endIso) query = query.lte("start_time", options.endIso);
        return query
          .order("start_time", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
      }),

    listCalendarTasks: () =>
      fetchAllRows<CalendarTaskRow>((from, to) =>
        createClient()
          .from("tasks")
          .select("id, content, do_date, due_date, project_id, projects(color)")
          .or("do_date.not.is.null,due_date.not.is.null")
          .order("do_date", { ascending: true, nullsFirst: false })
          .order("due_date", { ascending: true, nullsFirst: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),

    async listIcsUids(userId) {
      const rows = await fetchAllRows<{ ics_uid: string | null }>((from, to) =>
        createClient()
          .from("calendar_events")
          .select("ics_uid")
          .eq("user_id", userId)
          .not("ics_uid", "is", null)
          .order("ics_uid", { ascending: true })
          .range(from, to),
      );
      return rows
        .map((r) => r.ics_uid)
        .filter((uid): uid is string => typeof uid === "string");
    },

    async getEvent(id) {
      const res = await createClient()
        .from("calendar_events")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      return unwrap<CalendarEvent | null>(res);
    },

    async createEvent(input) {
      return insertVersionedRecord<CalendarEvent>("calendar_events", input);
    },

    async updateEvent(id, updates, options) {
      return updateVersionedRecord<CalendarEvent>(
        "calendar_events",
        "event",
        id,
        updates,
        options,
      );
    },

    async deleteEvent(id) {
      const res = await createClient()
        .from("calendar_events")
        .delete()
        .eq("id", id);
      unwrapVoid(res);
    },

    async findFirstBidirectionalCalendarId(userId) {
      const { data } = await createClient()
        .from("external_calendars")
        .select("id")
        .eq("user_id", userId)
        .eq("sync_direction", "bidirectional")
        .eq("sync_enabled", true)
        .order("created_at", { ascending: true })
        .limit(1);
      return (data as Array<{ id: string }> | null)?.[0]?.id ?? null;
    },

    listExternalCalendars: () =>
      fetchAllRows<ExternalCalendar>((from, to) =>
        createClient()
          .from("external_calendars")
          .select("*")
          .order("created_at", { ascending: true })
          .range(from, to),
      ),

    async upsertExternalCalendar(input) {
      const res = await createClient().from("external_calendars").upsert(input);
      unwrapVoid(res);
    },

    async deleteExternalCalendar(id) {
      const res = await createClient()
        .from("external_calendars")
        .delete()
        .eq("id", id);
      unwrapVoid(res);
    },

    async getExternalCalendar(id) {
      const { data, error } = await createClient()
        .from("external_calendars")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return (data as ExternalCalendar | null) ?? null;
    },

    async updateExternalCalendar(id, patch) {
      const res = await createClient()
        .from("external_calendars")
        .update(patch)
        .eq("id", id);
      unwrapVoid(res);
    },

    listEventsByRemoteCalendar: (calendarId) =>
      fetchAllRows<CalendarEvent>((from, to) =>
        createClient()
          .from("calendar_events")
          .select("*")
          .eq("remote_calendar_id", calendarId)
          .order("id", { ascending: true })
          .range(from, to),
      ),

    listPendingEvents: (calendarId) =>
      fetchAllRows<CalendarEvent>((from, to) =>
        createClient()
          .from("calendar_events")
          .select("*")
          .eq("remote_calendar_id", calendarId)
          .not("sync_state", "is", null)
          .order("id", { ascending: true })
          .range(from, to),
      ),

    async batchUpsertEvents(rows) {
      if (rows.length === 0) return;
      const res = await createClient()
        .from("calendar_events")
        .upsert(rows, { onConflict: "id" });
      unwrapVoid(res);
    },

    async compareAndClearEventSyncState(id, expectedUpdatedAt, updates) {
      const { count, error } = await createClient()
        .from("calendar_events")
        .update(updates, { count: "exact" })
        .eq("id", id)
        .eq("updated_at", expectedUpdatedAt);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  },

  focus: {
    listFocusLogs: (options) =>
      fetchAllRows<FocusLog>((from, to) => {
        let query = createClient().from("focus_logs").select("*");
        if (options?.startIso)
          query = query.gte("start_time", options.startIso);
        if (options?.endIso) query = query.lte("start_time", options.endIso);
        query = query
          .order("start_time", { ascending: options?.ascending ?? false })
          .order("id", { ascending: true });
        if (options?.limit) {
          return query.range(from, Math.min(to, options.limit - 1));
        }
        return query.range(from, to);
      }),

    async hasFocusLog() {
      const res = await createClient().from("focus_logs").select("id").limit(1);
      const data = unwrap<Array<{ id: string }>>(res);
      return data.length > 0;
    },

    async countFocusLogsSince(startIso) {
      const { count, error } = await createClient()
        .from("focus_logs")
        .select("id", { count: "exact", head: true })
        .gte("start_time", startIso);
      if (error) throw toAdapterError(error);
      return count ?? 0;
    },

    async getFocusTotalSecondsSince(startIso) {
      const res = await createClient()
        .from("focus_logs")
        .select("duration_seconds")
        .gte("start_time", startIso)
        .limit(500);
      const data = unwrap<Array<{ duration_seconds: number | null }>>(res);
      return (data ?? []).reduce(
        (sum, row) => sum + (row.duration_seconds ?? 0),
        0,
      );
    },

    listCompletedTaskTimestamps: ({ startIso, userId }) =>
      fetchAllRows<{ completed_at: string | null }>((from, to) => {
        let query = createClient()
          .from("tasks")
          .select("completed_at")
          .eq("is_completed", true)
          .gte("completed_at", startIso);
        if (userId) {
          query = query.eq("user_id", userId);
        } else {
          query = query.order("completed_at", { ascending: true });
        }
        return query.order("id", { ascending: true }).range(from, to);
      }),

    listStatsTasks: (userId) =>
      fetchAllRows((from, to) =>
        createClient()
          .from("tasks")
          .select("is_completed, completed_at, project_id, priority")
          .eq("user_id", userId)
          .order("id", { ascending: true })
          .range(from, to),
      ),

    listStatsHabitEntries: (startDate) =>
      fetchAllRows((from, to) => {
        let q = createClient()
          .from("habit_entries")
          .select("habit_id, date, value")
          .order("date", { ascending: true })
          .order("id", { ascending: true });
        if (startDate) {
          q = q.gte("date", startDate);
        }
        return q.range(from, to);
      }),

    listStatsHabits: () =>
      fetchAllRows((from, to) =>
        createClient()
          .from("habits")
          .select("id, habit_type, target_type, target_value")
          .order("id", { ascending: true })
          .range(from, to),
      ),

    async createFocusLog(input) {
      const res = await createClient().from("focus_logs").insert(input);
      unwrapVoid(res);
    },

    async getTimerState(userId) {
      const res = await createClient()
        .from("user_timer_state")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();
      return unwrap<UserTimerStateRow | null>(res);
    },

    async upsertTimerState(row) {
      const res = await createClient()
        .from("user_timer_state")
        .upsert(row, { onConflict: "user_id" });
      unwrapVoid(res);
    },

    async updateTimerState(userId, updates) {
      const res = await createClient()
        .from("user_timer_state")
        .update(updates)
        .eq("user_id", userId);
      unwrapVoid(res);
    },

    async getServerNowMs() {
      const { data, error } = await createClient().rpc("server_now_ms");
      if (error) return null;
      const ms = Number(data);
      return Number.isFinite(ms) ? ms : null;
    },

    async claimTimerCompletion(userId, expectedEndsAt, nextState) {
      const res = await createClient()
        .from("user_timer_state")
        .update(
          nextState ?? {
            is_running: false,
            updated_at: new Date().toISOString(),
          },
        )
        .eq("user_id", userId)
        .eq("is_running", true)
        .eq("ends_at", expectedEndsAt)
        .select("id");
      const rows = unwrap<Array<{ id: string }>>(res);
      return rows.length > 0;
    },

    subscribeTimerUpdates(userId, onRemoteRow, onSubscribed) {
      const supabase = createClient();
      const channel = supabase
        .channel(`timer-sync:${userId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "user_timer_state",
          },
          (payload) => {
            if (payload.new && typeof payload.new === "object") {
              onRemoteRow(payload.new as Record<string, unknown>);
            }
          },
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            onSubscribed?.();
          }
        });
      return () => {
        void supabase.removeChannel(channel);
      };
    },
  },

  profile: {
    async getProfile(userId) {
      const res = await createClient()
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();
      return unwrap<Profile | null>(res);
    },

    async updateProfile(userId, updates) {
      const res = await createClient()
        .from("profiles")
        .update(updates)
        .eq("id", userId);
      unwrapVoid(res);
    },

    collectBackup: () => collectCloudBackup(createClient()),

    replaceBackup: (userId, data) =>
      replaceCloudBackup(createClient(), userId, data),

    async upsertBackupProfile(profile) {
      const res = await createClient().from("profiles").upsert([profile]);
      unwrapVoid(res);
    },

    async insertBackupRows(table, rows, options) {
      if (rows.length === 0) return;
      const supabase = createClient();
      const { error } = await supabase.from(table).insert(rows);
      if (error) {
        if (options?.ignoreDuplicateConflict && error.code === "23505") {
          for (const row of rows) {
            const { error: rowError } = await supabase.from(table).insert(row);
            if (rowError && rowError.code !== "23505") {
              throw toAdapterError(rowError);
            }
          }
          return;
        }
        throw toAdapterError(error);
      }
    },

    async clearAccountData(userId) {
      const supabase = createClient();
      const tables = [
        "tasks",
        "projects",
        "labels",
        "habits",
        "focus_logs",
        "calendar_events",
      ];
      for (const table of tables) {
        const { error } = await supabase
          .from(table)
          .delete()
          .eq("user_id", userId);
        if (error) throw toAdapterError(error);
      }
    },

    async syncPushSubscription(subscription) {
      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({ subscription }),
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to sync push subscription");
      }
      return response.json().catch(() => ({}));
    },

    async removePushSubscription(endpoint) {
      const response = await fetch(
        `/api/push/subscribe?endpoint=${encodeURIComponent(endpoint)}`,
        { method: "DELETE", keepalive: true },
      );
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.error || "Failed to remove push subscription",
        );
      }
      return response.json().catch(() => ({}));
    },

    async sendPushNotification(params) {
      const response = await fetch("/api/push/send", {
        method: "POST",
        body: JSON.stringify(params),
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.error ||
            `Failed to send push notification (${response.status})`,
        );
      }
      return (await response.json()) as SendPushResult;
    },

    getWebDavProxyPath(path = "") {
      const cleanPath = path.replace(/^\//, "");
      return cleanPath ? `/api/webdav/${cleanPath}` : "/api/webdav/";
    },

    getCalDavProxyBasePath() {
      return "/api/caldav";
    },
  },

  auth: {
    async getSession() {
      const { data, error } = await createClient().auth.getSession();
      if (error && typeof navigator !== "undefined" && !navigator.onLine) {
        throw error;
      }
      return (data.session as AuthSession | null) ?? null;
    },

    async getUserId() {
      const { data } = await createClient().auth.getSession();
      return data.session?.user?.id ?? null;
    },

    onAuthStateChange(cb) {
      const {
        data: { subscription },
      } = createClient().auth.onAuthStateChange((event, session) => {
        cb(event, (session as AuthSession | null) ?? null);
      });
      return () => subscription.unsubscribe();
    },

    async signInWithPassword(email, password, captchaToken) {
      return createClient().auth.signInWithPassword({
        email,
        password,
        options: captchaToken ? { captchaToken } : undefined,
      });
    },

    async signUpWithPassword(email, password, options) {
      return createClient().auth.signUp({
        email,
        password,
        options,
      });
    },

    async signOut(options) {
      return createClient().auth.signOut(options);
    },

    async updatePassword(password, nonce) {
      return createClient().auth.updateUser({ password, nonce });
    },

    async hasPassword() {
      const { data, error } = await createClient().rpc("has_password");
      if (error) throw new Error(error.message);
      return Boolean(data);
    },

    async signInWithOAuth(provider, redirectTo) {
      await createClient().auth.signInWithOAuth({
        provider,
        options: { redirectTo },
      });
    },

    async signInWithMagicLink(email, options) {
      return createClient().auth.signInWithOtp({ email, options });
    },

    async resendSignupConfirmation(email, options) {
      return createClient().auth.resend({
        type: "signup",
        email,
        options,
      });
    },

    async resetPasswordForEmail(email, options) {
      return createClient().auth.resetPasswordForEmail(email, options);
    },

    async reauthenticate() {
      return createClient().auth.reauthenticate();
    },

    async linkIdentity(options) {
      return createClient().auth.linkIdentity({
        provider: options.provider,
        options: {
          redirectTo: options.redirectTo,
          queryParams: options.queryParams,
        },
      });
    },

    async unlinkIdentity(identity) {
      return createClient().auth.unlinkIdentity(
        identity as Parameters<
          ReturnType<typeof createClient>["auth"]["unlinkIdentity"]
        >[0],
      );
    },

    async refreshSession() {
      const { data } = await createClient().auth.refreshSession();
      return (data.session as AuthSession | null) ?? null;
    },
  },
};
