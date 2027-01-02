import { describe, expect, it, vi, afterEach } from "vitest";
import { randomUuid } from "@/lib/utils/uuid";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("randomUuid", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses crypto.randomUUID when available in a secure context", () => {
    const nativeUuid = "11111111-2222-4333-8444-555555555555";
    const randomUUID = vi.fn(() => nativeUuid);
    vi.stubGlobal("crypto", {
      randomUUID,
      getRandomValues: globalThis.crypto.getRandomValues.bind(
        globalThis.crypto,
      ),
    });

    expect(randomUuid()).toBe(nativeUuid);
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("falls back to RFC 4122 v4 via crypto.getRandomValues when crypto.randomUUID is unavailable", () => {
    vi.stubGlobal("crypto", {
      randomUUID: undefined,
      getRandomValues: globalThis.crypto.getRandomValues.bind(
        globalThis.crypto,
      ),
    });

    const first = randomUuid();
    const second = randomUuid();

    expect(first).toMatch(UUID_V4_REGEX);
    expect(second).toMatch(UUID_V4_REGEX);
    expect(first).not.toBe(second);
  });

  it("sets RFC 4122 version 4 and variant 10xx bits correctly from fixed bytes", () => {
    // All 0xff bytes: version nibble (byte 6 high nibble) becomes 4 (0x4f),
    // variant bits (byte 8 top 2 bits) become 10 (0xbf).
    vi.stubGlobal("crypto", {
      randomUUID: undefined,
      getRandomValues: (arr: Uint8Array) => {
        arr.fill(0xff);
        return arr;
      },
    });

    expect(randomUuid()).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });

  it("formats zero bytes with RFC 4122 version 4 and variant 10xx bits", () => {
    // All 0x00 bytes: byte 6 becomes 0x40, byte 8 becomes 0x80.
    vi.stubGlobal("crypto", {
      randomUUID: undefined,
      getRandomValues: (arr: Uint8Array) => {
        arr.fill(0x00);
        return arr;
      },
    });

    expect(randomUuid()).toBe("00000000-0000-4000-8000-000000000000");
  });
});
