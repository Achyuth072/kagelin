import type { DatabaseSync } from "node:sqlite";
import { fromBool, newId, nowIso, toBool } from "./shared";

export type PushTargetKind = "ntfy" | "webhook";

export interface StoredPushTarget {
  id: string;
  user_id: string;
  enabled: boolean;
  kind: PushTargetKind;
  url: string;
  auth_token: string | null;
  last_error: string | null;
  last_error_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PushTargetPublic {
  id: string;
  enabled: boolean;
  kind: PushTargetKind;
  url: string;
  hasAuthToken: boolean;
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertPushTargetInput {
  enabled: boolean;
  kind: PushTargetKind;
  url: string;
  authToken?: string | null;
  clearAuthToken?: boolean;
}

export type PushTargetDeliveryResult =
  { ok: true } | { ok: false; error: string };

const MAX_ERROR_LENGTH = 200;

function mapPushTarget(row: Record<string, unknown>): StoredPushTarget {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    enabled: toBool(row.enabled),
    kind: row.kind === "webhook" ? "webhook" : "ntfy",
    url: String(row.url),
    auth_token: (row.auth_token as string | null) ?? null,
    last_error: (row.last_error as string | null) ?? null,
    last_error_at: (row.last_error_at as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function toPublicPushTarget(row: StoredPushTarget): PushTargetPublic {
  return {
    id: row.id,
    enabled: row.enabled,
    kind: row.kind,
    url: row.url,
    hasAuthToken: Boolean(row.auth_token && row.auth_token.length > 0),
    lastError: row.last_error,
    lastErrorAt: row.last_error_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createPushTargetsRepo(db: DatabaseSync) {
  return {
    getPushTarget(userId: string): StoredPushTarget | null {
      const row = db
        .prepare("SELECT * FROM push_targets WHERE user_id = ?")
        .get(userId) as Record<string, unknown> | undefined;
      return row ? mapPushTarget(row) : null;
    },

    getPublicPushTarget(userId: string): PushTargetPublic | null {
      const row = this.getPushTarget(userId);
      return row ? toPublicPushTarget(row) : null;
    },

    upsertPushTarget(
      userId: string,
      input: UpsertPushTargetInput,
    ): StoredPushTarget {
      const existing = this.getPushTarget(userId);
      const now = nowIso();
      const trimmedUrl = input.url.trim();
      const trimmedToken =
        typeof input.authToken === "string" ? input.authToken.trim() : "";

      let nextAuthToken: string | null;
      if (input.clearAuthToken === true) {
        nextAuthToken = null;
      } else if (trimmedToken.length > 0) {
        nextAuthToken = trimmedToken;
      } else {
        nextAuthToken = existing?.auth_token ?? null;
      }

      const configChanged =
        existing !== null &&
        (trimmedUrl !== existing.url ||
          input.kind !== existing.kind ||
          nextAuthToken !== existing.auth_token);

      const nextLastError = configChanged
        ? null
        : (existing?.last_error ?? null);
      const nextLastErrorAt = configChanged
        ? null
        : (existing?.last_error_at ?? null);

      const id = existing?.id ?? newId();
      const createdAt = existing?.created_at ?? now;

      db.prepare(
        `INSERT INTO push_targets (
           id, user_id, enabled, kind, url, auth_token, last_error, last_error_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           enabled = excluded.enabled,
           kind = excluded.kind,
           url = excluded.url,
           auth_token = excluded.auth_token,
           last_error = excluded.last_error,
           last_error_at = excluded.last_error_at,
           updated_at = excluded.updated_at`,
      ).run(
        id,
        userId,
        fromBool(input.enabled),
        input.kind,
        trimmedUrl,
        nextAuthToken,
        nextLastError,
        nextLastErrorAt,
        createdAt,
        now,
      );

      return this.getPushTarget(userId)!;
    },

    deletePushTarget(userId: string): boolean {
      const result = db
        .prepare("DELETE FROM push_targets WHERE user_id = ?")
        .run(userId);
      return Number(result.changes) > 0;
    },

    recordPushTargetResult(
      userId: string,
      result: PushTargetDeliveryResult,
    ): void {
      const now = nowIso();
      if (result.ok) {
        db.prepare(
          `UPDATE push_targets
           SET last_error = NULL, last_error_at = NULL, updated_at = ?
           WHERE user_id = ?`,
        ).run(now, userId);
        return;
      }

      const sanitized = result.error
        .replace(/[\r\n]+/g, " ")
        .trim()
        .slice(0, MAX_ERROR_LENGTH);
      db.prepare(
        `UPDATE push_targets
         SET last_error = ?, last_error_at = ?, updated_at = ?
         WHERE user_id = ?`,
      ).run(sanitized || "Push target delivery failed", now, now, userId);
    },

    hasEnabledPushTarget(): boolean {
      const row = db
        .prepare("SELECT 1 FROM push_targets WHERE enabled = 1 LIMIT 1")
        .get();
      return Boolean(row);
    },
  };
}
