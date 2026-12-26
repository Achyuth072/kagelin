import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  CrossUserConflictError,
  RecordNotFoundError,
  VersionConflictError,
} from "@/lib/data/errors";
import type {
  CalDavPendingDelete,
  DayPart,
  Project,
  SubtaskSummary,
  Task,
} from "@/lib/types/task";
import { resolveTaskDayPart, syncDayPartWrite } from "@/lib/utils/day-part";
import type { LabelRecord, TaskLabelLink } from "@/lib/data/types";
import {
  clampPagination,
  fromBool,
  newId,
  nowIso,
  parseJson,
  stringifyJson,
  toBool,
  withImmediateTx,
} from "./shared";
import {
  cancelTaskNotifications,
  syncTaskNotifications,
} from "./notifications";

function mapProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    name: (row.name as string | null) ?? null,
    color: String(row.color ?? "#D0BCFF"),
    view_style: (row.view_style as "list" | "board") ?? "list",
    is_inbox: toBool(row.is_inbox),
    is_archived: toBool(row.is_archived),
    version: Number(row.version ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapTask(
  row: Record<string, unknown>,
): Task & { projects?: { is_archived: boolean } | null } {
  const base: Task & { projects?: { is_archived: boolean } | null } = {
    id: String(row.id),
    user_id: String(row.user_id),
    project_id: (row.project_id as string | null) ?? null,
    parent_id: (row.parent_id as string | null) ?? null,
    content: (row.content as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    priority: (Number(row.priority ?? 4) as 1 | 2 | 3 | 4) ?? 4,
    due_date: (row.due_date as string | null) ?? null,
    do_date: (row.do_date as string | null) ?? null,
    postpone_count: Number(row.postpone_count ?? 0),
    original_do_date: (row.original_do_date as string | null) ?? null,
    day_part: resolveTaskDayPart({
      day_part: (row.day_part as DayPart | null | undefined) ?? null,
      is_evening: toBool(row.is_evening),
    }),
    is_evening: toBool(row.is_evening),
    is_completed: toBool(row.is_completed),
    completed_at: (row.completed_at as string | null) ?? null,
    day_order: Number(row.day_order ?? 0),
    recurrence: parseJson(row.recurrence, null),
    recurring_series_id: (row.recurring_series_id as string | null) ?? null,
    reminder_days:
      row.reminder_days !== undefined && row.reminder_days !== null
        ? Number(row.reminder_days)
        : 127,
    google_event_id: (row.google_event_id as string | null) ?? null,
    google_etag: (row.google_etag as string | null) ?? null,
    remote_calendar_id: (row.remote_calendar_id as string | null) ?? null,
    remote_id: (row.remote_id as string | null) ?? null,
    etag: (row.etag as string | null) ?? null,
    ics_uid: (row.ics_uid as string | null) ?? null,
    sync_state: (row.sync_state as Task["sync_state"]) ?? null,
    version: Number(row.version ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };

  if ("project_is_archived" in row && row.project_is_archived !== undefined) {
    base.projects =
      row.project_is_archived === null
        ? null
        : { is_archived: toBool(row.project_is_archived) };
  }

  return base;
}

export function createTasksRepo(db: DatabaseSync) {
  return {
    listProjects(
      userId: string,
      options?: { isArchived?: boolean },
    ): Project[] {
      if (options?.isArchived !== undefined) {
        const rows = db
          .prepare(
            "SELECT * FROM projects WHERE user_id = ? AND is_archived = ? ORDER BY sort_order ASC, created_at ASC, id ASC",
          )
          .all(userId, fromBool(options.isArchived)) as Record<
          string,
          unknown
        >[];
        return rows.map(mapProject);
      }
      const rows = db
        .prepare(
          "SELECT * FROM projects WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC, id ASC",
        )
        .all(userId) as Record<string, unknown>[];
      return rows.map(mapProject);
    },

    getProject(userId: string, id: string): Project | null {
      const row = db
        .prepare("SELECT * FROM projects WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown> | undefined;
      return row ? mapProject(row) : null;
    },

    getInboxProject(userId: string): Project | null {
      const row = db
        .prepare(
          "SELECT * FROM projects WHERE user_id = ? AND is_inbox = 1 LIMIT 1",
        )
        .get(userId) as Record<string, unknown> | undefined;
      return row ? mapProject(row) : null;
    },

    createProject(userId: string, input: Record<string, unknown>): Project {
      const id = (input.id as string | undefined) ?? newId();
      const now = nowIso();
      const createdAt = (input.created_at as string | undefined) ?? now;
      const updatedAt = (input.updated_at as string | undefined) ?? now;
      db.prepare(
        `INSERT INTO projects (id, user_id, name, color, view_style, is_inbox, is_archived, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      ).run(
        id,
        userId,
        String(input.name ?? ""),
        String(input.color ?? "#D0BCFF"),
        String(input.view_style ?? "list"),
        fromBool(input.is_inbox ?? false),
        fromBool(input.is_archived ?? false),
        Number(input.sort_order ?? 0),
        createdAt,
        updatedAt,
      );
      const project = this.getProject(userId, id);
      if (!project) {
        throw new CrossUserConflictError(
          `Project ${id} belongs to another user`,
        );
      }
      return project;
    },

    updateProject(
      userId: string,
      id: string,
      updates: Record<string, unknown>,
      expectedVersion?: number,
    ): Project | null {
      const fields: string[] = [];
      const values: SQLInputValue[] = [];
      const allowed = [
        "name",
        "color",
        "view_style",
        "is_inbox",
        "is_archived",
        "sort_order",
      ] as const;

      for (const key of allowed) {
        if (key in updates && updates[key] !== undefined) {
          fields.push(`${key} = ?`);
          if (key === "is_inbox" || key === "is_archived") {
            values.push(fromBool(updates[key]));
          } else {
            values.push(updates[key] as SQLInputValue);
          }
        }
      }

      fields.push("updated_at = ?");
      values.push((updates.updated_at as string | undefined) ?? nowIso());
      fields.push("version = version + 1");

      if (expectedVersion !== undefined) {
        values.push(id, userId, expectedVersion);
        const row = db
          .prepare(
            `UPDATE projects SET ${fields.join(", ")} WHERE id = ? AND user_id = ? AND version = ? RETURNING *`,
          )
          .get(...values) as Record<string, unknown> | undefined;

        if (!row) {
          const current = db
            .prepare(
              "SELECT version FROM projects WHERE id = ? AND user_id = ?",
            )
            .get(id, userId) as { version: number } | undefined;
          if (current) {
            throw new VersionConflictError({
              entityType: "project",
              entityId: id,
              expectedVersion,
              actualVersion: Number(current.version),
            });
          }
          throw new RecordNotFoundError({
            entityType: "project",
            entityId: id,
          });
        }

        return mapProject(row);
      }

      values.push(id, userId);
      const row = db
        .prepare(
          `UPDATE projects SET ${fields.join(", ")} WHERE id = ? AND user_id = ? RETURNING *`,
        )
        .get(...values) as Record<string, unknown> | undefined;

      return row ? mapProject(row) : null;
    },

    deleteProject(userId: string, id: string): boolean {
      const res = db
        .prepare("DELETE FROM projects WHERE id = ? AND user_id = ?")
        .run(id, userId);
      return Number(res.changes) > 0;
    },

    deleteProjects(userId: string, ids: string[]): void {
      if (ids.length === 0) return;
      const placeholders = ids.map(() => "?").join(", ");
      db.prepare(
        `DELETE FROM projects WHERE user_id = ? AND id IN (${placeholders})`,
      ).run(userId, ...ids);
    },

    listTasks(
      userId: string,
      options?: {
        projectId?: string | null;
        filter?: string;
        showCompleted?: boolean;
        includeSubtasks?: boolean;
        seriesId?: string;
        focusPicker?: { startISO: string; endISO: string };
        limit?: number;
        offset?: number;
      },
    ): {
      data: Array<Task & { projects?: { is_archived: boolean } | null }>;
      total: number;
    } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const where: string[] = ["t.user_id = ?"];
      const params: SQLInputValue[] = [userId];

      if (options?.seriesId) {
        where.push("t.recurring_series_id = ?");
        params.push(options.seriesId);
        const totalRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM tasks t WHERE ${where.join(" AND ")}`,
          )
          .get(...params) as { cnt: number };
        const rows = db
          .prepare(
            `SELECT t.* FROM tasks t WHERE ${where.join(" AND ")} ORDER BY t.id ASC LIMIT ? OFFSET ?`,
          )
          .all(...params, limit, offset) as Record<string, unknown>[];
        return { data: rows.map(mapTask), total: totalRow.cnt };
      }

      if (options?.focusPicker) {
        const { startISO, endISO } = options.focusPicker;
        where.push("t.parent_id IS NULL");
        where.push(
          `((t.is_completed = 0 AND (t.do_date <= ? OR t.due_date <= ?)) OR (t.is_completed = 1 AND ((t.do_date >= ? AND t.do_date <= ?) OR (t.due_date >= ? AND t.due_date <= ?))))`,
        );
        params.push(endISO, endISO, startISO, endISO, startISO, endISO);
        const totalRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM tasks t WHERE ${where.join(" AND ")}`,
          )
          .get(...params) as { cnt: number };
        const rows = db
          .prepare(
            `SELECT t.* FROM tasks t WHERE ${where.join(" AND ")} ORDER BY t.day_order ASC, t.id ASC LIMIT ? OFFSET ?`,
          )
          .all(...params, limit, offset) as Record<string, unknown>[];
        return { data: rows.map(mapTask), total: totalRow.cnt };
      }

      const todayEnd = new Date();
      todayEnd.setHours(23, 59, 59, 999);
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      if (options?.includeSubtasks === false) {
        where.push("t.parent_id IS NULL");
      }
      if (options?.filter === "today") {
        const iso = todayEnd.toISOString();
        where.push("(t.do_date <= ? OR t.due_date <= ?)");
        params.push(iso, iso);
      } else if (options?.filter === "p1") {
        where.push("t.priority = 1");
      }

      if (options?.projectId === "inbox") {
        where.push("t.project_id IS NULL");
      } else if (options?.projectId && options.projectId !== "all") {
        where.push("t.project_id = ?");
        params.push(options.projectId);
      }

      if (options?.showCompleted === false) {
        where.push("(t.is_completed = 0 OR t.completed_at >= ?)");
        params.push(todayStart.toISOString());
      }

      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM tasks t WHERE ${where.join(" AND ")}`,
        )
        .get(...params) as { cnt: number };

      const orderBy =
        options?.includeSubtasks === false
          ? "t.day_order ASC, t.created_at DESC, t.id ASC"
          : "t.created_at ASC, t.id ASC";

      const selectCols =
        options?.includeSubtasks === false
          ? "t.*, p.is_archived AS project_is_archived"
          : "t.*";
      const joinClause =
        options?.includeSubtasks === false
          ? "LEFT JOIN projects p ON p.id = t.project_id"
          : "";

      const rows = db
        .prepare(
          `SELECT ${selectCols} FROM tasks t ${joinClause} WHERE ${where.join(" AND ")} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as Record<string, unknown>[];

      return { data: rows.map(mapTask), total: totalRow.cnt };
    },

    listSubtaskSummaries(
      userId: string,
    ): Array<SubtaskSummary & { parent_id: string }> {
      const rows = db
        .prepare(
          "SELECT id, parent_id, is_completed FROM tasks WHERE user_id = ? AND parent_id IS NOT NULL ORDER BY id ASC",
        )
        .all(userId) as Record<string, unknown>[];
      return rows.map((r) => ({
        id: String(r.id),
        parent_id: String(r.parent_id),
        is_completed: toBool(r.is_completed),
      }));
    },

    getTask(userId: string, id: string): Task | null {
      const row = db
        .prepare("SELECT * FROM tasks WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown> | undefined;
      return row ? mapTask(row) : null;
    },

    listSubtasks(
      userId: string,
      parentId: string,
      options?: { ordered?: boolean },
    ): Task[] {
      const order = options?.ordered
        ? "ORDER BY day_order ASC, created_at ASC, id ASC"
        : "ORDER BY created_at ASC, id ASC";
      const rows = db
        .prepare(
          `SELECT * FROM tasks WHERE user_id = ? AND parent_id = ? ${order}`,
        )
        .all(userId, parentId) as Record<string, unknown>[];
      return rows.map(mapTask);
    },

    getMaxDayOrder(userId: string): number {
      const row = db
        .prepare(
          "SELECT day_order FROM tasks WHERE user_id = ? ORDER BY day_order DESC LIMIT 1",
        )
        .get(userId) as { day_order?: number } | undefined;
      return row?.day_order ?? -1;
    },

    findOpenRecurringDuplicates(
      userId: string,
      projectId: string | null,
      dueDateIso: string,
    ): Array<{ id: string; content: string | null }> {
      const rows =
        projectId === null
          ? (db
              .prepare(
                "SELECT id, content FROM tasks WHERE user_id = ? AND due_date = ? AND is_completed = 0 AND project_id IS NULL LIMIT 500",
              )
              .all(userId, dueDateIso) as Array<{
              id: string;
              content: string | null;
            }>)
          : (db
              .prepare(
                "SELECT id, content FROM tasks WHERE user_id = ? AND due_date = ? AND is_completed = 0 AND project_id = ? LIMIT 500",
              )
              .all(userId, dueDateIso, projectId) as Array<{
              id: string;
              content: string | null;
            }>);
      return rows;
    },

    createTask(userId: string, input: Record<string, unknown>): Task {
      return withImmediateTx(db, () => {
        const id = (input.id as string | undefined) ?? newId();
        const now = nowIso();
        const createdAt = (input.created_at as string | undefined) ?? now;
        const updatedAt = (input.updated_at as string | undefined) ?? now;
        const isCompleted = Boolean(input.is_completed ?? false);
        const content = String(input.content ?? "");
        const dueDate = (input.due_date as string | null | undefined) ?? null;
        const doDate = (input.do_date as string | null | undefined) ?? null;
        const dayPartSynced = syncDayPartWrite({
          day_part: input.day_part as DayPart | null | undefined,
          is_evening: Boolean(input.is_evening ?? false),
        });

        const res = db
          .prepare(
            `INSERT INTO tasks (
               id, user_id, project_id, parent_id, content, description, priority,
               due_date, do_date, postpone_count, original_do_date, day_part, is_evening,
               is_completed, completed_at, day_order,
               recurrence, recurrence_settings, recurring_series_id, reminder_days,
               google_event_id, google_etag, remote_calendar_id, remote_id, etag,
               ics_uid, sync_state, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO NOTHING`,
          )
          .run(
            id,
            userId,
            (input.project_id as string | null | undefined) ?? null,
            (input.parent_id as string | null | undefined) ?? null,
            content,
            (input.description as string | null | undefined) ?? null,
            Number(input.priority ?? 4),
            dueDate,
            doDate,
            Number(input.postpone_count ?? 0),
            (input.original_do_date as string | null | undefined) ?? null,
            dayPartSynced.day_part ?? null,
            fromBool(dayPartSynced.is_evening ?? false),
            fromBool(isCompleted),
            (input.completed_at as string | null | undefined) ?? null,
            Number(input.day_order ?? 0),
            stringifyJson(input.recurrence),
            stringifyJson(input.recurrence_settings),
            (input.recurring_series_id as string | null | undefined) ?? null,
            Number(input.reminder_days ?? 127),
            (input.google_event_id as string | null | undefined) ?? null,
            (input.google_etag as string | null | undefined) ?? null,
            (input.remote_calendar_id as string | null | undefined) ?? null,
            (input.remote_id as string | null | undefined) ?? null,
            (input.etag as string | null | undefined) ?? null,
            (input.ics_uid as string | null | undefined) ?? null,
            (input.sync_state as string | null | undefined) ?? null,
            createdAt,
            updatedAt,
          );

        const task = this.getTask(userId, id);
        if (!task) {
          throw new CrossUserConflictError(
            `Task ${id} belongs to another user`,
          );
        }

        if (Number(res.changes) > 0) {
          syncTaskNotifications(db, userId, {
            id,
            content,
            due_date: dueDate,
            do_date: doDate,
            is_completed: isCompleted,
          });
        }

        return task;
      });
    },

    createTasks(userId: string, inputs: Record<string, unknown>[]): Task[] {
      if (inputs.length === 0) return [];
      return withImmediateTx(db, () => {
        const created: Task[] = [];
        const insert = db.prepare(
          `INSERT INTO tasks (
             id, user_id, project_id, parent_id, content, description, priority,
             due_date, do_date, postpone_count, original_do_date, day_part, is_evening,
             is_completed, completed_at, day_order,
             recurrence, recurrence_settings, recurring_series_id, reminder_days,
             google_event_id, google_etag, remote_calendar_id, remote_id, etag,
             ics_uid, sync_state, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO NOTHING`,
        );

        for (const input of inputs) {
          const id = (input.id as string | undefined) ?? newId();
          const now = nowIso();
          const createdAt = (input.created_at as string | undefined) ?? now;
          const updatedAt = (input.updated_at as string | undefined) ?? now;
          const isCompleted = Boolean(input.is_completed ?? false);
          const content = String(input.content ?? "");
          const dueDate = (input.due_date as string | null | undefined) ?? null;
          const doDate = (input.do_date as string | null | undefined) ?? null;
          const dayPartSynced = syncDayPartWrite({
            day_part: input.day_part as DayPart | null | undefined,
            is_evening: Boolean(input.is_evening ?? false),
          });

          const res = insert.run(
            id,
            userId,
            (input.project_id as string | null | undefined) ?? null,
            (input.parent_id as string | null | undefined) ?? null,
            content,
            (input.description as string | null | undefined) ?? null,
            Number(input.priority ?? 4),
            dueDate,
            doDate,
            Number(input.postpone_count ?? 0),
            (input.original_do_date as string | null | undefined) ?? null,
            dayPartSynced.day_part ?? null,
            fromBool(dayPartSynced.is_evening ?? false),
            fromBool(isCompleted),
            (input.completed_at as string | null | undefined) ?? null,
            Number(input.day_order ?? 0),
            stringifyJson(input.recurrence),
            stringifyJson(input.recurrence_settings),
            (input.recurring_series_id as string | null | undefined) ?? null,
            Number(input.reminder_days ?? 127),
            (input.google_event_id as string | null | undefined) ?? null,
            (input.google_etag as string | null | undefined) ?? null,
            (input.remote_calendar_id as string | null | undefined) ?? null,
            (input.remote_id as string | null | undefined) ?? null,
            (input.etag as string | null | undefined) ?? null,
            (input.ics_uid as string | null | undefined) ?? null,
            (input.sync_state as string | null | undefined) ?? null,
            createdAt,
            updatedAt,
          );

          const task = this.getTask(userId, id);
          if (!task) {
            throw new CrossUserConflictError(
              `Task ${id} belongs to another user`,
            );
          }

          if (Number(res.changes) > 0) {
            syncTaskNotifications(db, userId, {
              id,
              content,
              due_date: dueDate,
              do_date: doDate,
              is_completed: isCompleted,
            });
          }

          created.push(task);
        }

        return created;
      });
    },

    updateTask(
      userId: string,
      id: string,
      rawUpdates: Record<string, unknown>,
      expectedVersion?: number,
    ): Task | null {
      return withImmediateTx(db, () => {
        const needsExistingDayPart =
          !("day_part" in rawUpdates) &&
          "is_evening" in rawUpdates &&
          rawUpdates.is_evening === false;
        const existingDayPart = needsExistingDayPart
          ? (this.getTask(userId, id)?.day_part ?? null)
          : undefined;
        const updates = syncDayPartWrite(
          rawUpdates as Record<string, unknown> & {
            day_part?: DayPart | null;
            is_evening?: boolean;
          },
          existingDayPart,
        );

        const fields: string[] = [];
        const values: SQLInputValue[] = [];
        const scalarKeys = [
          "project_id",
          "parent_id",
          "content",
          "description",
          "priority",
          "due_date",
          "do_date",
          "postpone_count",
          "original_do_date",
          "day_part",
          "completed_at",
          "day_order",
          "recurring_series_id",
          "reminder_days",
          "google_event_id",
          "google_etag",
          "remote_calendar_id",
          "remote_id",
          "etag",
          "ics_uid",
          "sync_state",
        ] as const;

        for (const key of scalarKeys) {
          if (key in updates && updates[key] !== undefined) {
            fields.push(`${key} = ?`);
            values.push(updates[key] as SQLInputValue);
          }
        }

        if ("is_evening" in updates && updates.is_evening !== undefined) {
          fields.push("is_evening = ?");
          values.push(fromBool(updates.is_evening));
        }

        if ("is_completed" in updates && updates.is_completed !== undefined) {
          fields.push("is_completed = ?");
          values.push(fromBool(updates.is_completed));
        }

        if ("recurrence" in updates && updates.recurrence !== undefined) {
          fields.push("recurrence = ?");
          values.push(stringifyJson(updates.recurrence));
        }

        if (
          "recurrence_settings" in updates &&
          updates.recurrence_settings !== undefined
        ) {
          fields.push("recurrence_settings = ?");
          values.push(stringifyJson(updates.recurrence_settings));
        }

        fields.push("updated_at = ?");
        values.push((updates.updated_at as string | undefined) ?? nowIso());
        fields.push("version = version + 1");

        let updatedRow: Record<string, unknown> | undefined;
        if (expectedVersion !== undefined) {
          values.push(id, userId, expectedVersion);
          updatedRow = db
            .prepare(
              `UPDATE tasks SET ${fields.join(", ")} WHERE id = ? AND user_id = ? AND version = ? RETURNING *`,
            )
            .get(...values) as Record<string, unknown> | undefined;

          if (!updatedRow) {
            const current = db
              .prepare("SELECT version FROM tasks WHERE id = ? AND user_id = ?")
              .get(id, userId) as { version: number } | undefined;
            if (current) {
              throw new VersionConflictError({
                entityType: "task",
                entityId: id,
                expectedVersion,
                actualVersion: Number(current.version),
              });
            }
            throw new RecordNotFoundError({ entityType: "task", entityId: id });
          }
        } else {
          values.push(id, userId);
          updatedRow = db
            .prepare(
              `UPDATE tasks SET ${fields.join(", ")} WHERE id = ? AND user_id = ? RETURNING *`,
            )
            .get(...values) as Record<string, unknown> | undefined;

          if (!updatedRow) return null;
        }

        const updated = mapTask(updatedRow);
        if (
          "due_date" in updates ||
          "do_date" in updates ||
          "is_completed" in updates
        ) {
          syncTaskNotifications(db, userId, {
            id: updated.id,
            content: updated.content ?? "",
            due_date: updated.due_date,
            do_date: updated.do_date,
            is_completed: updated.is_completed,
          });
        }

        return updated;
      });
    },

    updateTasks(
      userId: string,
      ids: string[],
      updates: Record<string, unknown>,
    ): void {
      if (ids.length === 0) return;
      withImmediateTx(db, () => {
        for (const id of ids) {
          this.updateTask(userId, id, updates);
        }
      });
    },

    moveTasksToInbox(userId: string, projectId: string): void {
      db.prepare(
        "UPDATE tasks SET project_id = NULL, updated_at = ? WHERE user_id = ? AND project_id = ?",
      ).run(nowIso(), userId, projectId);
    },

    deleteTasksForProject(userId: string, projectId: string): void {
      withImmediateTx(db, () => {
        const rows = db
          .prepare("SELECT id FROM tasks WHERE user_id = ? AND project_id = ?")
          .all(userId, projectId) as Array<{ id: string }>;
        for (const r of rows) {
          cancelTaskNotifications(db, userId, r.id);
        }
        db.prepare(
          "DELETE FROM tasks WHERE user_id = ? AND project_id = ?",
        ).run(userId, projectId);
      });
    },

    deleteCompletedTasks(userId: string): void {
      withImmediateTx(db, () => {
        const rows = db
          .prepare(
            "SELECT id FROM tasks WHERE user_id = ? AND is_completed = 1",
          )
          .all(userId) as Array<{ id: string }>;
        for (const r of rows) {
          cancelTaskNotifications(db, userId, r.id);
        }
        db.prepare(
          "DELETE FROM tasks WHERE user_id = ? AND is_completed = 1",
        ).run(userId);
      });
    },

    deleteTask(userId: string, id: string): boolean {
      return withImmediateTx(db, () => {
        cancelTaskNotifications(db, userId, id);
        const res = db
          .prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?")
          .run(id, userId);
        return Number(res.changes) > 0;
      });
    },

    deleteTasks(userId: string, ids: string[]): void {
      if (ids.length === 0) return;
      withImmediateTx(db, () => {
        for (const id of ids) {
          cancelTaskNotifications(db, userId, id);
        }
        const placeholders = ids.map(() => "?").join(", ");
        db.prepare(
          `DELETE FROM tasks WHERE user_id = ? AND id IN (${placeholders})`,
        ).run(userId, ...ids);
      });
    },

    completeTaskFromNotification(userId: string, taskId: string): Task | null {
      return this.updateTask(userId, taskId, {
        is_completed: true,
        completed_at: nowIso(),
      });
    },

    listLabels(
      userId: string,
      options?: { limit?: number; offset?: number },
    ): { data: LabelRecord[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const totalRow = db
        .prepare("SELECT COUNT(*) AS cnt FROM labels WHERE user_id = ?")
        .get(userId) as { cnt: number };
      const rows = db
        .prepare(
          "SELECT * FROM labels WHERE user_id = ? ORDER BY name ASC, id ASC LIMIT ? OFFSET ?",
        )
        .all(userId, limit, offset) as Record<string, unknown>[];
      return {
        data: rows.map((r) => ({
          id: String(r.id),
          user_id: String(r.user_id),
          name: String(r.name),
          color: (r.color as string | null) ?? null,
          created_at: String(r.created_at),
        })),
        total: totalRow.cnt,
      };
    },

    createLabel(userId: string, input: Record<string, unknown>): LabelRecord {
      const id = (input.id as string | undefined) ?? newId();
      const createdAt = (input.created_at as string | undefined) ?? nowIso();
      db.prepare(
        "INSERT INTO labels (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)",
      ).run(
        id,
        userId,
        String(input.name ?? ""),
        (input.color as string | null | undefined) ?? "#D0BCFF",
        createdAt,
      );
      const row = db
        .prepare("SELECT * FROM labels WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown>;
      return {
        id: String(row.id),
        user_id: String(row.user_id),
        name: String(row.name),
        color: (row.color as string | null) ?? null,
        created_at: String(row.created_at),
      };
    },

    updateLabel(
      userId: string,
      id: string,
      updates: Record<string, unknown>,
    ): LabelRecord | null {
      const fields: string[] = [];
      const values: SQLInputValue[] = [];
      if ("name" in updates && updates.name !== undefined) {
        fields.push("name = ?");
        values.push(String(updates.name));
      }
      if ("color" in updates && updates.color !== undefined) {
        fields.push("color = ?");
        values.push(updates.color as string | null);
      }
      if (fields.length === 0) return null;
      values.push(id, userId);
      const res = db
        .prepare(
          `UPDATE labels SET ${fields.join(", ")} WHERE id = ? AND user_id = ?`,
        )
        .run(...values);
      if (Number(res.changes) === 0) return null;
      const row = db
        .prepare("SELECT * FROM labels WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown>;
      return {
        id: String(row.id),
        user_id: String(row.user_id),
        name: String(row.name),
        color: (row.color as string | null) ?? null,
        created_at: String(row.created_at),
      };
    },

    deleteLabel(userId: string, id: string): boolean {
      const res = db
        .prepare("DELETE FROM labels WHERE id = ? AND user_id = ?")
        .run(id, userId);
      return Number(res.changes) > 0;
    },

    listTaskLabels(
      userId: string,
      options?: { limit?: number; offset?: number },
    ): { data: TaskLabelLink[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM task_labels tl
           JOIN tasks t ON t.id = tl.task_id
           WHERE t.user_id = ?`,
        )
        .get(userId) as { cnt: number };
      const rows = db
        .prepare(
          `SELECT tl.task_id, tl.label_id
           FROM task_labels tl
           JOIN tasks t ON t.id = tl.task_id
           WHERE t.user_id = ?
           ORDER BY tl.task_id ASC, tl.label_id ASC
           LIMIT ? OFFSET ?`,
        )
        .all(userId, limit, offset) as Array<{
        task_id: string;
        label_id: string;
      }>;
      return { data: rows, total: totalRow.cnt };
    },

    upsertTaskLabels(userId: string, rows: TaskLabelLink[]): void {
      if (rows.length === 0) return;
      withImmediateTx(db, () => {
        const ownTask = db.prepare(
          "SELECT 1 FROM tasks WHERE id = ? AND user_id = ?",
        );
        const ownLabel = db.prepare(
          "SELECT 1 FROM labels WHERE id = ? AND user_id = ?",
        );
        const insert = db.prepare(
          `INSERT INTO task_labels (task_id, label_id, created_at)
           VALUES (?, ?, ?)
           ON CONFLICT(task_id, label_id) DO NOTHING`,
        );
        const now = nowIso();
        for (const row of rows) {
          if (!ownTask.get(row.task_id, userId)) continue;
          if (!ownLabel.get(row.label_id, userId)) continue;
          insert.run(row.task_id, row.label_id, now);
        }
      });
    },

    deleteTaskLabelsForTask(userId: string, taskId: string): void {
      db.prepare(
        `DELETE FROM task_labels
         WHERE task_id = ?
           AND EXISTS (SELECT 1 FROM tasks WHERE id = ? AND user_id = ?)`,
      ).run(taskId, taskId, userId);
    },

    deleteTaskLabel(userId: string, taskId: string, labelId: string): boolean {
      const res = db
        .prepare(
          `DELETE FROM task_labels
           WHERE task_id = ? AND label_id = ?
             AND EXISTS (SELECT 1 FROM tasks WHERE id = ? AND user_id = ?)`,
        )
        .run(taskId, labelId, taskId, userId);
      return Number(res.changes) > 0;
    },

    listTasksByRemoteCalendar(
      userId: string,
      calendarId: string,
      options?: { pendingOnly?: boolean; limit?: number; offset?: number },
    ): { items: Task[]; hasMore: boolean } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const pendingClause = options?.pendingOnly
        ? "AND sync_state IN ('pending_create', 'pending_update')"
        : "";
      const rows = db
        .prepare(
          `SELECT * FROM tasks
           WHERE user_id = ? AND remote_calendar_id = ? ${pendingClause}
           ORDER BY created_at ASC
           LIMIT ? OFFSET ?`,
        )
        .all(userId, calendarId, limit + 1, offset) as Record<
        string,
        unknown
      >[];
      const hasMore = rows.length > limit;
      const items = (hasMore ? rows.slice(0, limit) : rows).map(mapTask);
      return { items, hasMore };
    },

    batchUpsertSyncedTasks(
      userId: string,
      rows: Record<string, unknown>[],
    ): void {
      if (rows.length === 0) return;
      const CHUNK_SIZE = 100;
      const now = nowIso();
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        withImmediateTx(db, () => {
          const stmt = db.prepare(
            `INSERT INTO tasks (
              id, user_id, project_id, parent_id, content, description,
              priority, due_date, do_date, day_part, is_evening, is_completed,
              completed_at, day_order, recurrence, recurring_series_id,
              reminder_days, remote_calendar_id, remote_id, etag, ics_uid,
              sync_state, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              project_id = excluded.project_id,
              content = excluded.content,
              description = excluded.description,
              priority = excluded.priority,
              due_date = excluded.due_date,
              do_date = excluded.do_date,
              day_part = excluded.day_part,
              is_evening = excluded.is_evening,
              is_completed = excluded.is_completed,
              completed_at = excluded.completed_at,
              remote_calendar_id = excluded.remote_calendar_id,
              remote_id = excluded.remote_id,
              etag = excluded.etag,
              ics_uid = excluded.ics_uid,
              sync_state = excluded.sync_state,
              updated_at = excluded.updated_at
            WHERE tasks.user_id = excluded.user_id`,
          );
          for (const row of chunk) {
            const id = (row.id as string | undefined) || newId();
            const dayPart = resolveTaskDayPart({
              day_part: (row.day_part as DayPart | null | undefined) ?? null,
              is_evening: Boolean(row.is_evening),
            });
            stmt.run(
              id,
              userId,
              (row.project_id as string | null) ?? null,
              (row.parent_id as string | null) ?? null,
              (row.content as string | null) ?? "",
              (row.description as string | null) ?? null,
              Number(row.priority ?? 4),
              (row.due_date as string | null) ?? null,
              (row.do_date as string | null) ?? null,
              dayPart,
              fromBool(dayPart === "evening"),
              fromBool(Boolean(row.is_completed)),
              (row.completed_at as string | null) ?? null,
              Number(row.day_order ?? 0),
              row.recurrence ? JSON.stringify(row.recurrence) : null,
              (row.recurring_series_id as string | null) ?? null,
              row.reminder_days !== undefined && row.reminder_days !== null
                ? Number(row.reminder_days)
                : 127,
              (row.remote_calendar_id as string | null) ?? null,
              (row.remote_id as string | null) ?? null,
              (row.etag as string | null) ?? null,
              (row.ics_uid as string | null) ?? null,
              (row.sync_state as string | null) ?? null,
              (row.created_at as string | undefined) ?? now,
              (row.updated_at as string | undefined) ?? now,
            );
          }
        });
      }
    },

    compareAndClearTaskSyncState(
      userId: string,
      id: string,
      expectedUpdatedAt: string,
      updates: { remote_id?: string; etag?: string; sync_state: null },
    ): boolean {
      const sets: string[] = ["sync_state = NULL", "updated_at = ?"];
      const values: SQLInputValue[] = [nowIso()];
      if (updates.remote_id !== undefined) {
        sets.push("remote_id = ?");
        values.push(updates.remote_id);
      }
      if (updates.etag !== undefined) {
        sets.push("etag = ?");
        values.push(updates.etag);
      }
      values.push(id, userId, expectedUpdatedAt);
      const res = db
        .prepare(
          `UPDATE tasks SET ${sets.join(", ")}
           WHERE id = ? AND user_id = ? AND updated_at = ?`,
        )
        .run(...values);
      return Number(res.changes) > 0;
    },

    listPendingDeletes(
      userId: string,
      calendarId: string,
    ): CalDavPendingDelete[] {
      const rows = db
        .prepare(
          `SELECT id, user_id, remote_calendar_id, remote_id, etag, created_at
           FROM caldav_pending_deletes
           WHERE user_id = ? AND remote_calendar_id = ?
           ORDER BY created_at ASC`,
        )
        .all(userId, calendarId) as unknown as CalDavPendingDelete[];
      return rows;
    },

    enqueuePendingDeletes(
      userId: string,
      rows: Array<{
        remote_calendar_id: string;
        remote_id: string;
        etag: string | null;
      }>,
    ): void {
      if (rows.length === 0) return;
      const now = nowIso();
      withImmediateTx(db, () => {
        const stmt = db.prepare(
          `INSERT INTO caldav_pending_deletes (id, user_id, remote_calendar_id, remote_id, etag, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        for (const row of rows) {
          stmt.run(
            newId(),
            userId,
            row.remote_calendar_id,
            row.remote_id,
            row.etag ?? null,
            now,
          );
        }
      });
    },

    removePendingDelete(userId: string, id: string): boolean {
      const res = db
        .prepare(
          "DELETE FROM caldav_pending_deletes WHERE id = ? AND user_id = ?",
        )
        .run(id, userId);
      return Number(res.changes) > 0;
    },

    unlinkProjectTasks(userId: string, projectId: string): void {
      db.prepare(
        `UPDATE tasks
         SET remote_calendar_id = NULL,
             remote_id = NULL,
             etag = NULL,
             ics_uid = NULL,
             sync_state = NULL,
             updated_at = ?
         WHERE user_id = ? AND project_id = ?`,
      ).run(nowIso(), userId, projectId);
    },
  };
}
