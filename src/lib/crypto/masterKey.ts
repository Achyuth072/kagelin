import { getSodium } from "@/lib/crypto/sodium";
import {
  sealEnvelope,
  openEnvelope,
  toUint8Array,
  bytesToBase64,
} from "@/lib/crypto/envelope";

export { bytesToBase64, base64ToBytes } from "@/lib/crypto/envelope";

// Argon2id parameters stored alongside the salt to allow future upgrades.
export interface Argon2Params {
  m: number;
  t: number;
  p: number;
}

export const DEFAULT_ARGON2_PARAMS: Argon2Params = {
  m: 64 * 1024 * 1024,
  t: 3,
  p: 1,
};

export const ARGON2_BOUNDS = {
  minMemory: 16 * 1024 * 1024,
  maxMemory: 256 * 1024 * 1024,
  minIterations: 1,
  maxIterations: 20,
  parallelism: 1,
} as const;

export class InvalidKdfParamsError extends Error {
  constructor(message = "Invalid key derivation parameters.") {
    super(message);
    this.name = "InvalidKdfParamsError";
  }
}

export function validateArgon2Params(params: Argon2Params): void {
  if (
    !params ||
    typeof params !== "object" ||
    !Number.isInteger(params.m) ||
    params.m < ARGON2_BOUNDS.minMemory ||
    params.m > ARGON2_BOUNDS.maxMemory ||
    !Number.isInteger(params.t) ||
    params.t < ARGON2_BOUNDS.minIterations ||
    params.t > ARGON2_BOUNDS.maxIterations ||
    !Number.isInteger(params.p) ||
    params.p !== ARGON2_BOUNDS.parallelism
  ) {
    throw new InvalidKdfParamsError(
      "Stored encryption parameters are out of safe bounds.",
    );
  }
}

export const MASTER_KEY_BYTES = 32;

export async function generateMasterKey(): Promise<Uint8Array> {
  const sodium = await getSodium();
  return sodium.randombytes_buf(MASTER_KEY_BYTES);
}

// Derive a rotation token so the server can verify key possession without learning the master key.
async function rotationTokenBytes(masterKey: Uint8Array): Promise<Uint8Array> {
  const sodium = await getSodium();
  return sodium.crypto_kdf_derive_from_key(32, 1, "rotation", masterKey);
}

export async function rotationToken(masterKey: Uint8Array): Promise<string> {
  return bytesToBase64(await rotationTokenBytes(masterKey));
}

export async function rotationVerifier(masterKey: Uint8Array): Promise<string> {
  const sodium = await getSodium();
  return bytesToBase64(
    sodium.crypto_hash_sha256(await rotationTokenBytes(masterKey)),
  );
}

export async function generateSalt(): Promise<Uint8Array> {
  const sodium = await getSodium();
  return sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
}

// NFKC normalization ensures identical passphrases from different keyboards/OSes derive the same key.
export async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  params: Argon2Params = DEFAULT_ARGON2_PARAMS,
): Promise<Uint8Array> {
  validateArgon2Params(params);
  const sodium = await getSodium();
  return sodium.crypto_pwhash(
    MASTER_KEY_BYTES,
    passphrase.normalize("NFKC"),
    toUint8Array(salt),
    params.t,
    params.m,
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
}

export async function encrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
): Promise<string> {
  return sealEnvelope(key, plaintext);
}

export async function decrypt(
  key: Uint8Array,
  envelope: string,
): Promise<Uint8Array> {
  return openEnvelope(key, envelope);
}

export async function wrapMasterKey(
  masterKey: Uint8Array,
  derivedKey: Uint8Array,
): Promise<string> {
  return encrypt(derivedKey, masterKey);
}

export async function unwrapMasterKey(
  wrapped: string,
  derivedKey: Uint8Array,
): Promise<Uint8Array> {
  return decrypt(derivedKey, wrapped);
}

// Crockford base32 excludes 0/O/1/I/L to avoid visual ambiguity.
const RECOVERY_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RECOVERY_CODE_BYTES = 20;
const RECOVERY_CODE_GROUP_SIZE = 4;

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += RECOVERY_CODE_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += RECOVERY_CODE_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function formatRecoveryCode(raw: string): string {
  const groups: string[] = [];
  for (let i = 0; i < raw.length; i += RECOVERY_CODE_GROUP_SIZE) {
    groups.push(raw.slice(i, i + RECOVERY_CODE_GROUP_SIZE));
  }
  return groups.join("-");
}

export interface RecoveryCode {
  raw: string;
  formatted: string;
}

export async function generateRecoveryCode(): Promise<RecoveryCode> {
  const sodium = await getSodium();
  const bytes = sodium.randombytes_buf(RECOVERY_CODE_BYTES);
  const raw = base32Encode(bytes);
  return { raw, formatted: formatRecoveryCode(raw) };
}

export function normalizeRecoveryCode(code: string): string {
  return (
    code
      .trim()
      .toUpperCase()
      // Map ambiguous excluded characters (O/I/L) to their intended digits (0/1).
      .replace(/O/g, "0")
      .replace(/[IL]/g, "1")
      .replace(/[^0-9A-Z]/g, "")
  );
}
