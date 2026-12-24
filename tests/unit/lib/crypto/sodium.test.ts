import { describe, it, expect, vi, beforeEach } from "vitest";

describe("sodium loader", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("returns the primed libsodium instance from getSodium without dynamic import", async () => {
    const { primeSodium, getSodium } = await import("@/lib/crypto/sodium");
    const fakeSodium = {
      ready: Promise.resolve(),
      crypto_aead_xchacha20poly1305_ietf_decrypt: vi.fn(),
    } as unknown as Parameters<typeof primeSodium>[0];

    primeSodium(fakeSodium);

    await expect(getSodium()).resolves.toBe(fakeSodium);
  });

  it("resets cached readiness if a primed sodium.ready rejects", async () => {
    const { primeSodium, getSodium } = await import("@/lib/crypto/sodium");
    const failingSodium = {
      ready: Promise.reject(new Error("wasm init failed")),
    } as unknown as Parameters<typeof primeSodium>[0];

    primeSodium(failingSodium);
    await expect(getSodium()).rejects.toThrow("wasm init failed");

    const healthySodium = {
      ready: Promise.resolve(),
    } as unknown as Parameters<typeof primeSodium>[0];

    primeSodium(healthySodium);
    await expect(getSodium()).resolves.toBe(healthySodium);
  });
});
