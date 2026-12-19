import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const mockSingle = vi.fn();
const mockEq = vi.fn();
const mockSelect = vi.fn();
const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockUpsert = vi.fn();
const mockDelete = vi.fn();
const mockRpc = vi.fn();
const mockGetSession = vi.fn();
const mockSignOut = vi.fn();
const mockOnAuthStateChange = vi.fn();
const mockChannel = vi.fn();
const mockRemoveChannel = vi.fn();

const mockSupabaseClient = {
  from: vi.fn(() => ({
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    upsert: mockUpsert,
    delete: mockDelete,
  })),
  rpc: mockRpc,
  auth: {
    getSession: mockGetSession,
    signOut: mockSignOut,
    onAuthStateChange: mockOnAuthStateChange,
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    updateUser: vi.fn(),
    signInWithOAuth: vi.fn(),
    signInWithOtp: vi.fn(),
    resend: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    reauthenticate: vi.fn(),
    linkIdentity: vi.fn(),
    unlinkIdentity: vi.fn(),
    refreshSession: vi.fn(),
  },
  channel: mockChannel,
  removeChannel: mockRemoveChannel,
};

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => mockSupabaseClient,
}));

const authState = {
  user: { id: "user-1" } as { id: string } | null,
  loading: false,
  isGuestMode: false,
};

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => authState,
}));

const getEncryptionKeyRowMock = vi.fn();
vi.mock("@/lib/crypto/keyManager", () => ({
  getEncryptionKeyRow: (...args: unknown[]) => getEncryptionKeyRowMock(...args),
}));

import { getDataAdapter, isSelfHostedMode } from "@/lib/data";
import { useEncryptionGate } from "@/lib/hooks/useEncryptionGate";
import { useMigrationStrategy } from "@/lib/hooks/useMigrationStrategy";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    );
  };
}

describe("DataAdapter seam & mode routing", () => {
  const originalMode = process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
  });

  afterEach(() => {
    if (originalMode === undefined) {
      delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = originalMode;
    }
  });

  it("returns Cloud static capabilities without fetching /api/v1/capabilities", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(isSelfHostedMode()).toBe(false);

    const adapter = getDataAdapter();
    const caps = await adapter.getCapabilities();

    expect(caps).toMatchObject({
      mode: "cloud",
      setupComplete: true,
      registrationOpen: true,
      e2eeEnabled: true,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("routes to restApiAdapter in self-hosted mode", async () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    expect(isSelfHostedMode()).toBe(true);
    const { restApiAdapter } = await import("@/lib/data/restApiAdapter");
    expect(getDataAdapter()).toBe(restApiAdapter);
  });

  it("short-circuits useEncryptionGate to not-applicable in self-hosted mode", () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    const { result } = renderHook(() => useEncryptionGate(), {
      wrapper: createWrapper(),
    });

    expect(result.current.status).toBe("not-applicable");
    expect(getEncryptionKeyRowMock).not.toHaveBeenCalled();
  });

  it("short-circuits useMigrationStrategy in self-hosted mode", () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    localStorage.setItem(
      "kanso_guest_data",
      JSON.stringify({ tasks: [{ id: "t1" }] }),
    );

    const { result } = renderHook(() => useMigrationStrategy(), {
      wrapper: createWrapper(),
    });

    expect(result.current.isMigrating).toBe(false);
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
    localStorage.removeItem("kanso_guest_data");
  });

  it("delegates SupabaseAdapter auth.hasPassword and focus.getServerNowMs to supabase.rpc", async () => {
    mockRpc.mockResolvedValueOnce({ data: true, error: null });
    mockRpc.mockResolvedValueOnce({ data: "1733673600000", error: null });

    const adapter = getDataAdapter();
    await expect(adapter.auth.hasPassword()).resolves.toBe(true);
    await expect(adapter.focus.getServerNowMs()).resolves.toBe(1733673600000);

    expect(mockRpc).toHaveBeenNthCalledWith(1, "has_password");
    expect(mockRpc).toHaveBeenNthCalledWith(2, "server_now_ms");
  });

  it("delegates SupabaseAdapter profile.getProfile and tasks.deleteProject to supabase.from", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { id: "user-1", settings: {} },
      error: null,
    });
    mockEq.mockReturnValue({ single: mockSingle });
    mockSelect.mockReturnValue({ eq: mockEq });

    const adapter = getDataAdapter();
    const profile = await adapter.profile.getProfile("user-1");
    expect(profile).toEqual({ id: "user-1", settings: {} });
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("profiles");

    mockEq.mockResolvedValueOnce({ error: null });
    mockDelete.mockReturnValue({ eq: mockEq });
    await adapter.tasks.deleteProject("proj-1");
    expect(mockSupabaseClient.from).toHaveBeenCalledWith("projects");
    expect(mockEq).toHaveBeenCalledWith("id", "proj-1");
  });

  it("deduplicates concurrent restApiAdapter listSubtaskSummaries and getTimerState calls", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/tasks/subtask-summaries")) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      if (url.includes("/api/v1/timer")) {
        return new Response(JSON.stringify({ data: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: null }), { status: 200 });
    });
    const { createRestApiAdapter } = await import("@/lib/data/restApiAdapter");
    const adapter = createRestApiAdapter({
      fetchImpl: fetchMock as typeof fetch,
    });

    await Promise.all([
      adapter.tasks.listSubtaskSummaries(),
      adapter.tasks.listSubtaskSummaries(),
      adapter.tasks.listSubtaskSummaries(),
    ]);
    await Promise.all([
      adapter.focus.getTimerState("user-1"),
      adapter.focus.getTimerState("user-1"),
    ]);

    const summaryCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("/api/v1/tasks/subtask-summaries"),
    );
    const timerCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("/api/v1/timer"),
    );
    expect(summaryCalls).toHaveLength(1);
    expect(timerCalls).toHaveLength(1);
  });
});
