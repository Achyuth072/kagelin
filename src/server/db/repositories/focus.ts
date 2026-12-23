import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { FocusLog } from "@/lib/types/focus";
import type { Habit } from "@/lib/types/habit";
import type { UserTimerStateRow } from "@/lib/data/types";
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
import { syncTimerNotifications } from "./notifications";

function mapFocusLog(row: Record<string, unknown>): FocusLog {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    task_id: (row.task_id as string | null) ?? null,
    habit_id: (row.habit_id as string | null) ?? null,
    start_time: String(row.start_time),
    end_time: (row.end_time as string | null) ?? null,
    duration_seconds: Number(row.duration_seconds ?? 0),
    created_at: String(row.created_at),
  };
}

function mapTimerState(row: Record<string, unknown>): UserTimerStateRow {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    mode: String(row.mode ?? "focus"),
    remaining_seconds: Number(row.remaining_seconds ?? 1500),
    is_running: toBool(row.is_running),
    active_task_id: (row.active_task_id as string | null) ?? null,
    active_habit_id: (row.active_habit_id as string | null) ?? null,
    ends_at: (row.ends_at as string | null) ?? null,
    source_device_id: (row.source_device_id as string | null) ?? null,
    completed_sessions: Number(row.completed_sessions ?? 0),
    settings: parseJson(row.settings, null),
    updated_at: String(row.updated_at),
  };
}

