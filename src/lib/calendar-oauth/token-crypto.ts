import { encryptSecret, decryptSecret } from "@/lib/crypto/server-secret";

export async function encryptRefreshToken(
  token: string,
  keyHex: string,
): Promise<{ ciphertext: string; iv: string }> {
  return encryptSecret(token, keyHex);
}

export async function decryptRefreshToken(
  ciphertext: string,
  iv: string,
  keyHex: string,
): Promise<string> {
  return decryptSecret(ciphertext, iv, keyHex);
}
