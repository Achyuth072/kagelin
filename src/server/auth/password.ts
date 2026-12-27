import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 32 * 1024 * 1024,
};
const SCRYPT_KEYLEN = 64;
const MAX_CONCURRENT_SCRYPT = 2;

let activeScrypt = 0;
let peakScrypt = 0;
const waitQueue: Array<() => void> = [];

async function acquireScryptSlot(): Promise<void> {
  if (activeScrypt < MAX_CONCURRENT_SCRYPT) {
    activeScrypt++;
    if (activeScrypt > peakScrypt) peakScrypt = activeScrypt;
    return;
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

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      SCRYPT_PARAMS,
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
    const derived = await scryptAsync(password, salt);
    return { hash: derived.toString("hex"), salt };
  } finally {
    releaseScryptSlot();
  }
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHashHex: string,
): Promise<boolean> {
  await acquireScryptSlot();
  try {
    const derived = await scryptAsync(password, salt);
    const expected = Buffer.from(expectedHashHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } finally {
    releaseScryptSlot();
  }
}

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 10;
const MAX_AUTH_ATTEMPT_KEYS = 2000;
const authAttempts = new Map<string, number[]>();

export function checkAuthRateLimit(ip: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const windowStart = now - AUTH_WINDOW_MS;
  if (authAttempts.size >= MAX_AUTH_ATTEMPT_KEYS && !authAttempts.has(ip)) {
    for (const [key, times] of authAttempts) {
      if (times.every((t) => t <= windowStart)) authAttempts.delete(key);
    }
    while (authAttempts.size >= MAX_AUTH_ATTEMPT_KEYS) {
      const oldestKey = authAttempts.keys().next().value;
      if (oldestKey === undefined) break;
      authAttempts.delete(oldestKey);
    }
  }
  const timestamps = (authAttempts.get(ip) ?? []).filter(
    (t) => t > windowStart,
  );

  if (timestamps.length >= AUTH_MAX_ATTEMPTS) {
    authAttempts.set(ip, timestamps);
    const earliest = timestamps[0] ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((earliest + AUTH_WINDOW_MS - now) / 1000),
      ),
    };
  }

  timestamps.push(now);
  authAttempts.set(ip, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetAuthRateLimitForTesting(): void {
  authAttempts.clear();
}

export const MIN_SELFHOSTED_PASSWORD_LENGTH = 10;

export async function applyEnvPasswordResetIfNeeded(
  db: DatabaseSync,
  resetPasswordValue: string | undefined,
  sentinelKey?: string,
): Promise<{ resetPasswordEnvActive: boolean; didReset: boolean }> {
  const trimmed = resetPasswordValue?.trim() ?? "";
  if (!trimmed) {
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
