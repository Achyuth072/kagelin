import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const LEGACY_SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 32 * 1024 * 1024,
};
const LEGACY_SCRYPT_KEYLEN = 64;

// OWASP primary Argon2id profile: 19 MiB RAM, 3 passes, parallelism 1.
// Peak off-heap KDF memory at MAX_CONCURRENT_SCRYPT = 2 is ~38 MiB,
// staying safely inside the 256 MB Docker container ceiling.
export const ARGON2_PARAMS = {
  memory: 19456,
  passes: 3,
  parallelism: 1,
  tagLength: 32,
} as const;

const ARGON2_PREFIX = `argon2id$m=${ARGON2_PARAMS.memory},t=${ARGON2_PARAMS.passes},p=${ARGON2_PARAMS.parallelism}$`;
const ARGON2_MIN_MEMORY = 8192;
const ARGON2_MAX_MEMORY = 65536;
const ARGON2_MIN_PASSES = 1;
const ARGON2_MAX_PASSES = 10;
const ARGON2_MIN_PARALLELISM = 1;
const ARGON2_MAX_PARALLELISM = 4;

const MAX_CONCURRENT_SCRYPT = 2;
export const MAX_KDF_QUEUE = 8;

export class KdfBusyError extends Error {
  constructor() {
    super("Authentication service is temporarily busy");
    this.name = "KdfBusyError";
  }
}

let activeScrypt = 0;
let peakScrypt = 0;
const waitQueue: Array<() => void> = [];

async function acquireScryptSlot(): Promise<void> {
  if (activeScrypt < MAX_CONCURRENT_SCRYPT) {
    activeScrypt++;
    if (activeScrypt > peakScrypt) peakScrypt = activeScrypt;
    return;
  }
  if (waitQueue.length >= MAX_KDF_QUEUE) {
    throw new KdfBusyError();
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeScrypt++;
      if (activeScrypt > peakScrypt) peakScrypt = activeScrypt;
      resolve();
    });
  });
}

function releaseScryptSlot(): void {
  activeScrypt = Math.max(0, activeScrypt - 1);
  const next = waitQueue.shift();
  if (next) next();
}

export function getScryptStatsForTesting(): {
  active: number;
  peak: number;
} {
  return { active: activeScrypt, peak: peakScrypt };
}

export function resetScryptPeakForTesting(): void {
  peakScrypt = activeScrypt;
}

function legacyScryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      LEGACY_SCRYPT_KEYLEN,
      LEGACY_SCRYPT_PARAMS,
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      },
    );
  });
}

function argon2Async(
  password: string,
  saltHex: string,
  params: {
    memory: number;
    passes: number;
    parallelism: number;
    tagLength: number;
  },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.argon2(
      "argon2id",
      {
        message: password,
        nonce: Buffer.from(saltHex, "hex"),
        memory: params.memory,
        passes: params.passes,
        parallelism: params.parallelism,
        tagLength: params.tagLength,
      },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      },
    );
  });
}

export async function hashPassword(
  password: string,
): Promise<{ hash: string; salt: string }> {
  const salt = crypto.randomBytes(16).toString("hex");
  await acquireScryptSlot();
  try {
    const derived = await argon2Async(password, salt, ARGON2_PARAMS);
    return { hash: `${ARGON2_PREFIX}${derived.toString("hex")}`, salt };
  } finally {
    releaseScryptSlot();
  }
}

export function needsPasswordRehash(storedHash: string): boolean {
  return !storedHash.startsWith(ARGON2_PREFIX);
}

