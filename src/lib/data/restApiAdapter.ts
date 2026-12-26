import {
  RecordNotFoundError,
  VersionConflictError,
  type VersionedEntityType,
} from "./errors";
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
  pickBackupProfile,
  stripCalDavSyncState,
  type BackupData,
} from "@/lib/backup/types";
import { useLocationHistoryStore } from "@/lib/store/locationHistoryStore";
import type {
  AuthErrorLike,
  AuthSession,
  CalendarTaskRow,
  DataAdapter,
  DeploymentCapabilities,
  LabelRecord,
  SendPushResult,
  TaskLabelLink,
  UserTimerStateRow,
} from "./types";
import pkg from "../../../package.json";

export interface RestApiAdapterOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

interface PaginatedResponse<T> {
  data: T[];
  total: number;
}

const DEFAULT_PAGE_SIZE = 500;
const TIMER_POLL_MS = 5000;

async function runAuthAction(
  fn: () => Promise<void>,
): Promise<{ error: AuthErrorLike | null }> {
  try {
    await fn();
    return { error: null };
  } catch (err) {
    const error = err as AuthErrorLike & { status?: number };
    return {
      error: {
        message: error.message,
        code: error.code,
        status: error.status,
      },
    };
  }
}

export function createRestApiAdapter(
  options: RestApiAdapterOptions = {},
): DataAdapter {
  const baseUrl = options.baseUrl ?? "";
  const fetchFn = options.fetchImpl ?? fetch;
  const authListeners = new Set<
    (event: string, session: AuthSession | null) => void
  >();
  let inflightSubtaskSummaries: Promise<
    Array<SubtaskSummary & { parent_id: string }>
  > | null = null;
  let inflightTimerState: Promise<UserTimerStateRow | null> | null = null;

  async function requestJson<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await fetchFn(`${baseUrl}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });

    if (!res.ok) {
      let errMsg = `Request failed (${res.status})`;
      let code: string | undefined;
      let expectedVersion: number | undefined;
      let actualVersion: number | null | undefined;
      try {
        const body = (await res.json()) as {
          error?:
            | {
                code?: string;
                message?: string;
                expectedVersion?: number;
                actualVersion?: number | null;
              }
            | string;
        };
        if (typeof body.error === "string") {
          errMsg = body.error;
        } else if (body.error?.message) {
          errMsg = body.error.message;
          code = body.error.code;
          expectedVersion = body.error.expectedVersion;
          actualVersion = body.error.actualVersion;
        }
      } catch {}
      throw Object.assign(new Error(errMsg), {
        status: res.status,
        ...(code ? { code } : {}),
        ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        ...(actualVersion !== undefined ? { actualVersion } : {}),
      });
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  async function patchVersioned<T>(
    entityType: VersionedEntityType,
    path: string,
    id: string,
    updates: unknown,
    expectedVersion?: number,
  ): Promise<T> {
    try {
      const res = await requestJson<{ data: T }>(path, {
        method: "PATCH",
        ...(expectedVersion !== undefined
          ? { headers: { "If-Match": `"${expectedVersion}"` } }
          : {}),
        body: JSON.stringify(updates),
      });
      return res.data;
    } catch (err) {
      const e = err as {
        status?: number;
        code?: string;
        message?: string;
        expectedVersion?: number;
        actualVersion?: number | null;
      };
      if (e.status === 412 && e.code === "VERSION_CONFLICT") {
        throw new VersionConflictError({
          entityType,
          entityId: id,
          expectedVersion: e.expectedVersion ?? expectedVersion ?? 0,
          actualVersion: e.actualVersion ?? null,
          message: e.message,
        });
      }
      if (
        e.status === 404 &&
        e.code === "NOT_FOUND" &&
        expectedVersion !== undefined
      ) {
        throw new RecordNotFoundError({
          entityType,
          entityId: id,
          message: e.message,
        });
      }
      throw err;
    }
  }

  async function fetchAllPaginated<T>(
    buildPath: (limit: number, offset: number) => string,
  ): Promise<T[]> {
    const all: T[] = [];
    let offset = 0;
    while (true) {
      const res = await requestJson<
        PaginatedResponse<T> | { items: T[]; hasMore: boolean }
      >(buildPath(DEFAULT_PAGE_SIZE, offset));
      if ("items" in res) {
        all.push(...res.items);
        if (!res.hasMore || res.items.length === 0) {
          break;
        }
        offset += res.items.length;
        continue;
      }
      all.push(...res.data);
      if (all.length >= res.total || res.data.length < DEFAULT_PAGE_SIZE) {
        break;
      }
      offset += DEFAULT_PAGE_SIZE;
    }
    return all;
  }

  function notifyAuthListeners(event: string, session: AuthSession | null) {
    for (const cb of authListeners) {
      cb(event, session);
    }
  }

  const adapter: DataAdapter = {
    async getCapabilities(): Promise<DeploymentCapabilities> {
      return requestJson<DeploymentCapabilities>("/api/v1/capabilities");
    },

    tasks: {
      async listProjects(opts) {
        const qs = new URLSearchParams();
        if (opts?.isArchived !== undefined) {
          qs.set("isArchived", String(opts.isArchived));
        }
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        const res = await requestJson<PaginatedResponse<Project>>(
          `/api/v1/projects${suffix}`,
        );
        return res.data;
      },

      async getProject(id) {
        try {
          const res = await requestJson<{ data: Project }>(
            `/api/v1/projects/${encodeURIComponent(id)}`,
          );
          return res.data;
        } catch (err) {
          if ((err as { status?: number }).status === 404) return null;
          throw err;
        }
      },

      async getInboxProject() {
        const res = await requestJson<{ data: Project | null }>(
          "/api/v1/projects/inbox",
        );
        return res.data;
      },

      async createProject(input) {
        const res = await requestJson<{ data: Project }>("/api/v1/projects", {
          method: "POST",
          body: JSON.stringify(input),
        });
        return res.data;
      },

      async updateProject(id, updates, options) {
        return patchVersioned<Project>(
          "project",
          `/api/v1/projects/${encodeURIComponent(id)}`,
          id,
          updates,
          options?.expectedVersion,
        );
      },

      async deleteProject(id) {
        await requestJson(`/api/v1/projects/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      },

      async deleteProjects(ids) {
        if (ids.length === 0) return;
        await requestJson("/api/v1/projects/batch-delete", {
          method: "POST",
          body: JSON.stringify({ ids }),
        });
      },

      listTasks(opts) {
        return fetchAllPaginated<
          Task & { projects?: { is_archived: boolean } | null }
        >((limit, offset) => {
          const qs = new URLSearchParams();
          qs.set("limit", String(limit));
          qs.set("offset", String(offset));
          if (opts?.projectId !== undefined && opts.projectId !== null) {
            qs.set("projectId", opts.projectId);
          }
          if (opts?.filter) qs.set("filter", opts.filter);
          if (opts?.showCompleted !== undefined) {
            qs.set("showCompleted", String(opts.showCompleted));
          }
          if (opts?.includeSubtasks !== undefined) {
            qs.set("includeSubtasks", String(opts.includeSubtasks));
          }
          if (opts?.seriesId) qs.set("seriesId", opts.seriesId);
          if (opts?.focusPicker) {
            qs.set("focusStart", opts.focusPicker.startISO);
            qs.set("focusEnd", opts.focusPicker.endISO);
          }
          return `/api/v1/tasks?${qs.toString()}`;
        });
      },

      listSubtaskSummaries() {
        if (!inflightSubtaskSummaries) {
          inflightSubtaskSummaries = requestJson<{
            data: Array<SubtaskSummary & { parent_id: string }>;
          }>("/api/v1/tasks/subtask-summaries")
            .then((res) => res.data)
            .finally(() => {
              inflightSubtaskSummaries = null;
            });
        }
        return inflightSubtaskSummaries;
      },

      async getTask(id) {
        try {
          const res = await requestJson<{ data: Task }>(
            `/api/v1/tasks/${encodeURIComponent(id)}`,
          );
          return res.data;
        } catch (err) {
          if ((err as { status?: number }).status === 404) return null;
          throw err;
        }
      },

      async listSubtasks(parentId, opts) {
        const qs = opts?.ordered ? "?ordered=true" : "";
        const res = await requestJson<{ data: Task[] }>(
          `/api/v1/tasks/${encodeURIComponent(parentId)}/subtasks${qs}`,
        );
        return res.data;
      },

      async getMaxDayOrder() {
        const res = await requestJson<{ maxDayOrder: number }>(
          "/api/v1/tasks/max-day-order",
        );
        return res.maxDayOrder;
      },

      async findOpenRecurringDuplicates({ projectId, dueDateIso }) {
        const qs = new URLSearchParams({
          projectId: projectId === null ? "null" : projectId,
          dueDateIso,
        });
        const res = await requestJson<{
          data: Array<{ id: string; content: string | null }>;
        }>(`/api/v1/tasks/recurring-duplicates?${qs.toString()}`);
        return res.data;
      },

      async createTask(input: Record<string, unknown>): Promise<Task & void> {
        const res = await requestJson<{ data: Task }>("/api/v1/tasks", {
          method: "POST",
          body: JSON.stringify(input),
        });
        return res.data as Task & void;
      },

      async createTasks(
        inputs: Record<string, unknown>[],
      ): Promise<Task[] & void> {
        if (inputs.length === 0) return [] as unknown as Task[] & void;
        const res = await requestJson<{ data: Task[] }>("/api/v1/tasks/batch", {
          method: "POST",
          body: JSON.stringify({ tasks: inputs }),
        });
        return res.data as Task[] & void;
      },

      async updateTask(id, updates, options) {
        return patchVersioned<Task>(
          "task",
          `/api/v1/tasks/${encodeURIComponent(id)}`,
          id,
          updates,
          options?.expectedVersion,
        );
      },

      async updateTasks(ids, updates) {
        if (ids.length === 0) return;
        await requestJson("/api/v1/tasks/batch-update", {
          method: "POST",
          body: JSON.stringify({ ids, updates }),
        });
      },

      async moveTasksToInbox(projectId) {
        await requestJson("/api/v1/tasks/move-to-inbox", {
          method: "POST",
          body: JSON.stringify({ projectId }),
        });
      },

      async deleteTasksForProject(projectId) {
        await requestJson(
          `/api/v1/tasks/by-project/${encodeURIComponent(projectId)}`,
          { method: "DELETE" },
        );
      },

      async deleteCompletedTasks() {
        await requestJson("/api/v1/tasks/completed", { method: "DELETE" });
      },

      async deleteTask(id) {
        await requestJson(`/api/v1/tasks/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      },

      async deleteTasks(ids) {
        if (ids.length === 0) return;
        await requestJson("/api/v1/tasks/batch-delete", {
          method: "POST",
          body: JSON.stringify({ ids }),
        });
      },

      listLabels() {
        return fetchAllPaginated<LabelRecord>(
          (limit, offset) => `/api/v1/labels?limit=${limit}&offset=${offset}`,
        );
      },

      async createLabel(input) {
        const res = await requestJson<{ data: LabelRecord }>("/api/v1/labels", {
          method: "POST",
          body: JSON.stringify(input),
        });
        return res.data;
      },

      listTaskLabels() {
        return fetchAllPaginated<TaskLabelLink>(
          (limit, offset) =>
            `/api/v1/task-labels?limit=${limit}&offset=${offset}`,
        );
      },

      async upsertTaskLabels(rows) {
        if (rows.length === 0) return;
        await requestJson("/api/v1/task-labels", {
          method: "POST",
          body: JSON.stringify({ rows }),
        });
      },

      async deleteTaskLabelsForTask(taskId) {
        await requestJson(`/api/v1/task-labels/${encodeURIComponent(taskId)}`, {
          method: "DELETE",
        });
      },

      listTasksByRemoteCalendar(calendarId) {
        return fetchAllPaginated<Task>((limit, offset) => {
          const qs = new URLSearchParams({
            remoteCalendarId: calendarId,
            pendingOnly: "false",
            limit: String(limit),
            offset: String(offset),
          });
          return `/api/v1/tasks?${qs.toString()}`;
        });
      },

      listPendingTasks(calendarId) {
        return fetchAllPaginated<Task>((limit, offset) => {
          const qs = new URLSearchParams({
            remoteCalendarId: calendarId,
            pendingOnly: "true",
            limit: String(limit),
            offset: String(offset),
          });
          return `/api/v1/tasks?${qs.toString()}`;
        });
      },

      async batchUpsertSyncedTasks(rows) {
        if (rows.length === 0) return;
        await requestJson("/api/v1/tasks/batch-upsert", {
          method: "POST",
          body: JSON.stringify({ rows }),
        });
      },

      async compareAndClearTaskSyncState(id, expectedUpdatedAt, updates) {
        const res = await requestJson<{ updated: boolean }>(
          `/api/v1/tasks/${encodeURIComponent(id)}/cas-clear-sync`,
          {
            method: "POST",
            body: JSON.stringify({ expectedUpdatedAt, updates }),
          },
        );
        return res.updated;
      },

      async listPendingDeletes(calendarId) {
        const qs = new URLSearchParams({ remoteCalendarId: calendarId });
        const res = await requestJson<{ items: CalDavPendingDelete[] }>(
          `/api/v1/tasks/pending-deletes?${qs.toString()}`,
        );
        return res.items;
      },

      async enqueuePendingDeletes(rows) {
        if (rows.length === 0) return;
        await requestJson("/api/v1/tasks/pending-deletes", {
          method: "POST",
          body: JSON.stringify({ rows }),
        });
      },

      async removePendingDelete(id) {
        await requestJson(
          `/api/v1/tasks/pending-deletes/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
      },

      async unlinkProjectTasks(projectId) {
        await requestJson(
          `/api/v1/tasks/unlink-project/${encodeURIComponent(projectId)}`,
          { method: "POST" },
        );
      },
    },

    habits: {
      listHabits(opts) {
        return fetchAllPaginated<Habit>((limit, offset) => {
          const qs = new URLSearchParams({
            limit: String(limit),
            offset: String(offset),
          });
          if (opts?.includeArchived !== undefined) {
            qs.set("includeArchived", String(opts.includeArchived));
          }
          if (opts?.ordered !== undefined) {
            qs.set("ordered", String(opts.ordered));
          }
          return `/api/v1/habits?${qs.toString()}`;
        });
      },

      listHabitEntries(habitIds) {
        if (habitIds.length === 0) return Promise.resolve([]);
        return fetchAllPaginated<HabitEntry>((limit, offset) => {
          const qs = new URLSearchParams({
            limit: String(limit),
            offset: String(offset),
            habitIds: habitIds.join(","),
          });
          return `/api/v1/habit-entries?${qs.toString()}`;
        });
      },

      async getMaxSortOrder() {
        const res = await requestJson<{ maxSortOrder: number }>(
          "/api/v1/habits/max-sort-order",
        );
        return res.maxSortOrder;
      },

      async createHabit(input) {
        const res = await requestJson<{ data: Habit }>("/api/v1/habits", {
          method: "POST",
          body: JSON.stringify(input),
        });
        return res.data;
      },

      async updateHabit(id, updates, options) {
        return patchVersioned<Habit>(
          "habit",
          `/api/v1/habits/${encodeURIComponent(id)}`,
          id,
          updates,
          options?.expectedVersion,
        );
      },

      async deleteHabit(id) {
        await requestJson(`/api/v1/habits/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      },

      async reorderHabits(updates) {
        await requestJson("/api/v1/habits/reorder", {
          method: "POST",
          body: JSON.stringify({ updates }),
        });
      },

      async findHabitEntryId(habitId, date) {
        const res = await requestJson<{ id: string | null }>(
          "/api/v1/habit-entries/find-id",
          {
            method: "POST",
            body: JSON.stringify({ habitId, date }),
          },
        );
        return res.id;
      },

      async findHabitEntryIds(habitIds, dates) {
        if (habitIds.length === 0 || dates.length === 0) return [];
        const res = await requestJson<{
          data: Array<{ id: string; habit_id: string; date: string }>;
        }>("/api/v1/habit-entries/find-ids", {
          method: "POST",
          body: JSON.stringify({ habitIds, dates }),
        });
        return res.data;
      },

      async upsertHabitEntry(input) {
        const res = await requestJson<{ data: HabitEntry }>(
          "/api/v1/habit-entries",
          {
            method: "POST",
            body: JSON.stringify(input),
          },
        );
        return res.data;
      },

      async insertHabitEntries(inputs) {
        if (inputs.length === 0) return;
        await requestJson("/api/v1/habit-entries", {
          method: "POST",
          body: JSON.stringify({ mode: "insert", inputs }),
        });
      },

      async upsertHabitEntries(inputs) {
        if (inputs.length === 0) return;
        await requestJson("/api/v1/habit-entries", {
          method: "POST",
          body: JSON.stringify({ mode: "upsert", inputs }),
        });
      },

      async deleteHabitEntry(habitId, date) {
        const qs = new URLSearchParams({ habitId, date });
        await requestJson(`/api/v1/habit-entries?${qs.toString()}`, {
          method: "DELETE",
        });
      },

      async deleteRestHabitEntries(habitIds, dates, restValue) {
        if (habitIds.length === 0 || dates.length === 0) return;
        await requestJson("/api/v1/habit-entries/delete-rest", {
          method: "POST",
          body: JSON.stringify({ habitIds, dates, restValue }),
        });
      },

      async createHabitImport(input) {
        await requestJson("/api/v1/habit-imports", {
          method: "POST",
          body: JSON.stringify(input),
        });
      },
    },

    calendar: {
      listEvents(opts) {
        return fetchAllPaginated<CalendarEvent>((limit, offset) => {
          const qs = new URLSearchParams({
            limit: String(limit),
            offset: String(offset),
          });
          if (opts?.startIso) qs.set("startIso", opts.startIso);
          if (opts?.endIso) qs.set("endIso", opts.endIso);
          if (opts?.isArchived !== undefined) {
            qs.set("isArchived", String(opts.isArchived));
          }
          return `/api/v1/events?${qs.toString()}`;
        });
      },

      async listCalendarTasks() {
        const res = await requestJson<{ data: CalendarTaskRow[] }>(
          "/api/v1/events/calendar-tasks",
        );
        return res.data;
      },

      async listIcsUids() {
        const res = await requestJson<{ data: string[] }>(
          "/api/v1/events/ics-uids",
        );
        return res.data;
      },

      async getEvent(id) {
        try {
          const res = await requestJson<{ data: CalendarEvent }>(
            `/api/v1/events/${encodeURIComponent(id)}`,
          );
          return res.data;
        } catch (err) {
          if ((err as { status?: number }).status === 404) return null;
          throw err;
        }
      },

      async createEvent(input) {
        const res = await requestJson<{ data: CalendarEvent }>(
          "/api/v1/events",
          {
            method: "POST",
            body: JSON.stringify(input),
          },
        );
        return res.data;
      },

      async updateEvent(id, updates, options) {
        return patchVersioned<CalendarEvent>(
          "event",
          `/api/v1/events/${encodeURIComponent(id)}`,
          id,
          updates,
          options?.expectedVersion,
        );
      },

      async deleteEvent(id) {
        await requestJson(`/api/v1/events/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      },

      async findFirstBidirectionalCalendarId() {
        const res = await requestJson<{ id: string | null }>(
          "/api/v1/external-calendars/first-bidirectional",
        );
        return res.id;
      },

      listExternalCalendars() {
        return fetchAllPaginated<ExternalCalendar>(
          (limit, offset) =>
            `/api/v1/external-calendars?limit=${limit}&offset=${offset}`,
        );
      },

      async upsertExternalCalendar(input) {
        await requestJson("/api/v1/external-calendars", {
          method: "POST",
          body: JSON.stringify(input),
        });
      },

      async deleteExternalCalendar(id) {
        await requestJson(
          `/api/v1/external-calendars/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
      },

      async getExternalCalendar(id) {
        return requestJson<ExternalCalendar | null>(
          `/api/v1/external-calendars/${encodeURIComponent(id)}`,
        );
      },

      async updateExternalCalendar(id, patch) {
        await requestJson(
          `/api/v1/external-calendars/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            body: JSON.stringify(patch),
          },
        );
      },

      listEventsByRemoteCalendar(calendarId) {
        return fetchAllPaginated<CalendarEvent>((limit, offset) => {
          const qs = new URLSearchParams({
            remoteCalendarId: calendarId,
            pendingOnly: "false",
            limit: String(limit),
            offset: String(offset),
          });
          return `/api/v1/events?${qs.toString()}`;
        });
      },

      listPendingEvents(calendarId) {
        return fetchAllPaginated<CalendarEvent>((limit, offset) => {
          const qs = new URLSearchParams({
            remoteCalendarId: calendarId,
            pendingOnly: "true",
            limit: String(limit),
            offset: String(offset),
          });
          return `/api/v1/events?${qs.toString()}`;
        });
      },

      async batchUpsertEvents(rows) {
        if (rows.length === 0) return;
        await requestJson("/api/v1/events/batch-upsert", {
          method: "POST",
          body: JSON.stringify({ rows }),
        });
      },

      async compareAndClearEventSyncState(id, expectedUpdatedAt, updates) {
        const res = await requestJson<{ updated: boolean }>(
          `/api/v1/events/${encodeURIComponent(id)}/cas-clear-sync`,
          {
            method: "POST",
            body: JSON.stringify({ expectedUpdatedAt, updates }),
          },
        );
        return res.updated;
      },
    },

    focus: {
      listFocusLogs(opts) {
        return fetchAllPaginated<FocusLog>((limit, offset) => {
          const qs = new URLSearchParams({
            limit: String(opts?.limit ?? limit),
            offset: String(offset),
          });
          if (opts?.startIso) qs.set("startIso", opts.startIso);
          if (opts?.endIso) qs.set("endIso", opts.endIso);
          if (opts?.ascending !== undefined) {
            qs.set("ascending", String(opts.ascending));
          }
          return `/api/v1/focus-logs?${qs.toString()}`;
        });
      },

      async hasFocusLog() {
        const res = await requestJson<{ hasFocusLog: boolean }>(
          "/api/v1/focus-logs/summary",
        );
        return res.hasFocusLog;
      },

      async countFocusLogsSince(startIso) {
        const qs = new URLSearchParams({ startIso });
        const res = await requestJson<{ count: number }>(
          `/api/v1/focus-logs/summary?${qs.toString()}`,
        );
        return res.count;
      },

      async getFocusTotalSecondsSince(startIso) {
        const qs = new URLSearchParams({ startIso });
        const res = await requestJson<{ totalSeconds: number }>(
          `/api/v1/focus-logs/summary?${qs.toString()}`,
        );
        return res.totalSeconds;
      },

      async listCompletedTaskTimestamps({ startIso }) {
        const qs = new URLSearchParams({ startIso });
        const res = await requestJson<{
          completedTaskTimestamps: Array<{ completed_at: string | null }>;
        }>(`/api/v1/focus-logs/stats?${qs.toString()}`);
        return res.completedTaskTimestamps;
      },

      async listStatsTasks() {
        const res = await requestJson<{
          statsTasks: Array<{
            is_completed: boolean;
            completed_at: string | null;
            project_id: string | null;
            priority: 1 | 2 | 3 | 4;
          }>;
        }>("/api/v1/focus-logs/stats");
        return res.statsTasks;
      },

      async listStatsHabitEntries(startDate) {
        const qs = startDate
          ? `?${new URLSearchParams({ habitStartDate: startDate }).toString()}`
          : "";
        const res = await requestJson<{
          statsHabitEntries: Array<{
            habit_id: string;
            date: string;
            value: number;
          }>;
        }>(`/api/v1/focus-logs/stats${qs}`);
        return res.statsHabitEntries;
      },

      async listStatsHabits() {
        const res = await requestJson<{
          statsHabits: Array<{
            id: string;
            habit_type: Habit["habit_type"];
            target_type: Habit["target_type"];
            target_value: number | null;
          }>;
        }>("/api/v1/focus-logs/stats");
        return res.statsHabits;
      },

      async createFocusLog(input) {
        await requestJson("/api/v1/focus-logs", {
          method: "POST",
          body: JSON.stringify(input),
        });
      },

      getTimerState() {
        if (!inflightTimerState) {
          inflightTimerState = requestJson<{
            data: UserTimerStateRow | null;
          }>("/api/v1/timer")
            .then((res) => res.data)
            .finally(() => {
              inflightTimerState = null;
            });
        }
        return inflightTimerState;
      },

      async upsertTimerState(row) {
        await requestJson("/api/v1/timer", {
          method: "PUT",
          body: JSON.stringify(row),
        });
      },

      async updateTimerState(_userId, updates) {
        await requestJson("/api/v1/timer", {
          method: "PATCH",
          body: JSON.stringify(updates),
        });
      },

      async getServerNowMs() {
        try {
          const res = await requestJson<{ server_now_ms: number }>(
            "/api/v1/timer/now",
          );
          return Number.isFinite(res.server_now_ms) ? res.server_now_ms : null;
        } catch {
          return null;
        }
      },

      async claimTimerCompletion(_userId, expectedEndsAt, nextState) {
        const res = await requestJson<{ claimed: boolean }>(
          "/api/v1/timer/claim",
          {
            method: "POST",
            body: JSON.stringify({ expectedEndsAt, nextState }),
          },
        );
        return res.claimed;
      },

      subscribeTimerUpdates(_userId, onRemoteRow, onSubscribed) {
        let active = true;
        let pollTimer: ReturnType<typeof setInterval> | null = null;

        const stopPolling = () => {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };

        const syncOnce = async () => {
          if (!active) return;
          try {
            const row = await adapter.focus.getTimerState(_userId);
            if (!active || !row) return;
            onRemoteRow(row);
            if (row.is_running === true) {
              if (!pollTimer) {
                pollTimer = setInterval(() => {
                  void syncOnce();
                }, TIMER_POLL_MS);
              }
            } else {
              stopPolling();
            }
          } catch {
            // Transient poll failure; next visibility/online event retries.
          }
        };

        const onVisibility = () => {
          if (
            typeof document !== "undefined" &&
            document.visibilityState === "visible"
          ) {
            void syncOnce();
          }
        };
        const onOnline = () => {
          void syncOnce();
        };

        if (typeof document !== "undefined") {
          document.addEventListener("visibilitychange", onVisibility);
        }
        if (typeof window !== "undefined") {
          window.addEventListener("online", onOnline);
        }

        queueMicrotask(() => {
          if (!active) return;
          onSubscribed?.();
          void syncOnce();
        });

        return () => {
          active = false;
          stopPolling();
          if (typeof document !== "undefined") {
            document.removeEventListener("visibilitychange", onVisibility);
          }
          if (typeof window !== "undefined") {
            window.removeEventListener("online", onOnline);
          }
        };
      },
    },

    profile: {
      async getProfile() {
        const res = await requestJson<{ data: Profile | null }>(
          "/api/v1/profile",
        );
        return res.data;
      },

      async updateProfile(_userId, updates) {
        await requestJson("/api/v1/profile", {
          method: "PATCH",
          body: JSON.stringify(updates),
        });
      },

      async collectBackup() {
        const [
          tasks,
          projects,
          labels,
          task_labels,
          habits,
          focus_logs,
          events,
          profile,
        ] = await Promise.all([
          adapter.tasks.listTasks(),
          adapter.tasks.listProjects(),
          adapter.tasks.listLabels(),
          adapter.tasks.listTaskLabels(),
          adapter.habits.listHabits({ includeArchived: true }),
          adapter.focus.listFocusLogs({ ascending: true }),
          adapter.calendar.listEvents(),
          adapter.profile.getProfile(""),
        ]);

        const habit_entries =
          habits.length > 0
            ? await adapter.habits.listHabitEntries(habits.map((h) => h.id))
            : [];

        return {
          metadata: {
            version: 2,
            appVersion: pkg.version,
            exportedAt: new Date().toISOString(),
          },
          tasks,
          projects,
          habits,
          habit_entries,
          focus_logs,
          events,
          labels: labels.map((l) => ({
            id: l.id,
            user_id: l.user_id ?? profile?.id ?? "",
            name: l.name,
            color: l.color ?? "#D0BCFF",
            created_at: l.created_at ?? new Date().toISOString(),
          })),
          task_labels: task_labels.map((tl) => ({
            task_id: tl.task_id,
            label_id: tl.label_id,
            created_at: new Date().toISOString(),
          })),
          profiles: profile ? [pickBackupProfile(profile)] : [],
          location_history: useLocationHistoryStore.getState().locations,
        };
      },

      async replaceBackup(userId, data: BackupData) {
        await adapter.profile.clearAccountData(userId);
        let restored = 0;
        const mapUser = <T extends Record<string, unknown>>(rows: T[]) =>
          rows.map((r) => ({ ...r, user_id: userId }));

        if (data.profiles?.length) {
          await adapter.profile.upsertBackupProfile({
            ...data.profiles[0],
            id: userId,
          });
        }

        const tables: Array<[string, Record<string, unknown>[]]> = [
          [
            "projects",
            mapUser(data.projects as unknown as Record<string, unknown>[]),
          ],
          [
            "labels",
            mapUser(
              (data.labels ?? []) as unknown as Record<string, unknown>[],
            ),
          ],
          [
            "tasks",
            mapUser(data.tasks as unknown as Record<string, unknown>[]).map(
              stripCalDavSyncState,
            ),
          ],
          [
            "task_labels",
            (data.task_labels ?? []) as unknown as Record<string, unknown>[],
          ],
          [
            "habits",
            mapUser(data.habits as unknown as Record<string, unknown>[]),
          ],
          [
            "habit_entries",
            data.habit_entries as unknown as Record<string, unknown>[],
          ],
          [
            "focus_logs",
            mapUser(data.focus_logs as unknown as Record<string, unknown>[]),
          ],
          [
            "calendar_events",
            mapUser(data.events as unknown as Record<string, unknown>[]).map(
              stripCalDavSyncState,
            ),
          ],
        ];

        for (const [table, rows] of tables) {
          if (rows.length === 0) continue;
          await adapter.profile.insertBackupRows(table, rows);
          restored += rows.length;
        }
        return restored;
      },

      async upsertBackupProfile(profile) {
        await requestJson("/api/v1/profile/backup-profile", {
          method: "POST",
          body: JSON.stringify(profile),
        });
      },

      async insertBackupRows(table, rows) {
        if (rows.length === 0) return;
        switch (table) {
          case "projects":
            for (const r of rows) await adapter.tasks.createProject(r);
            break;
          case "labels":
            for (const r of rows) await adapter.tasks.createLabel(r);
            break;
          case "tasks":
            for (let i = 0; i < rows.length; i += 500) {
              await adapter.tasks.createTasks(rows.slice(i, i + 500));
            }
            break;
          case "task_labels":
            await adapter.tasks.upsertTaskLabels(
              rows as unknown as TaskLabelLink[],
            );
            break;
          case "habits":
            for (const r of rows) await adapter.habits.createHabit(r);
            break;
          case "habit_entries":
            await adapter.habits.upsertHabitEntries(rows);
            break;
          case "focus_logs":
            for (const r of rows) await adapter.focus.createFocusLog(r);
            break;
          case "calendar_events":
            for (const r of rows) await adapter.calendar.createEvent(r);
            break;
        }
      },

      async clearAccountData() {
        await requestJson("/api/v1/profile/clear", { method: "POST" });
      },

      async syncPushSubscription(subscription) {
        return requestJson("/api/v1/push/subscribe", {
          method: "POST",
          body: JSON.stringify({ subscription }),
        });
      },

      async removePushSubscription(endpoint) {
        return requestJson(
          `/api/v1/push/subscribe?endpoint=${encodeURIComponent(endpoint)}`,
          { method: "DELETE" },
        );
      },

      async sendPushNotification(params) {
        return requestJson<SendPushResult>("/api/v1/push/send", {
          method: "POST",
          body: JSON.stringify(params),
        });
      },

      getWebDavProxyPath(path = "") {
        const cleanPath = path.replace(/^\//, "");
        return cleanPath ? `/api/v1/webdav/${cleanPath}` : "/api/v1/webdav/";
      },

      getCalDavProxyBasePath() {
        return "/api/v1/caldav";
      },
    },

    auth: {
      async getSession() {
        const res = await requestJson<{ session: AuthSession | null }>(
          "/api/v1/auth/session",
        );
        return res.session;
      },

      async getUserId() {
        const session = await adapter.auth.getSession();
        return session?.user?.id ?? null;
      },

      onAuthStateChange(cb) {
        authListeners.add(cb);
        return () => {
          authListeners.delete(cb);
        };
      },

      async signInWithPassword(email, password) {
        return runAuthAction(async () => {
          await requestJson("/api/v1/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password }),
          });
          const session = await adapter.auth.getSession();
          notifyAuthListeners("SIGNED_IN", session);
        });
      },

      async signUpWithPassword(email, password) {
        return adapter.auth.setupOwner!(email, password);
      },

      async setupOwner(email, password) {
        return runAuthAction(async () => {
          await requestJson("/api/v1/auth/setup", {
            method: "POST",
            body: JSON.stringify({ email, password }),
          });
          const session = await adapter.auth.getSession();
          notifyAuthListeners("SIGNED_IN", session);
        });
      },

      async signOut() {
        return runAuthAction(async () => {
          await requestJson("/api/v1/auth/logout", { method: "POST" });
          notifyAuthListeners("SIGNED_OUT", null);
        });
      },

      async updatePassword(password, reauth) {
        return runAuthAction(async () => {
          await requestJson("/api/v1/auth/change-password", {
            method: "POST",
            body: JSON.stringify({
              password,
              currentPassword: reauth?.currentPassword,
            }),
          });
        });
      },

      async hasPassword() {
        return true;
      },
    },
  };

  return adapter;
}

export const restApiAdapter: DataAdapter = createRestApiAdapter();
