import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  CrossUserConflictError,
  RecordNotFoundError,
  VersionConflictError,
} from "@/lib/data/errors";
import type {
  FrequencyPeriod,
  Habit,
  HabitEntry,
  HabitType,
  TargetType,
} from "@/lib/types/habit";
import {
  clampPagination,
  newId,
  nowIso,
  parseJson,
  stringifyJson,
  withImmediateTx,
} from "./shared";

function mapHabit(row: Record<string, unknown>): Habit {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    name: (row.name as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    color: String(row.color ?? "#4B6CB7"),
    icon: (row.icon as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    archived_at: (row.archived_at as string | null) ?? null,
    start_date: (row.start_date as string | null) ?? null,
    sort_order: Number(row.sort_order ?? 0),
    habit_type: (row.habit_type as HabitType | undefined) ?? "boolean",
    frequency_count:
      row.frequency_count !== null && row.frequency_count !== undefined
        ? Number(row.frequency_count)
        : 1,
    frequency_days:
      row.frequency_days !== null && row.frequency_days !== undefined
        ? Number(row.frequency_days)
        : null,
    frequency_period:
      (row.frequency_period as FrequencyPeriod | null | undefined) ?? null,
    target_type: (row.target_type as TargetType | null | undefined) ?? null,
    target_value:
      row.target_value !== null && row.target_value !== undefined
        ? Number(row.target_value)
        : null,
    unit: (row.unit as string | null | undefined) ?? null,
    question: (row.question as string | null | undefined) ?? null,
    reminder_time: (row.reminder_time as string | null | undefined) ?? null,
    reminder_days:
      row.reminder_days !== null && row.reminder_days !== undefined
        ? Number(row.reminder_days)
        : 127,
    show_on_calendar: Boolean(row.show_on_calendar),
    allow_focus_timer: Boolean(row.allow_focus_timer),
    default_duration_minutes:
      row.default_duration_minutes !== null &&
      row.default_duration_minutes !== undefined
        ? Number(row.default_duration_minutes)
        : null,
    source_uuid: (row.source_uuid as string | null | undefined) ?? null,
    version: Number(row.version ?? 1),
  };
}

function mapHabitEntry(row: Record<string, unknown>): HabitEntry {
  return {
    id: String(row.id),
    habit_id: String(row.habit_id),
    date: String(row.date),
    value: Number(row.value ?? 1),
    notes: (row.notes as string | null | undefined) ?? null,
    created_at: String(row.created_at),
  };
}

export function createHabitsRepo(db: DatabaseSync) {
  return {
    listHabits(
      userId: string,
      options?: {
        includeArchived?: boolean;
        ordered?: boolean;
        limit?: number;
        offset?: number;
      },
    ): { data: Habit[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const where = ["user_id = ?"];
      if (!options?.includeArchived) {
        where.push("archived_at IS NULL");
      }
      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM habits WHERE ${where.join(" AND ")}`,
        )
        .get(userId) as { cnt: number };

      const orderBy =
        options?.ordered !== false
          ? "ORDER BY sort_order ASC, created_at ASC, id ASC"
          : "ORDER BY created_at ASC, id ASC";
      const rows = db
        .prepare(
          `SELECT * FROM habits WHERE ${where.join(" AND ")} ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(userId, limit, offset) as Record<string, unknown>[];

      return { data: rows.map(mapHabit), total: totalRow.cnt };
    },

    getHabit(userId: string, id: string): Habit | null {
      const row = db
        .prepare("SELECT * FROM habits WHERE id = ? AND user_id = ?")
        .get(id, userId) as Record<string, unknown> | undefined;
      return row ? mapHabit(row) : null;
    },

    getMaxSortOrder(userId: string): number {
      const row = db
        .prepare(
          "SELECT sort_order FROM habits WHERE user_id = ? ORDER BY sort_order DESC LIMIT 1",
        )
        .get(userId) as { sort_order?: number } | undefined;
      return row?.sort_order ?? -1;
    },

    createHabit(userId: string, input: Record<string, unknown>): Habit {
      const id = (input.id as string | undefined) ?? newId();
      const now = nowIso();
      const createdAt = (input.created_at as string | undefined) ?? now;
      const updatedAt = (input.updated_at as string | undefined) ?? now;

      db.prepare(
        `INSERT INTO habits (
           id, user_id, name, description, color, icon, start_date, sort_order,
           created_at, updated_at, archived_at, source_uuid, question,
           reminder_time, reminder_days, show_on_calendar, allow_focus_timer, default_duration_minutes,
           habit_type, frequency_count,
           frequency_days, frequency_period, target_type, target_value, unit
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      ).run(
        id,
        userId,
        String(input.name ?? ""),
        (input.description as string | null | undefined) ?? null,
        String(input.color ?? "#4B6CB7"),
        (input.icon as string | null | undefined) ?? null,
        (input.start_date as string | null | undefined) ?? null,
        Number(input.sort_order ?? 0),
        createdAt,
        updatedAt,
        (input.archived_at as string | null | undefined) ?? null,
        (input.source_uuid as string | null | undefined) ?? null,
        (input.question as string | null | undefined) ?? null,
        (input.reminder_time as string | null | undefined) ?? null,
        Number(input.reminder_days ?? 127),
        input.show_on_calendar ? 1 : 0,
        input.allow_focus_timer ? 1 : 0,
        input.default_duration_minutes !== undefined
          ? (input.default_duration_minutes as number | null)
          : null,
        String(input.habit_type ?? "boolean"),
        input.frequency_count !== undefined
          ? (input.frequency_count as number | null)
          : 1,
        input.frequency_days !== undefined
          ? (input.frequency_days as number | null)
          : null,
        (input.frequency_period as string | null | undefined) ?? null,
        (input.target_type as string | null | undefined) ?? null,
        input.target_value !== undefined
          ? (input.target_value as number | null)
          : null,
        (input.unit as string | null | undefined) ?? null,
      );

      const habit = this.getHabit(userId, id);
      if (!habit) {
        throw new CrossUserConflictError(`Habit ${id} belongs to another user`);
      }
      return habit;
    },

    updateHabit(
      userId: string,
      id: string,
      updates: Record<string, unknown>,
      expectedVersion?: number,
    ): Habit | null {
      const existing = this.getHabit(userId, id);
      if (!existing) {
        if (expectedVersion !== undefined) {
          throw new RecordNotFoundError({ entityType: "habit", entityId: id });
        }
        return null;
      }

      const resolvedUpdates = { ...updates };
      if (
        "frequency_period" in updates &&
        updates.frequency_period !== existing.frequency_period &&
        !("frequency_days" in updates) &&
        existing.frequency_period !== null &&
        updates.frequency_period !== null
      ) {
        resolvedUpdates.frequency_days =
          updates.frequency_period === "week"
            ? 7
            : updates.frequency_period === "month"
              ? 30
              : 1;
      }

      const fields: string[] = [];
      const values: SQLInputValue[] = [];
      const allowed = [
        "name",
        "description",
        "color",
        "icon",
        "start_date",
        "sort_order",
        "archived_at",
        "source_uuid",
        "question",
        "reminder_time",
        "reminder_days",
        "show_on_calendar",
        "allow_focus_timer",
        "default_duration_minutes",
        "habit_type",
        "frequency_count",
        "frequency_days",
        "frequency_period",
        "target_type",
        "target_value",
        "unit",
      ] as const;

      for (const key of allowed) {
        if (key in resolvedUpdates && resolvedUpdates[key] !== undefined) {
          fields.push(`${key} = ?`);
          const val =
            key === "show_on_calendar" || key === "allow_focus_timer"
              ? resolvedUpdates[key]
                ? 1
                : 0
              : resolvedUpdates[key];
          values.push(val as SQLInputValue);
        }
      }

      fields.push("updated_at = ?");
      values.push((updates.updated_at as string | undefined) ?? nowIso());
      fields.push("version = version + 1");

      if (expectedVersion !== undefined) {
        values.push(id, userId, expectedVersion);
        const row = db
          .prepare(
            `UPDATE habits SET ${fields.join(", ")} WHERE id = ? AND user_id = ? AND version = ? RETURNING *`,
          )
          .get(...values) as Record<string, unknown> | undefined;

        if (!row) {
          const current = db
            .prepare("SELECT version FROM habits WHERE id = ? AND user_id = ?")
            .get(id, userId) as { version: number } | undefined;
          if (current) {
            throw new VersionConflictError({
              entityType: "habit",
              entityId: id,
              expectedVersion,
              actualVersion: Number(current.version),
            });
          }
          throw new RecordNotFoundError({ entityType: "habit", entityId: id });
        }

        return mapHabit(row);
      }

      values.push(id, userId);
      const row = db
        .prepare(
          `UPDATE habits SET ${fields.join(", ")} WHERE id = ? AND user_id = ? RETURNING *`,
        )
        .get(...values) as Record<string, unknown> | undefined;

      return row ? mapHabit(row) : null;
    },

    deleteHabit(userId: string, id: string): boolean {
      const res = db
        .prepare("DELETE FROM habits WHERE id = ? AND user_id = ?")
        .run(id, userId);
      return Number(res.changes) > 0;
    },

    reorderHabits(
      userId: string,
      updates: Array<{ id: string; sort_order: number }>,
    ): void {
      if (updates.length === 0) return;
      withImmediateTx(db, () => {
        const stmt = db.prepare(
          "UPDATE habits SET sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        );
        const now = nowIso();
        for (const item of updates) {
          stmt.run(item.sort_order, now, item.id, userId);
        }
      });
    },

    listHabitEntries(
      userId: string,
      habitIds?: string[],
      options?: { limit?: number; offset?: number },
    ): { data: HabitEntry[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      if (habitIds && habitIds.length === 0) {
        return { data: [], total: 0 };
      }

      const where = ["h.user_id = ?"];
      const params: SQLInputValue[] = [userId];
      if (habitIds && habitIds.length > 0) {
        where.push(`e.habit_id IN (${habitIds.map(() => "?").join(", ")})`);
        params.push(...habitIds);
      }

      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM habit_entries e
           JOIN habits h ON h.id = e.habit_id
           WHERE ${where.join(" AND ")}`,
        )
        .get(...params) as { cnt: number };

      const rows = db
        .prepare(
          `SELECT e.*
           FROM habit_entries e
           JOIN habits h ON h.id = e.habit_id
           WHERE ${where.join(" AND ")}
           ORDER BY e.date ASC, e.id ASC
           LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as Record<string, unknown>[];

      return { data: rows.map(mapHabitEntry), total: totalRow.cnt };
    },

    findHabitEntryId(
      userId: string,
      habitId: string,
      date: string,
    ): string | null {
      const row = db
        .prepare(
          `SELECT e.id
           FROM habit_entries e
           JOIN habits h ON h.id = e.habit_id
           WHERE h.user_id = ? AND e.habit_id = ? AND e.date = ?`,
        )
        .get(userId, habitId, date) as { id?: string } | undefined;
      return row?.id ?? null;
    },

    findHabitEntryIds(
      userId: string,
      habitIds: string[],
      dates: string[],
    ): Array<{ id: string; habit_id: string; date: string }> {
      if (habitIds.length === 0 || dates.length === 0) return [];
      const hPh = habitIds.map(() => "?").join(", ");
      const dPh = dates.map(() => "?").join(", ");
      return db
        .prepare(
          `SELECT e.id, e.habit_id, e.date
           FROM habit_entries e
           JOIN habits h ON h.id = e.habit_id
           WHERE h.user_id = ? AND e.habit_id IN (${hPh}) AND e.date IN (${dPh})`,
        )
        .all(userId, ...habitIds, ...dates) as Array<{
        id: string;
        habit_id: string;
        date: string;
      }>;
    },

    upsertHabitEntry(
      userId: string,
      input: Record<string, unknown>,
    ): HabitEntry {
      return withImmediateTx(db, () => {
        const habitId = String(input.habit_id);
        const date = String(input.date);
        const habit = this.getHabit(userId, habitId);
        if (!habit) {
          throw new Error("Habit not found");
        }

        const existing = db
          .prepare(
            "SELECT * FROM habit_entries WHERE habit_id = ? AND date = ?",
          )
          .get(habitId, date) as Record<string, unknown> | undefined;

        if (existing) {
          if (
            input.id !== undefined &&
            String(input.id) !== String(existing.id)
          ) {
            throw Object.assign(new Error("habit_entries.id cannot change"), {
              hint: "habit_entry_id_changed",
            });
          }
          db.prepare(
            "UPDATE habit_entries SET value = ?, notes = ? WHERE id = ?",
          ).run(
            Number(input.value ?? 1),
            "notes" in input
              ? ((input.notes as string | null | undefined) ?? null)
              : ((existing.notes as string | null | undefined) ?? null),
            String(existing.id),
          );
          const updated = db
            .prepare("SELECT * FROM habit_entries WHERE id = ?")
            .get(String(existing.id)) as Record<string, unknown>;
          return mapHabitEntry(updated);
        }

        const id = (input.id as string | undefined) ?? newId();
        const createdAt = (input.created_at as string | undefined) ?? nowIso();
        db.prepare(
          `INSERT INTO habit_entries (id, habit_id, date, value, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          habitId,
          date,
          Number(input.value ?? 1),
          (input.notes as string | null | undefined) ?? null,
          createdAt,
        );
        const inserted = db
          .prepare("SELECT * FROM habit_entries WHERE id = ?")
          .get(id) as Record<string, unknown>;
        return mapHabitEntry(inserted);
      });
    },

    insertHabitEntries(
      userId: string,
      inputs: Record<string, unknown>[],
    ): void {
      if (inputs.length === 0) return;
      withImmediateTx(db, () => {
        const ownHabit = db.prepare(
          "SELECT 1 FROM habits WHERE id = ? AND user_id = ?",
        );
        const insert = db.prepare(
          `INSERT INTO habit_entries (id, habit_id, date, value, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        const now = nowIso();
        for (const input of inputs) {
          const habitId = String(input.habit_id);
          if (!ownHabit.get(habitId, userId)) {
            throw new Error("Habit not found");
          }
          insert.run(
            (input.id as string | undefined) ?? newId(),
            habitId,
            String(input.date),
            Number(input.value ?? 1),
            (input.notes as string | null | undefined) ?? null,
            (input.created_at as string | undefined) ?? now,
          );
        }
      });
    },

    upsertHabitEntries(
      userId: string,
      inputs: Record<string, unknown>[],
    ): void {
      if (inputs.length === 0) return;
      withImmediateTx(db, () => {
        for (const input of inputs) {
          this.upsertHabitEntry(userId, input);
        }
      });
    },

    deleteHabitEntry(userId: string, habitId: string, date: string): void {
      db.prepare(
        `DELETE FROM habit_entries
         WHERE habit_id = ? AND date = ?
           AND EXISTS (SELECT 1 FROM habits WHERE id = ? AND user_id = ?)`,
      ).run(habitId, date, habitId, userId);
    },

    deleteRestHabitEntries(
      userId: string,
      habitIds: string[],
      dates: string[],
      restValue: number,
    ): void {
      if (habitIds.length === 0 || dates.length === 0) return;
      const hPh = habitIds.map(() => "?").join(", ");
      const dPh = dates.map(() => "?").join(", ");
      db.prepare(
        `DELETE FROM habit_entries
         WHERE habit_id IN (${hPh})
           AND date IN (${dPh})
           AND value = ?
           AND EXISTS (SELECT 1 FROM habits WHERE id = habit_entries.habit_id AND user_id = ?)`,
      ).run(...habitIds, ...dates, restValue, userId);
    },

    recordHabitEntryAction(
      userId: string,
      habitId: string,
      date: string,
      state: "done" | "skipped" | "skip",
    ):
      | { outcome: "not_found" }
      | { outcome: "measurable" }
      | { outcome: "ok"; entry: HabitEntry } {
      const habit = this.getHabit(userId, habitId);
      if (!habit) return { outcome: "not_found" };
      const isSkip = state === "skipped" || state === "skip";
      if (!isSkip && habit.habit_type === "measurable") {
        return { outcome: "measurable" };
      }
      const value = isSkip ? -2 : 1;
      const entry = this.upsertHabitEntry(userId, {
        habit_id: habitId,
        date,
        value,
      });
      return { outcome: "ok", entry };
    },

    listHabitImports(
      userId: string,
      options?: { limit?: number; offset?: number },
    ): { data: Record<string, unknown>[]; total: number } {
      const { limit, offset } = clampPagination(
        options?.limit,
        options?.offset,
      );
      const totalRow = db
        .prepare("SELECT COUNT(*) AS cnt FROM habit_imports WHERE user_id = ?")
        .get(userId) as { cnt: number };
      const rows = db
        .prepare(
          "SELECT * FROM habit_imports WHERE user_id = ? ORDER BY created_at ASC, id ASC LIMIT ? OFFSET ?",
        )
        .all(userId, limit, offset) as Record<string, unknown>[];
      return {
        data: rows.map((r) => ({
          ...r,
          raw: parseJson(r.raw, {}),
        })),
        total: totalRow.cnt,
      };
    },

    createHabitImport(userId: string, input: Record<string, unknown>): void {
      const id = (input.id as string | undefined) ?? newId();
      db.prepare(
        `INSERT INTO habit_imports (id, user_id, source_app, file_name, raw, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        userId,
        String(input.source_app ?? "uhabits"),
        (input.file_name as string | null | undefined) ?? null,
        stringifyJson(input.raw) ?? "{}",
        (input.created_at as string | undefined) ?? nowIso(),
      );
    },

    deleteHabitImport(userId: string, id: string): boolean {
      const res = db
        .prepare("DELETE FROM habit_imports WHERE id = ? AND user_id = ?")
        .run(id, userId);
      return Number(res.changes) > 0;
    },
  };
}
