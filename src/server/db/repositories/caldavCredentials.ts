import type { DatabaseSync } from "node:sqlite";
import type {
  CalDavCredentialRecord,
  CalDavCredentialStore,
  CalDavProvider,
} from "@/lib/api/handlers/caldav";
import { newId, nowIso } from "./shared";

function mapRow(row: Record<string, unknown>): CalDavCredentialRecord {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    provider: row.provider as CalDavProvider,
    canonical_origin: String(row.canonical_origin),
    principal_url: (row.principal_url as string | null) ?? null,
    calendar_home_url: String(row.calendar_home_url),
    username_ciphertext: String(row.username_ciphertext),
    username_iv: String(row.username_iv),
    password_ciphertext: String(row.password_ciphertext),
    password_iv: String(row.password_iv),
  };
}

export function createCalDavCredentialsRepo(
  db: DatabaseSync,
): CalDavCredentialStore {
  return {
    async insertCredential(input) {
      const id = newId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO caldav_credentials (
          id, user_id, provider, canonical_origin, principal_url, calendar_home_url,
          username_ciphertext, username_iv, password_ciphertext, password_iv,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.user_id,
        input.provider,
        input.canonical_origin,
        input.principal_url,
        input.calendar_home_url,
        input.username_ciphertext,
        input.username_iv,
        input.password_ciphertext,
        input.password_iv,
        now,
        now,
      );
      return { id };
    },

    async getCredential(connectionId, userId) {
      const row = db
        .prepare(
          "SELECT * FROM caldav_credentials WHERE id = ? AND user_id = ?",
        )
        .get(connectionId, userId) as Record<string, unknown> | undefined;
      return row ? mapRow(row) : null;
    },

    async updateCredentialSecrets(connectionId, userId, patch) {
      const now = nowIso();
      const result =
        patch.username_ciphertext !== undefined &&
        patch.username_iv !== undefined
          ? db
              .prepare(
                `UPDATE caldav_credentials
                 SET username_ciphertext = ?, username_iv = ?,
                     password_ciphertext = ?, password_iv = ?, updated_at = ?
                 WHERE id = ? AND user_id = ?`,
              )
              .run(
                patch.username_ciphertext,
                patch.username_iv,
                patch.password_ciphertext,
                patch.password_iv,
                now,
                connectionId,
                userId,
              )
          : db
              .prepare(
                `UPDATE caldav_credentials
                 SET password_ciphertext = ?, password_iv = ?, updated_at = ?
                 WHERE id = ? AND user_id = ?`,
              )
              .run(
                patch.password_ciphertext,
                patch.password_iv,
                now,
                connectionId,
                userId,
              );
      return result.changes > 0;
    },

    async deleteCredential(connectionId, userId) {
      db.prepare(
        "UPDATE external_calendars SET connection_id = NULL WHERE user_id = ? AND connection_id = ?",
      ).run(userId, connectionId);
      const result = db
        .prepare("DELETE FROM caldav_credentials WHERE id = ? AND user_id = ?")
        .run(connectionId, userId);
      return result.changes > 0;
    },
  };
}
