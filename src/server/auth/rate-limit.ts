import type { DatabaseSync } from "node:sqlite";

export const AUTH_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_MAX_IP_FAILURES = 10;
export const ACCOUNT_IDLE_DECAY_MS = 24 * 60 * 60 * 1000;
export const ACCOUNT_MAX_BACKOFF_SECONDS = 300;
export const MAX_AUTH_RATE_LIMIT_ROWS = 5000;
export const MAX_IN_FLIGHT_LOGINS_PER_IP = 2;

export const ACCOUNT_BUCKET_KEY = "acct:owner";

const UPSERT_RATE_LIMIT_SQL = `INSERT INTO auth_rate_limits (bucket_key, fail_count, window_start, locked_until, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         fail_count = excluded.fail_count,
         window_start = excluded.window_start,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`;

const inFlightLoginsByIp = new Map<string, number>();

export function acquireInFlightLoginSlot(ip: string): boolean {
  const current = inFlightLoginsByIp.get(ip) ?? 0;
  if (current >= MAX_IN_FLIGHT_LOGINS_PER_IP) return false;
  inFlightLoginsByIp.set(ip, current + 1);
  return true;
}

export function releaseInFlightLoginSlot(ip: string): void {
  const current = inFlightLoginsByIp.get(ip) ?? 0;
  if (current <= 1) {
    inFlightLoginsByIp.delete(ip);
  } else {
    inFlightLoginsByIp.set(ip, current - 1);
  }
}

interface RateLimitRow {
  bucket_key: string;
  fail_count: number;
  window_start: number;
  locked_until: number;
  updated_at: number;
}

export function checkAuthRateLimit(
  db: DatabaseSync,
  ip: string,
  options?: { checkAccount?: boolean; nowMs?: number },
): { allowed: boolean; retryAfterSeconds: number } {
  const now = options?.nowMs ?? Date.now();
  const keys = [`ip:${ip}`];
  if (options?.checkAccount) {
    keys.push(ACCOUNT_BUCKET_KEY);
  }

  let maxRetrySeconds = 0;
  for (const key of keys) {
    const row = db
      .prepare(
        "SELECT bucket_key, fail_count, window_start, locked_until, updated_at FROM auth_rate_limits WHERE bucket_key = ?",
      )
      .get(key) as RateLimitRow | undefined;
    if (!row) continue;

    if (row.locked_until > now) {
      const retry = Math.max(1, Math.ceil((row.locked_until - now) / 1000));
      if (retry > maxRetrySeconds) maxRetrySeconds = retry;
    }
  }

  if (maxRetrySeconds > 0) {
    return { allowed: false, retryAfterSeconds: maxRetrySeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordAuthFailure(
  db: DatabaseSync,
  ip: string,
  options?: { recordAccount?: boolean; nowMs?: number },
): void {
  const now = options?.nowMs ?? Date.now();
  const ipKey = `ip:${ip}`;

  const upsertRateLimit = db.prepare(UPSERT_RATE_LIMIT_SQL);
  db.exec("BEGIN IMMEDIATE");
  try {
    // 1. Update per-IP bucket
    const ipRow = db
      .prepare(
        "SELECT fail_count, window_start, locked_until FROM auth_rate_limits WHERE bucket_key = ?",
      )
      .get(ipKey) as
      | { fail_count: number; window_start: number; locked_until: number }
      | undefined;

    let nextIpCount = 1;
    let nextIpWindowStart = now;
    if (
      ipRow &&
      now - ipRow.window_start < AUTH_WINDOW_MS &&
      ipRow.locked_until <= now
    ) {
      nextIpCount = ipRow.fail_count + 1;
      nextIpWindowStart = ipRow.window_start;
    }
    const nextIpLockedUntil =
      nextIpCount >= AUTH_MAX_IP_FAILURES ? now + AUTH_WINDOW_MS : 0;

    upsertRateLimit.run(
      ipKey,
      nextIpCount,
      nextIpWindowStart,
      nextIpLockedUntil,
      now,
    );

    // 2. Update account-level progressive backoff bucket (if requested)
    if (options?.recordAccount) {
      const acctRow = db
        .prepare(
          "SELECT fail_count, window_start, updated_at FROM auth_rate_limits WHERE bucket_key = ?",
        )
        .get(ACCOUNT_BUCKET_KEY) as
        | { fail_count: number; window_start: number; updated_at: number }
        | undefined;

      const decayed =
        !acctRow || now - acctRow.updated_at >= ACCOUNT_IDLE_DECAY_MS;
      const nextAcctCount = decayed ? 1 : acctRow.fail_count + 1;
      const nextAcctWindowStart = decayed ? now : acctRow.window_start;
      const cooldownSeconds =
        nextAcctCount >= 5
          ? Math.min(2 ** (nextAcctCount - 5), ACCOUNT_MAX_BACKOFF_SECONDS)
          : 0;
      const nextAcctLockedUntil =
        cooldownSeconds > 0 ? now + cooldownSeconds * 1000 : 0;

      upsertRateLimit.run(
        ACCOUNT_BUCKET_KEY,
        nextAcctCount,
        nextAcctWindowStart,
        nextAcctLockedUntil,
        now,
      );
    }

    // 3. Bound table size (never evicting acct:owner)
    const countRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM auth_rate_limits")
      .get() as { cnt: number };
    if (countRow.cnt > MAX_AUTH_RATE_LIMIT_ROWS) {
      db.prepare(
        "DELETE FROM auth_rate_limits WHERE bucket_key LIKE 'ip:%' AND updated_at < ? AND locked_until <= ?",
      ).run(now - AUTH_WINDOW_MS, now);

      const afterPrune = db
        .prepare("SELECT COUNT(*) AS cnt FROM auth_rate_limits")
        .get() as { cnt: number };
      const overflow = afterPrune.cnt - MAX_AUTH_RATE_LIMIT_ROWS;
      if (overflow > 0) {
        db.prepare(
          `DELETE FROM auth_rate_limits
           WHERE bucket_key IN (
             SELECT bucket_key FROM auth_rate_limits
             WHERE bucket_key LIKE 'ip:%'
             ORDER BY updated_at ASC
             LIMIT ?
           )`,
        ).run(overflow);
      }
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function clearAccountAuthFailures(db: DatabaseSync): void {
  db.prepare("DELETE FROM auth_rate_limits WHERE bucket_key = ?").run(
    ACCOUNT_BUCKET_KEY,
  );
}

export function resetAuthRateLimitForTesting(db?: DatabaseSync): void {
  inFlightLoginsByIp.clear();
  if (db) {
    db.prepare("DELETE FROM auth_rate_limits").run();
  }
}
