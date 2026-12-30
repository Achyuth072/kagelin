import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ACCOUNT_BUCKET_KEY } from "./rate-limit";

const LEGACY_SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 32 * 1024 * 1024,
};
const LEGACY_SCRYPT_KEYLEN = 64;

// OWASP primary Argon2id profile: 19 MiB RAM, 3 passes, parallelism 1.
// Peak off-heap KDF memory at MAX_CONCURRENT_KDF = 2 is ~38 MiB,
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

const MAX_CONCURRENT_KDF = 2;
export const MAX_KDF_QUEUE = 8;

export class KdfBusyError extends Error {
  constructor() {
    super("Authentication service is temporarily busy");
    this.name = "KdfBusyError";
  }
}

let activeKdf = 0;
let peakKdf = 0;
const waitQueue: Array<() => void> = [];

async function acquireKdfSlot(): Promise<void> {
  if (activeKdf < MAX_CONCURRENT_KDF) {
    activeKdf++;
    if (activeKdf > peakKdf) peakKdf = activeKdf;
    return;
  }
  if (waitQueue.length >= MAX_KDF_QUEUE) {
    throw new KdfBusyError();
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeKdf++;
      if (activeKdf > peakKdf) peakKdf = activeKdf;
      resolve();
    });
  });
}

function releaseKdfSlot(): void {
  activeKdf = Math.max(0, activeKdf - 1);
  const next = waitQueue.shift();
  if (next) next();
}

export function getKdfStatsForTesting(): {
  active: number;
  peak: number;
} {
  return { active: activeKdf, peak: peakKdf };
}

export function resetKdfPeakForTesting(): void {
  peakKdf = activeKdf;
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
  await acquireKdfSlot();
  try {
    const derived = await argon2Async(password, salt, ARGON2_PARAMS);
    return { hash: `${ARGON2_PREFIX}${derived.toString("hex")}`, salt };
  } finally {
    releaseKdfSlot();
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
  await acquireKdfSlot();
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
    releaseKdfSlot();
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
    const hasRateLimitTable = db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auth_rate_limits'",
      )
      .get();
    if (hasRateLimitTable) {
      db.prepare("DELETE FROM auth_rate_limits WHERE bucket_key = ?").run(
        ACCOUNT_BUCKET_KEY,
      );
    }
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
