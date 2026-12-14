// Framework-agnostic AES-256-GCM helper for server-side secrets (no "server-only"
// import so Next.js, Hono/Node, and Vitest all execute it identically).

const ALGORITHM = "AES-GCM";
const IV_BYTES = 12;

async function importAesKey(keyHex: string): Promise<CryptoKey> {
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error("Expected a 32-byte hex encryption key");
  }
  return crypto.subtle.importKey(
    "raw",
    Buffer.from(keyHex, "hex"),
    { name: ALGORITHM },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts a UTF-8 secret with AES-256-GCM using a 32-byte hex key.
 */
export async function encryptSecret(
  plaintext: string,
  keyHex: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await importAesKey(keyHex);
  const ivBytes = Buffer.allocUnsafe(IV_BYTES);
  crypto.getRandomValues(ivBytes);
  const encoded = Buffer.from(plaintext, "utf-8");
  const encrypted = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv: ivBytes },
    key,
    encoded,
  );
  return {
    ciphertext: Buffer.from(encrypted).toString("base64"),
    iv: ivBytes.toString("base64"),
  };
}

/**
 * Decrypts a base64 AES-256-GCM ciphertext/IV pair with a 32-byte hex key.
 */
export async function decryptSecret(
  ciphertext: string,
  iv: string,
  keyHex: string,
): Promise<string> {
  const key = await importAesKey(keyHex);
  const decrypted = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: Buffer.from(iv, "base64") },
    key,
    Buffer.from(ciphertext, "base64"),
  );
  return Buffer.from(decrypted).toString("utf-8");
}
