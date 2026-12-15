import crypto from "node:crypto";
import { describe, it, expect } from "vitest";
import { encryptSecret, decryptSecret } from "@/lib/crypto/server-secret";
import {
  encryptRefreshToken,
  decryptRefreshToken,
} from "@/lib/calendar-oauth/token-crypto";

const TEST_KEY_HEX = crypto.randomBytes(32).toString("hex");
const OTHER_KEY_HEX = crypto.randomBytes(32).toString("hex");

describe("server-secret AES-256-GCM helper", () => {
  it("round-trips arbitrary UTF-8 secrets with unique IVs", async () => {
    const plaintext = "app-spec-pw:p@ssw0rd!🔐";
    const first = await encryptSecret(plaintext, TEST_KEY_HEX);
    const second = await encryptSecret(plaintext, TEST_KEY_HEX);

    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect(await decryptSecret(first.ciphertext, first.iv, TEST_KEY_HEX)).toBe(
      plaintext,
    );
    expect(
      await decryptSecret(second.ciphertext, second.iv, TEST_KEY_HEX),
    ).toBe(plaintext);
  });

  it("rejects decryption with the wrong key or tampered ciphertext", async () => {
    const sealed = await encryptSecret("secret-value", TEST_KEY_HEX);

    await expect(
      decryptSecret(sealed.ciphertext, sealed.iv, OTHER_KEY_HEX),
    ).rejects.toThrow();

    const tamperedBytes = Buffer.from(sealed.ciphertext, "base64");
    tamperedBytes[0] ^= 0xff;
    await expect(
      decryptSecret(tamperedBytes.toString("base64"), sealed.iv, TEST_KEY_HEX),
    ).rejects.toThrow();
  });

  it("keeps token-crypto compatible with server-secret", async () => {
    const token = "1//0refresh-token-value";
    const sealed = await encryptRefreshToken(token, TEST_KEY_HEX);
    expect(
      await decryptSecret(sealed.ciphertext, sealed.iv, TEST_KEY_HEX),
    ).toBe(token);
    expect(
      await decryptRefreshToken(sealed.ciphertext, sealed.iv, TEST_KEY_HEX),
    ).toBe(token);
  });
});
