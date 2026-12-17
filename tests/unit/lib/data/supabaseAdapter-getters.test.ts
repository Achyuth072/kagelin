import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockMaybeSingle, mockFrom, mockGetSession } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn();
  const mockEq = vi.fn(() => ({ maybeSingle: mockMaybeSingle }));
  const mockSelect = vi.fn(() => ({ eq: mockEq }));
  const mockFrom = vi.fn(() => ({ select: mockSelect }));
  const mockGetSession = vi.fn();
  return { mockMaybeSingle, mockFrom, mockGetSession };
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: mockFrom,
    auth: {
      getSession: mockGetSession,
    },
  }),
}));

import { supabaseAdapter } from "@/lib/data/supabaseAdapter";

describe("supabaseAdapter single-record getters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getTask returns null on missing row and throws on real error", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      supabaseAdapter.tasks.getTask("missing-1"),
    ).resolves.toBeNull();

    mockMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "network timeout", code: "500" },
    });
    await expect(supabaseAdapter.tasks.getTask("err-1")).rejects.toThrow(
      "network timeout",
    );
  });

  it("getProject returns null on missing row and throws on real error", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      supabaseAdapter.tasks.getProject("missing-1"),
    ).resolves.toBeNull();

    mockMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "permission denied", code: "42501" },
    });
    await expect(supabaseAdapter.tasks.getProject("err-1")).rejects.toThrow(
      "permission denied",
    );
  });

  it("getEvent returns null on missing row and throws on real error", async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      supabaseAdapter.calendar.getEvent("missing-1"),
    ).resolves.toBeNull();

    mockMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "decryption failure", code: "E2EE" },
    });
    await expect(supabaseAdapter.calendar.getEvent("err-1")).rejects.toThrow(
      "decryption failure",
    );
  });

  it("auth.getSession throws offline network errors when !navigator.onLine and returns null when online", async () => {
    const originalOnLine = navigator.onLine;
    const netErr = new Error("Failed to fetch");

    Object.defineProperty(navigator, "onLine", {
      value: false,
      configurable: true,
    });
    mockGetSession.mockResolvedValueOnce({
      data: { session: null },
      error: netErr,
    });
    await expect(supabaseAdapter.auth.getSession()).rejects.toThrow(
      "Failed to fetch",
    );

    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
    });
    mockGetSession.mockResolvedValueOnce({
      data: { session: null },
      error: netErr,
    });
    await expect(supabaseAdapter.auth.getSession()).resolves.toBeNull();

    Object.defineProperty(navigator, "onLine", {
      value: originalOnLine,
      configurable: true,
    });
  });
});
