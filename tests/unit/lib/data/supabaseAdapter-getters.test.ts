import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockMaybeSingle, mockFrom, mockGetSession } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn();
  const mockEq = vi.fn(() => ({ maybeSingle: mockMaybeSingle }));
  const mockSelect = vi.fn(() => ({ eq: mockEq }));
  const mockFrom = vi.fn((): Record<string, unknown> => ({
    select: mockSelect,
  }));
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

  it("listProjects orders by created_at and id (not nonexistent sort_order)", async () => {
    const mockOrderId = vi.fn().mockResolvedValue({
      data: [{ id: "p1", name: "Inbox" }],
      error: null,
    });
    const mockOrderCreated = vi.fn(() => ({ order: mockOrderId }));
    mockFrom.mockReturnValueOnce({
      select: vi.fn(() => ({ order: mockOrderCreated })),
    });

    const projects = await supabaseAdapter.tasks.listProjects();
    expect(projects).toEqual([{ id: "p1", name: "Inbox" }]);
    expect(mockOrderCreated).toHaveBeenCalledWith("created_at", {
      ascending: true,
    });
    expect(mockOrderId).toHaveBeenCalledWith("id", { ascending: true });
  });

  it("getFocusTotalSecondsSince pages through all focus_logs beyond 500 rows", async () => {
    const page1 = Array.from({ length: 1000 }, () => ({
      duration_seconds: 60,
    }));
    const page2 = [{ duration_seconds: 30 }, { duration_seconds: null }];
    const mockRange = vi.fn((from: number) =>
      Promise.resolve({
        data: from === 0 ? page1 : page2,
        error: null,
      }),
    );
    mockFrom.mockImplementation(() => ({
      select: vi.fn(() => ({
        gte: vi.fn(() => ({
          order: vi.fn(() => ({
            range: mockRange,
          })),
        })),
      })),
    }));

    const total = await supabaseAdapter.focus.getFocusTotalSecondsSince(
      "2026-01-01T00:00:00Z",
    );
    expect(mockRange).toHaveBeenCalledTimes(2);
    expect(total).toBe(60030);
  });
});
