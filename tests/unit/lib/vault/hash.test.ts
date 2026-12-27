import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256Hex } from "@/lib/vault/hash";

// Known SHA-256 vector for UTF-8 "abc" (FIPS 180-4)
const ABC_SHA256 =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("sha256Hex", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("computes SHA-256 hex digest via crypto.subtle in a secure context", async () => {
    vi.stubGlobal("isSecureContext", true);
    const bytes = new TextEncoder().encode("abc");

    await expect(sha256Hex(bytes)).resolves.toBe(ABC_SHA256);
  });

  it("falls back to libsodium-wrappers-sumo when !isSecureContext and produces identical digest", async () => {
    vi.stubGlobal("isSecureContext", false);
    const bytes = new TextEncoder().encode("abc");

    await expect(sha256Hex(bytes)).resolves.toBe(ABC_SHA256);
  });

  it("falls back to libsodium-wrappers-sumo when crypto.subtle is missing", async () => {
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("crypto", {});
    const bytes = new TextEncoder().encode("abc");

    await expect(sha256Hex(bytes)).resolves.toBe(ABC_SHA256);
  });

  it("hashes empty input identically across both paths", async () => {
    const emptySha256 =
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

    vi.stubGlobal("isSecureContext", true);
    const secure = await sha256Hex(new Uint8Array(0));

    vi.stubGlobal("isSecureContext", false);
    const fallback = await sha256Hex(new Uint8Array(0));

    expect(secure).toBe(emptySha256);
    expect(fallback).toBe(emptySha256);
  });
});
