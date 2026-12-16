import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  CrossUserConflictError,
  RecordNotFoundError,
  VersionConflictError,
} from "@/lib/data/errors";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type {
  CalendarProvider,
  ExternalCalendar,
  SyncDirection,
  SyncStatus,
} from "@/lib/types/external-calendar";
import type { CalendarTaskRow } from "@/lib/data/types";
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
  cancelEventNotifications,
  syncEventNotifications,
} from "./notifications";

function mapEvent(row: Record<string, unknown>): CalendarEvent {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    title: (row.title as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    location: (row.location as string | null) ?? null,
    start_time: String(row.start_time),
    end_time: String(row.end_time),
    all_day: toBool(row.all_day),
    color: String(row.color ?? "#4B6CB7"),
    category: (row.category as string | null) ?? null,
    recurrence_rule: (row.recurrence_rule as string | null) ?? null,
    remote_id: (row.remote_id as string | null) ?? null,
    remote_calendar_id: (row.remote_calendar_id as string | null) ?? null,
    etag: (row.etag as string | null) ?? null,
    ics_uid: (row.ics_uid as string | null) ?? null,
    sync_state:
      (row.sync_state as CalendarEvent["sync_state"] | undefined) ?? null,
    is_archived: toBool(row.is_archived),
    reminder_minutes:
      row.reminder_minutes !== null && row.reminder_minutes !== undefined
        ? Number(row.reminder_minutes)
        : null,
    metadata: parseJson(row.metadata, null),
    version: Number(row.version ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapExternalCalendar(row: Record<string, unknown>): ExternalCalendar {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    provider: row.provider as CalendarProvider,
    name: (row.name as string | null) ?? null,
    color: String(row.color ?? "#4B6CB7"),
    server_url: (row.server_url as string | null) ?? null,
    calendar_url: (row.calendar_url as string | null) ?? null,
    principal_url: (row.principal_url as string | null) ?? null,
    username: (row.username as string | null) ?? null,
    oauth_provider_token_id:
      (row.oauth_provider_token_id as string | null) ?? null,
    remote_calendar_id: (row.remote_calendar_id as string | null) ?? null,
    sync_token: (row.sync_token as string | null) ?? null,
    last_sync_at: (row.last_sync_at as string | null) ?? null,
    sync_status: (row.sync_status as SyncStatus) ?? "pending",
    sync_error: (row.sync_error as string | null) ?? null,
    sync_enabled: toBool(row.sync_enabled),
    sync_direction: (row.sync_direction as SyncDirection) ?? "bidirectional",
    is_premium_provider: toBool(row.is_premium_provider),
    connection_id: (row.connection_id as string | null) ?? null,
    component_type:
      (row.component_type as "vevent" | "vtodo" | undefined) ?? "vevent",
    linked_project_id: (row.linked_project_id as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function createCalendarRepo(db: DatabaseSync) {
  return {
    listEvents(
      userId: string,
      options?: {
        startIso?: string;
        endIso?: string;
        isArchived?: boolean;
        limit?: number;
        offset?: number;
      },
    ): { data: CalendarEvent[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const where = ["user_id = ?"];
      const params: SQLInputValue[] = [userId];

      if (options?.isArchived !== undefined) {
        where.push("is_archived = ?");
        params.push(fromBool(options.isArchived));
      }
      if (options?.startIso) {
        where.push("end_time >= ?");
        params.push(options.startIso);
      }
      if (options?.endIso) {
        where.push("start_time <= ?");
        params.push(options.endIso);
      }

      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM calendar_events WHERE ${where.join(" AND ")}`,
        )
        .get(...params) as { cnt: number };

      const rows = db
        .prepare(
          `SELECT * FROM calendar_events WHERE ${where.join(" AND ")} ORDER BY start_time ASC, id ASC LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as Record<string, unknown>[];

      return { data: rows.map(mapEvent), total: totalRow.cnt };
    },

    listCalendarTasks(userId: string): CalendarTaskRow[] {
      const rows = db
        .prepare(
          `SELECT t.id, t.content, t.do_date, t.due_date, t.project_id, p.color AS project_color
           FROM tasks t
           LEFT JOIN projects p ON p.id = t.project_id
           WHERE t.user_id = ? AND (t.do_date IS NOT NULL OR t.due_date IS NOT NULL)
           ORDER BY (t.do_date IS NULL) ASC, t.do_date ASC, (t.due_date IS NULL) ASC, t.due_date ASC, t.id ASC`,
        )
        .all(userId) as Record<string, unknown>[];

      return rows.map((r) => ({
        id: String(r.id),
        content: (r.content as string | null) ?? null,
        do_date: (r.do_date as string | null) ?? null,
        due_date: (r.due_date as string | null) ?? null,
        project_id: (r.project_id as string | null) ?? null,
        projects:
          r.project_color !== null && r.project_color !== undefined
            ? { color: String(r.project_color) }
            : null,
      }));
    },

    listIcsUids(userId: string): string[] {
      const rows = db
        .prepare(
          "SELECT ics_uid FROM calendar_events WHERE user_id = ? AND ics_uid IS NOT NULL ORDER BY ics_uid ASC",
        )
        .all(userId) as Array<{ ics_uid: string }>;
      return rows.map((r) => r.ics_uid);
    },

    getEvent(userId: string, id: string): CalendarEvent | null {
      const row = db
        .prepare("SELECT * FROM calendar_events WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown> | undefined;
      return row ? mapEvent(row) : null;
    },

    createEvent(userId: string, input: Record<string, unknown>): CalendarEvent {
      return withImmediateTx(db, () => {
        const id = (input.id as string | undefined) ?? newId();
        const now = nowIso();
        const createdAt = (input.created_at as string | undefined) ?? now;
        const updatedAt = (input.updated_at as string | undefined) ?? now;
        const title = String(input.title ?? "");
        const startTime = String(input.start_time);
        const endTime = String(input.end_time);
        const isArchived = Boolean(input.is_archived ?? false);
        const reminderMinutes =
          input.reminder_minutes !== undefined
            ? (input.reminder_minutes as number | null)
            : null;
        const recurrenceRule =
          (input.recurrence_rule as string | null | undefined) ?? null;

        const res = db
          .prepare(
            `INSERT INTO calendar_events (
               id, user_id, title, description, location, start_time, end_time,
               all_day, reminder_minutes, color, category, recurrence_rule,
               remote_id, remote_calendar_id, etag, ics_uid, sync_state,
               is_archived, metadata, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO NOTHING`,
          )
          .run(
            id,
            userId,
            title,
            (input.description as string | null | undefined) ?? null,
            (input.location as string | null | undefined) ?? null,
            startTime,
            endTime,
            fromBool(input.all_day ?? false),
            reminderMinutes,
            String(input.color ?? "#4B6CB7"),
            (input.category as string | null | undefined) ?? null,
            recurrenceRule,
            (input.remote_id as string | null | undefined) ?? null,
            (input.remote_calendar_id as string | null | undefined) ?? null,
            (input.etag as string | null | undefined) ?? null,
            (input.ics_uid as string | null | undefined) ?? null,
            (input.sync_state as string | null | undefined) ?? null,
            fromBool(isArchived),
            stringifyJson(input.metadata) ?? "{}",
            createdAt,
            updatedAt,
          );

        const event = this.getEvent(userId, id);
        if (!event) {
          throw new CrossUserConflictError(
            `Event ${id} belongs to another user`,
          );
        }

        if (Number(res.changes) > 0) {
          syncEventNotifications(db, userId, {
            id,
            title,
            start_time: startTime,
            reminder_minutes: reminderMinutes,
            recurrence_rule: recurrenceRule,
            is_archived: isArchived,
          });
        }

        return event;
      });
    },

    updateEvent(
      userId: string,
      id: string,
      updates: Record<string, unknown>,
      expectedVersion?: number,
    ): CalendarEvent | null {
      return withImmediateTx(db, () => {
        const fields: string[] = [];
        const values: SQLInputValue[] = [];
        const scalarKeys = [
          "title",
          "description",
          "location",
          "start_time",
          "end_time",
          "reminder_minutes",
          "color",
          "category",
          "recurrence_rule",
          "remote_id",
          "remote_calendar_id",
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

        if ("all_day" in updates && updates.all_day !== undefined) {
          fields.push("all_day = ?");
          values.push(fromBool(updates.all_day));
        }

        if ("is_archived" in updates && updates.is_archived !== undefined) {
          fields.push("is_archived = ?");
          values.push(fromBool(updates.is_archived));
        }

        if ("metadata" in updates && updates.metadata !== undefined) {
          fields.push("metadata = ?");
          values.push(stringifyJson(updates.metadata) ?? "{}");
        }

        fields.push("updated_at = ?");
        values.push((updates.updated_at as string | undefined) ?? nowIso());
        fields.push("version = version + 1");

        let updatedRow: Record<string, unknown> | undefined;
        if (expectedVersion !== undefined) {
          values.push(id, userId, expectedVersion);
          updatedRow = db
            .prepare(
              `UPDATE calendar_events SET ${fields.join(", ")} WHERE id = ? AND user_id = ? AND version = ? RETURNING *`,
            )
            .get(...values) as Record<string, unknown> | undefined;

          if (!updatedRow) {
            const current = db
              .prepare(
                "SELECT version FROM calendar_events WHERE id = ? AND user_id = ?",
              )
              .get(id, userId) as { version: number } | undefined;
            if (current) {
              throw new VersionConflictError({
                entityType: "event",
                entityId: id,
                expectedVersion,
                actualVersion: Number(current.version),
              });
            }
            throw new RecordNotFoundError({
              entityType: "event",
              entityId: id,
            });
          }
        } else {
          values.push(id, userId);
          updatedRow = db
            .prepare(
              `UPDATE calendar_events SET ${fields.join(", ")} WHERE id = ? AND user_id = ? RETURNING *`,
            )
            .get(...values) as Record<string, unknown> | undefined;

          if (!updatedRow) return null;
        }

        const updated = mapEvent(updatedRow);
        if (
          "start_time" in updates ||
          "reminder_minutes" in updates ||
          "recurrence_rule" in updates ||
          "is_archived" in updates
        ) {
          syncEventNotifications(db, userId, {
            id: updated.id,
            title: updated.title ?? "",
            start_time: updated.start_time,
            reminder_minutes: updated.reminder_minutes ?? null,
            recurrence_rule: updated.recurrence_rule,
            is_archived: updated.is_archived,
          });
        }

        return updated;
      });
    },

    deleteEvent(userId: string, id: string): boolean {
      return withImmediateTx(db, () => {
        cancelEventNotifications(db, userId, id);
        const res = db
          .prepare("DELETE FROM calendar_events WHERE id = ? AND user_id = ?")
          .run(id, userId);
        return Number(res.changes) > 0;
      });
    },

    findFirstBidirectionalCalendarId(userId: string): string | null {
      const row = db
        .prepare(
          `SELECT id FROM external_calendars
           WHERE user_id = ? AND sync_direction = 'bidirectional' AND sync_enabled = 1
           ORDER BY created_at ASC LIMIT 1`,
        )
        .get(userId) as { id?: string } | undefined;
      return row?.id ?? null;
    },

    listExternalCalendars(
      userId: string,
      options?: { limit?: number; offset?: number },
    ): { data: ExternalCalendar[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const totalRow = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM external_calendars WHERE user_id = ?",
        )
        .get(userId) as { cnt: number };
      const rows = db
        .prepare(
          "SELECT * FROM external_calendars WHERE user_id = ? ORDER BY created_at ASC, id ASC LIMIT ? OFFSET ?",
        )
        .all(userId, limit, offset) as Record<string, unknown>[];
      return { data: rows.map(mapExternalCalendar), total: totalRow.cnt };
    },

    upsertExternalCalendar(
      userId: string,
      input: Record<string, unknown>,
    ): void {
      const id = (input.id as string | undefined) ?? newId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO external_calendars (
           id, user_id, provider, name, color, server_url, calendar_url,
           principal_url, username, oauth_provider_token_id, remote_calendar_id,
           sync_token, last_sync_at, sync_status, sync_error, sync_enabled,
           sync_direction, is_premium_provider, connection_id, component_type,
           linked_project_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           provider = excluded.provider,
           name = excluded.name,
           color = excluded.color,
           server_url = excluded.server_url,
           calendar_url = excluded.calendar_url,
           principal_url = excluded.principal_url,
           username = excluded.username,
           oauth_provider_token_id = excluded.oauth_provider_token_id,
           remote_calendar_id = excluded.remote_calendar_id,
           sync_token = excluded.sync_token,
           last_sync_at = excluded.last_sync_at,
           sync_status = excluded.sync_status,
           sync_error = excluded.sync_error,
           sync_enabled = excluded.sync_enabled,
           sync_direction = excluded.sync_direction,
           is_premium_provider = excluded.is_premium_provider,
           connection_id = excluded.connection_id,
           component_type = excluded.component_type,
           linked_project_id = excluded.linked_project_id,
           updated_at = excluded.updated_at
         WHERE external_calendars.user_id = ?`,
      ).run(
        id,
        userId,
        String(input.provider ?? "caldav"),
        String(input.name ?? ""),
        String(input.color ?? "#4B6CB7"),
        (input.server_url as string | null | undefined) ?? null,
        (input.calendar_url as string | null | undefined) ?? null,
        (input.principal_url as string | null | undefined) ?? null,
        (input.username as string | null | undefined) ?? null,
        (input.oauth_provider_token_id as string | null | undefined) ?? null,
        (input.remote_calendar_id as string | null | undefined) ?? null,
        (input.sync_token as string | null | undefined) ?? null,
        (input.last_sync_at as string | null | undefined) ?? null,
        String(input.sync_status ?? "pending"),
        (input.sync_error as string | null | undefined) ?? null,
        fromBool(input.sync_enabled ?? true),
        String(input.sync_direction ?? "bidirectional"),
        fromBool(input.is_premium_provider ?? false),
        (input.connection_id as string | null | undefined) ?? null,
        String(input.component_type ?? "vevent"),
        (input.linked_project_id as string | null | undefined) ?? null,
        (input.created_at as string | undefined) ?? now,
        (input.updated_at as string | undefined) ?? now,
        userId,
      );
    },

    deleteExternalCalendar(userId: string, id: string): boolean {
      const res = db
        .prepare("DELETE FROM external_calendars WHERE id = ? AND user_id = ?")
        .run(id, userId);
      return Number(res.changes) > 0;
    },

    getExternalCalendar(userId: string, id: string): ExternalCalendar | null {
      const row = db
        .prepare(
          "SELECT * FROM external_calendars WHERE id = ? AND user_id = ?",
        )
        .get(id, userId) as Record<string, unknown> | undefined;
      return row ? mapExternalCalendar(row) : null;
    },

    updateExternalCalendar(
      userId: string,
      id: string,
      patch: Record<string, unknown>,
    ): boolean {
      const allowedKeys = [
        "name",
        "color",
        "sync_enabled",
        "sync_direction",
        "sync_token",
        "last_sync_at",
        "sync_status",
        "sync_error",
        "calendar_url",
        "principal_url",
        "remote_calendar_id",
        "connection_id",
        "component_type",
        "linked_project_id",
      ];
      const sets: string[] = [];
      const values: SQLInputValue[] = [];
      for (const key of allowedKeys) {
        if (key in patch && patch[key] !== undefined) {
          sets.push(`${key} = ?`);
          if (key === "sync_enabled") {
            values.push(fromBool(Boolean(patch[key])));
          } else {
            values.push((patch[key] ?? null) as SQLInputValue);
          }
        }
      }
      if (sets.length === 0) return false;
      sets.push("updated_at = ?");
      values.push(nowIso(), id, userId);
      const res = db
        .prepare(
          `UPDATE external_calendars SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`,
        )
        .run(...values);
      return Number(res.changes) > 0;
    },

    listEventsByRemoteCalendar(
      userId: string,
      calendarId: string,
      options?: { pendingOnly?: boolean; limit?: number; offset?: number },
    ): { items: CalendarEvent[]; hasMore: boolean } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const pendingClause = options?.pendingOnly
        ? "AND sync_state IS NOT NULL"
        : "";
      const rows = db
        .prepare(
          `SELECT * FROM calendar_events
           WHERE user_id = ? AND remote_calendar_id = ? ${pendingClause}
           ORDER BY start_time ASC
           LIMIT ? OFFSET ?`,
        )
        .all(userId, calendarId, limit + 1, offset) as Record<
        string,
        unknown
      >[];
      const hasMore = rows.length > limit;
      const items = (hasMore ? rows.slice(0, limit) : rows).map(mapEvent);
      return { items, hasMore };
    },

    batchUpsertEvents(userId: string, rows: Record<string, unknown>[]): void {
      if (rows.length === 0) return;
      const CHUNK_SIZE = 100;
      const now = nowIso();
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        withImmediateTx(db, () => {
          const stmt = db.prepare(
            `INSERT INTO calendar_events (
              id, user_id, title, description, location,
              start_time, end_time, all_day, reminder_minutes,
              color, category, recurrence_rule,
              remote_id, remote_calendar_id, etag, ics_uid, sync_state,
              is_archived, metadata, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              description = excluded.description,
              location = excluded.location,
              start_time = excluded.start_time,
              end_time = excluded.end_time,
              all_day = excluded.all_day,
              reminder_minutes = excluded.reminder_minutes,
              color = excluded.color,
              category = excluded.category,
              recurrence_rule = excluded.recurrence_rule,
              remote_id = excluded.remote_id,
              remote_calendar_id = excluded.remote_calendar_id,
              etag = excluded.etag,
              ics_uid = excluded.ics_uid,
              sync_state = excluded.sync_state,
              is_archived = excluded.is_archived,
              metadata = excluded.metadata,
              updated_at = excluded.updated_at
            WHERE calendar_events.user_id = excluded.user_id`,
          );
          for (const row of chunk) {
            const id = (row.id as string | undefined) || newId();
            stmt.run(
              id,
              userId,
              String(row.title ?? ""),
              (row.description as string | null | undefined) ?? null,
              (row.location as string | null | undefined) ?? null,
              row.start_time as string,
              row.end_time as string,
              fromBool(Boolean(row.all_day)),
              row.reminder_minutes !== undefined
                ? (row.reminder_minutes as number | null)
                : null,
              String(row.color ?? "#4B6CB7"),
              (row.category as string | null | undefined) ?? null,
              (row.recurrence_rule as string | null | undefined) ?? null,
              (row.remote_id as string | null | undefined) ?? null,
              (row.remote_calendar_id as string | null | undefined) ?? null,
              (row.etag as string | null | undefined) ?? null,
              (row.ics_uid as string | null | undefined) ?? null,
              (row.sync_state as string | null | undefined) ?? null,
              fromBool(Boolean(row.is_archived)),
              stringifyJson(row.metadata) ?? "{}",
              (row.created_at as string | undefined) ?? now,
              (row.updated_at as string | undefined) ?? now,
            );
          }
        });
      }
    },

    compareAndClearEventSyncState(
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
          `UPDATE calendar_events SET ${sets.join(", ")}
           WHERE id = ? AND user_id = ? AND updated_at = ?`,
        )
        .run(...values);
      return Number(res.changes) > 0;
    },
  };
}