export async function verifyPassword(
  password: string,
  salt: string,
  storedHash: string,
): Promise<boolean> {
  await acquireScryptSlot();
  try {
    if (storedHash.startsWith("argon2id$")) {
      const match = /^argon2id\$m=(\d+),t=(\d+),p=(\d+)\$([0-9a-f]+)$/i.exec(
        storedHash,
      );
      if (!match) return false;
      const memory = Number(match[1]);
      const passes = Number(match[2]);
      const parallelism = Number(match[3]);
      const expectedHex = match[4];
      if (
        !Number.isInteger(memory) ||
        memory < ARGON2_MIN_MEMORY ||
        memory > ARGON2_MAX_MEMORY ||
        !Number.isInteger(passes) ||
        passes < ARGON2_MIN_PASSES ||
        passes > ARGON2_MAX_PASSES ||
        !Number.isInteger(parallelism) ||
        parallelism < ARGON2_MIN_PARALLELISM ||
        parallelism > ARGON2_MAX_PARALLELISM ||
        expectedHex.length !== ARGON2_PARAMS.tagLength * 2
      ) {
        return false;
      }
      const derived = await argon2Async(password, salt, {
        memory,
        passes,
        parallelism,
        tagLength: ARGON2_PARAMS.tagLength,
      });
      const expected = Buffer.from(expectedHex, "hex");
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    }

    // Legacy unprefixed scrypt(N=16384, r=8, p=1) hash
    const derived = await legacyScryptAsync(password, salt);
    const expected = Buffer.from(storedHash, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } finally {
    releaseScryptSlot();
  }
}

export const AUTH_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_MAX_IP_FAILURES = 10;
export const ACCOUNT_IDLE_DECAY_MS = 24 * 60 * 60 * 1000;
export const ACCOUNT_MAX_BACKOFF_SECONDS = 300;
export const MAX_AUTH_RATE_LIMIT_ROWS = 5000;
export const MAX_IN_FLIGHT_LOGINS_PER_IP = 2;

const ACCOUNT_BUCKET_KEY = "acct:owner";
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

    db.prepare(
      `INSERT INTO auth_rate_limits (bucket_key, fail_count, window_start, locked_until, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         fail_count = excluded.fail_count,
         window_start = excluded.window_start,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
    ).run(ipKey, nextIpCount, nextIpWindowStart, nextIpLockedUntil, now);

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

      db.prepare(
        `INSERT INTO auth_rate_limits (bucket_key, fail_count, window_start, locked_until, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET
           fail_count = excluded.fail_count,
           window_start = excluded.window_start,
           locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`,
      ).run(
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

export const MIN_SELFHOSTED_PASSWORD_LENGTH = 10;

export async function applyEnvPasswordResetIfNeeded(
  db: DatabaseSync,
  resetPasswordValue: string | undefined,
  sentinelKey?: string,
): Promise<{ resetPasswordEnvActive: boolean; didReset: boolean }> {
  const trimmed = resetPasswordValue?.trim() ?? "";
  if (!trimmed) {
    db.prepare(
      "DELETE FROM system_meta WHERE key = 'reset_owner_password_sentinel'",
    ).run();
    return { resetPasswordEnvActive: false, didReset: false };
  }

  if (trimmed.length < MIN_SELFHOSTED_PASSWORD_LENGTH) {
    console.error(
      `[selfhosted] Ignoring KAGELIN_RESET_OWNER_PASSWORD: must be at least ${MIN_SELFHOSTED_PASSWORD_LENGTH} characters.`,
    );
    return { resetPasswordEnvActive: true, didReset: false };
  }

  const owner = db
    .prepare("SELECT id FROM users ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string } | undefined;

  if (!owner) {
    return { resetPasswordEnvActive: true, didReset: false };
  }

  const legacySentinel = crypto
    .createHash("sha256")
    .update(trimmed)
    .digest("hex");
  const sentinel = sentinelKey
    ? `hmac:${crypto.createHmac("sha256", Buffer.from(sentinelKey, "hex")).update(trimmed).digest("hex")}`
    : legacySentinel;
  const existing = db
    .prepare(
      "SELECT value FROM system_meta WHERE key = 'reset_owner_password_sentinel'",
    )
    .get() as { value: string } | undefined;

  if (existing?.value === sentinel || existing?.value === legacySentinel) {
    return { resetPasswordEnvActive: true, didReset: false };
  }

  const { hash, salt } = await hashPassword(trimmed);
  const now = new Date().toISOString();

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?",
    ).run(hash, salt, now, owner.id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(owner.id);
    db.prepare("DELETE FROM auth_rate_limits WHERE bucket_key = ?").run(
      ACCOUNT_BUCKET_KEY,
    );
    db.prepare(
      `INSERT INTO system_meta (key, value, updated_at)
       VALUES ('reset_owner_password_sentinel', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(sentinel, now);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return { resetPasswordEnvActive: true, didReset: true };
}
