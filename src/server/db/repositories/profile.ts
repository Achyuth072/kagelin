import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  DEFAULT_USER_SETTINGS,
  type Profile,
  type UserSettings,
} from "@/lib/types/profile";
import {
  newId,
  nowIso,
  parseJson,
  stringifyJson,
  toBool,
  withImmediateTx,
} from "./shared";

function mapProfile(row: Record<string, unknown>): Profile {
  return {
    id: String(row.id),
    display_name: (row.display_name as string | null) ?? null,
    settings: parseJson<UserSettings>(row.settings, DEFAULT_USER_SETTINGS),
    timezone: String(row.timezone ?? "UTC"),
    is_premium: toBool(row.is_premium),
    is_admin: toBool(row.is_admin),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export interface StoredPushSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  subscription: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export function createProfileRepo(db: DatabaseSync) {
  return {
    getProfile(userId: string): Profile | null {
      const row = db
        .prepare("SELECT * FROM profiles WHERE id = ?")
        .get(userId) as Record<string, unknown> | undefined;
      return row ? mapProfile(row) : null;
    },

    updateProfile(
      userId: string,
      updates: Record<string, unknown>,
    ): Profile | null {
      const existing = this.getProfile(userId);
      if (!existing) return null;

      const fields: string[] = [];
      const values: SQLInputValue[] = [];

      if ("display_name" in updates) {
        fields.push("display_name = ?");
        values.push(
          (updates.display_name as string | null | undefined) ?? null,
        );
      }
      if ("timezone" in updates && updates.timezone !== undefined) {
        fields.push("timezone = ?");
        values.push(String(updates.timezone));
      }
      if ("settings" in updates && updates.settings !== undefined) {
        fields.push("settings = ?");
        values.push(stringifyJson(updates.settings) ?? "{}");
      }

      fields.push("updated_at = ?");
      values.push((updates.updated_at as string | undefined) ?? nowIso());
      values.push(userId);

      db.prepare(`UPDATE profiles SET ${fields.join(", ")} WHERE id = ?`).run(
        ...values,
      );

      return this.getProfile(userId);
    },

    upsertBackupProfile(
      userId: string,
      profile: Record<string, unknown>,
    ): void {
      const now = nowIso();
      db.prepare(
        `INSERT INTO profiles (id, display_name, settings, timezone, is_premium, is_admin, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, 0, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           display_name = COALESCE(excluded.display_name, profiles.display_name),
           settings = excluded.settings,
           timezone = excluded.timezone,
           updated_at = excluded.updated_at`,
      ).run(
        userId,
        (profile.display_name as string | null | undefined) ?? null,
        stringifyJson(profile.settings) ?? "{}",
        String(profile.timezone ?? "UTC"),
        (profile.created_at as string | undefined) ?? now,
        (profile.updated_at as string | undefined) ?? now,
      );
    },

    clearAccountData(userId: string): void {
      withImmediateTx(db, () => {
        const tables = [
          "tasks",
          "projects",
          "labels",
          "habits",
          "focus_logs",
          "calendar_events",
          "notification_queue",
        ];
        for (const table of tables) {
          db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
        }
      });
    },

    listPushSubscriptions(userId?: string): StoredPushSubscription[] {
      const rows = userId
        ? (db
            .prepare(
              "SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY created_at ASC",
            )
            .all(userId) as Record<string, unknown>[])
        : (db
            .prepare("SELECT * FROM push_subscriptions ORDER BY created_at ASC")
            .all() as Record<string, unknown>[]);

      return rows.map((r) => ({
        id: String(r.id),
        user_id: String(r.user_id),
        endpoint: String(r.endpoint),
        subscription: parseJson(r.subscription, {}),
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
      }));
    },

    countPushSubscriptions(): number {
      const row = db
        .prepare("SELECT COUNT(*) AS cnt FROM push_subscriptions")
        .get() as { cnt: number };
      return row.cnt;
    },

    upsertPushSubscription(
      userId: string,
      endpoint: string,
      subscription: Record<string, unknown>,
    ): StoredPushSubscription {
      const id = newId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, subscription, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, endpoint) DO UPDATE SET
           subscription = excluded.subscription,
           updated_at = excluded.updated_at`,
      ).run(id, userId, endpoint, JSON.stringify(subscription), now, now);

      const row = db
        .prepare(
          "SELECT * FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
        )
        .get(userId, endpoint) as Record<string, unknown>;

      return {
        id: String(row.id),
        user_id: String(row.user_id),
        endpoint: String(row.endpoint),
        subscription: parseJson(row.subscription, {}),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      };
    },

    deletePushSubscription(userId: string, endpoint: string): boolean {
      const res = db
        .prepare(
          "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
        )
        .run(userId, endpoint);
      return Number(res.changes) > 0;
    },
  };
}
