import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockMaybeSingle, mockFrom } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn();
  const mockEq = vi.fn(() => ({ maybeSingle: mockMaybeSingle }));
  const mockSelect = vi.fn(() => ({ eq: mockEq }));
  const mockFrom = vi.fn(() => ({ select: mockSelect }));
  return { mockMaybeSingle, mockFrom };
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: mockFrom,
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
});
