import { getSodium } from "@/lib/crypto/sodium";

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Copy into the current realm so WebCrypto and libsodium both accept cross-realm views (e.g. jsdom).
  const input = new Uint8Array(bytes);
  if (globalThis.isSecureContext && globalThis.crypto?.subtle?.digest) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", input);
    return toHex(new Uint8Array(digest));
  }
  const sodium = await getSodium();
  return toHex(sodium.crypto_hash_sha256(input));
}