export function createFocusRepo(db: DatabaseSync) {
  return {
    listFocusLogs(
      userId: string,
      options?: {
        startIso?: string;
        endIso?: string;
        limit?: number;
        offset?: number;
        ascending?: boolean;
      },
    ): { data: FocusLog[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const where = ["user_id = ?"];
      const params: SQLInputValue[] = [userId];
      if (options?.startIso) {
        where.push("start_time >= ?");
        params.push(options.startIso);
      }
      if (options?.endIso) {
        where.push("start_time <= ?");
        params.push(options.endIso);
      }

      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM focus_logs WHERE ${where.join(" AND ")}`,
        )
        .get(...params) as { cnt: number };

      const dir = options?.ascending ? "ASC" : "DESC";
      const rows = db
        .prepare(
          `SELECT * FROM focus_logs WHERE ${where.join(" AND ")} ORDER BY start_time ${dir}, id ASC LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as Record<string, unknown>[];

      return { data: rows.map(mapFocusLog), total: totalRow.cnt };
    },

    hasFocusLog(userId: string): boolean {
      const row = db
        .prepare("SELECT id FROM focus_logs WHERE user_id = ? LIMIT 1")
        .get(userId);
      return Boolean(row);
    },

    countFocusLogsSince(userId: string, startIso: string): number {
      const row = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM focus_logs WHERE user_id = ? AND start_time >= ?",
        )
        .get(userId, startIso) as { cnt: number };
      return row.cnt;
    },

    getFocusTotalSecondsSince(userId: string, startIso: string): number {
      const row = db
        .prepare(
          "SELECT COALESCE(SUM(duration_seconds), 0) AS total FROM focus_logs WHERE user_id = ? AND start_time >= ?",
        )
        .get(userId, startIso) as { total: number };
      return Number(row.total ?? 0);
    },

    listCompletedTaskTimestamps(
      userId: string,
      startIso: string,
    ): Array<{ completed_at: string | null }> {
      return db
        .prepare(
          "SELECT completed_at FROM tasks WHERE user_id = ? AND is_completed = 1 AND completed_at >= ? ORDER BY completed_at ASC, id ASC",
        )
        .all(userId, startIso) as Array<{ completed_at: string | null }>;
    },

    listStatsTasks(userId: string): Array<{
      is_completed: boolean;
      completed_at: string | null;
      project_id: string | null;
      priority: 1 | 2 | 3 | 4;
    }> {
      const rows = db
        .prepare(
          "SELECT is_completed, completed_at, project_id, priority FROM tasks WHERE user_id = ? ORDER BY id ASC",
        )
        .all(userId) as Record<string, unknown>[];
      return rows.map((r) => ({
        is_completed: toBool(r.is_completed),
        completed_at: (r.completed_at as string | null) ?? null,
        project_id: (r.project_id as string | null) ?? null,
        priority: Number(r.priority ?? 4) as 1 | 2 | 3 | 4,
      }));
    },

    listStatsHabitEntries(
      userId: string,
      startDate?: string,
    ): Array<{ habit_id: string; date: string; value: number }> {
      if (startDate) {
        return db
          .prepare(
            `SELECT e.habit_id, e.date, e.value
             FROM habit_entries e
             JOIN habits h ON h.id = e.habit_id
             WHERE h.user_id = ? AND e.date >= ?
             ORDER BY e.date ASC, e.id ASC`,
          )
          .all(userId, startDate) as Array<{
          habit_id: string;
          date: string;
          value: number;
        }>;
      }
      return db
        .prepare(
          `SELECT e.habit_id, e.date, e.value
           FROM habit_entries e
           JOIN habits h ON h.id = e.habit_id
           WHERE h.user_id = ?
           ORDER BY e.date ASC, e.id ASC`,
        )
        .all(userId) as Array<{
        habit_id: string;
        date: string;
        value: number;
      }>;
    },

    listStatsHabits(userId: string): Array<{
      id: string;
      habit_type: Habit["habit_type"];
      target_type: Habit["target_type"];
      target_value: number | null;
    }> {
      return db
        .prepare(
          "SELECT id, habit_type, target_type, target_value FROM habits WHERE user_id = ? ORDER BY id ASC",
        )
        .all(userId) as Array<{
        id: string;
        habit_type: Habit["habit_type"];
        target_type: Habit["target_type"];
        target_value: number | null;
      }>;
    },

    createFocusLog(userId: string, input: Record<string, unknown>): FocusLog {
      const id = (input.id as string | undefined) ?? newId();
      const createdAt = (input.created_at as string | undefined) ?? nowIso();
      db.prepare(
        `INSERT INTO focus_logs (id, user_id, task_id, habit_id, start_time, end_time, duration_seconds, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        userId,
        (input.task_id as string | null | undefined) ?? null,
        (input.habit_id as string | null | undefined) ?? null,
        String(input.start_time),
        (input.end_time as string | null | undefined) ?? null,
        input.duration_seconds !== undefined
          ? (input.duration_seconds as number | null)
          : null,
        createdAt,
      );
      const row = db
        .prepare("SELECT * FROM focus_logs WHERE id = ?")
        .get(id) as Record<string, unknown>;
      return mapFocusLog(row);
    },

    getFocusLog(userId: string, id: string): FocusLog | null {
      const row = db
        .prepare("SELECT * FROM focus_logs WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown> | undefined;
      return row ? mapFocusLog(row) : null;
    },

    updateFocusLog(
      userId: string,
      id: string,
      updates: Record<string, unknown>,
    ): FocusLog | null {
      const existing = this.getFocusLog(userId, id);
      if (!existing) return null;

      const fields: string[] = [];
      const values: SQLInputValue[] = [];
      const allowed = [
        "task_id",
        "start_time",
        "end_time",
        "duration_seconds",
      ] as const;

      for (const key of allowed) {
        if (key in updates && updates[key] !== undefined) {
          fields.push(`${key} = ?`);
          values.push(updates[key] as SQLInputValue);
        }
      }

      if (fields.length === 0) return existing;
      values.push(id, userId);
      db.prepare(
        `UPDATE focus_logs SET ${fields.join(", ")} WHERE id = ? AND user_id = ?`,
      ).run(...values);
      return this.getFocusLog(userId, id);
    },

    deleteFocusLog(userId: string, id: string): boolean {
      const res = db
        .prepare("DELETE FROM focus_logs WHERE id = ? AND user_id = ?")
        .run(id, userId);
      return Number(res.changes) > 0;
    },

    getTimerState(userId: string): UserTimerStateRow | null {
      const row = db
        .prepare("SELECT * FROM user_timer_state WHERE user_id = ?")
        .get(userId) as Record<string, unknown> | undefined;
      return row ? mapTimerState(row) : null;
    },

    upsertTimerState(
      userId: string,
      row: Record<string, unknown>,
    ): UserTimerStateRow {
      return withImmediateTx(db, () => {
        const id = (row.id as string | undefined) ?? newId();
        const mode = String(row.mode ?? "focus");
        const isRunning = Boolean(row.is_running ?? false);
        const endsAt = (row.ends_at as string | null | undefined) ?? null;
        const updatedAt = (row.updated_at as string | undefined) ?? nowIso();

        db.prepare(
          `INSERT INTO user_timer_state (
             id, user_id, mode, remaining_seconds, is_running, active_task_id, active_habit_id,
             ends_at, source_device_id, completed_sessions, settings, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             mode = excluded.mode,
             remaining_seconds = excluded.remaining_seconds,
             is_running = excluded.is_running,
             active_task_id = excluded.active_task_id,
             active_habit_id = excluded.active_habit_id,
             ends_at = excluded.ends_at,
             source_device_id = excluded.source_device_id,
             completed_sessions = excluded.completed_sessions,
             settings = excluded.settings,
             updated_at = excluded.updated_at`,
        ).run(
          id,
          userId,
          mode,
          Number(row.remaining_seconds ?? 1500),
          fromBool(isRunning),
          (row.active_task_id as string | null | undefined) ?? null,
          (row.active_habit_id as string | null | undefined) ?? null,
          endsAt,
          (row.source_device_id as string | null | undefined) ?? null,
          Number(row.completed_sessions ?? 0),
          stringifyJson(row.settings),
          updatedAt,
        );

        syncTimerNotifications(db, userId, {
          is_running: isRunning,
          ends_at: endsAt,
          mode,
        });

        return this.getTimerState(userId)!;
      });
    },

    updateTimerState(
      userId: string,
      updates: Record<string, unknown>,
    ): UserTimerStateRow | null {
      return withImmediateTx(db, () => {
        const existing = this.getTimerState(userId);
        if (!existing) return null;

        const fields: string[] = [];
        const values: SQLInputValue[] = [];
        const scalarKeys = [
          "mode",
          "remaining_seconds",
          "active_task_id",
          "active_habit_id",
          "ends_at",
          "source_device_id",
          "completed_sessions",
        ] as const;

        for (const key of scalarKeys) {
          if (key in updates && updates[key] !== undefined) {
            fields.push(`${key} = ?`);
            values.push(updates[key] as SQLInputValue);
          }
        }
        if ("is_running" in updates && updates.is_running !== undefined) {
          fields.push("is_running = ?");
          values.push(fromBool(updates.is_running));
        }
        if ("settings" in updates && updates.settings !== undefined) {
          fields.push("settings = ?");
          values.push(stringifyJson(updates.settings));
        }

        fields.push("updated_at = ?");
        values.push((updates.updated_at as string | undefined) ?? nowIso());
        values.push(userId);

        db.prepare(
          `UPDATE user_timer_state SET ${fields.join(", ")} WHERE user_id = ?`,
        ).run(...values);

        const updated = this.getTimerState(userId)!;
        syncTimerNotifications(db, userId, {
          is_running: Boolean(updated.is_running),
          ends_at: (updated.ends_at as string | null) ?? null,
          mode: String(updated.mode ?? "focus"),
        });

        return updated;
      });
    },

    claimTimerCompletion(
      userId: string,
      expectedEndsAt: string,
      nextState?: Record<string, unknown>,
    ): boolean {
      return withImmediateTx(db, () => {
        const next = nextState ?? {};
        const isRunning = Boolean(next.is_running ?? false);
        const endsAt = (next.ends_at as string | null | undefined) ?? null;
        const updatedAt = (next.updated_at as string | undefined) ?? nowIso();

        const fields: string[] = ["is_running = ?", "updated_at = ?"];
        const values: SQLInputValue[] = [fromBool(isRunning), updatedAt];

        if ("mode" in next && next.mode !== undefined) {
          fields.push("mode = ?");
          values.push(String(next.mode));
        }
        if (
          "remaining_seconds" in next &&
          next.remaining_seconds !== undefined
        ) {
          fields.push("remaining_seconds = ?");
          values.push(Number(next.remaining_seconds));
        }
        if ("ends_at" in next) {
          fields.push("ends_at = ?");
          values.push(endsAt);
        }
        if (
          "completed_sessions" in next &&
          next.completed_sessions !== undefined
        ) {
          fields.push("completed_sessions = ?");
          values.push(Number(next.completed_sessions));
        }
        if ("source_device_id" in next) {
          fields.push("source_device_id = ?");
          values.push(
            (next.source_device_id as string | null | undefined) ?? null,
          );
        }
        if ("active_task_id" in next) {
          fields.push("active_task_id = ?");
          values.push(
            (next.active_task_id as string | null | undefined) ?? null,
          );
        }
        if ("active_habit_id" in next) {
          fields.push("active_habit_id = ?");
          values.push(
            (next.active_habit_id as string | null | undefined) ?? null,
          );
        }

        values.push(userId, expectedEndsAt);

        const res = db
          .prepare(
            `UPDATE user_timer_state
             SET ${fields.join(", ")}
             WHERE user_id = ? AND is_running = 1 AND ends_at = ?`,
          )
          .run(...values);

        const claimed = Number(res.changes) > 0;
        if (claimed) {
          const current = this.getTimerState(userId);
          if (current) {
            syncTimerNotifications(db, userId, {
              is_running: Boolean(current.is_running),
              ends_at: (current.ends_at as string | null) ?? null,
              mode: String(current.mode ?? "focus"),
            });
          }
        }
        return claimed;
      });
    },
  };
}
