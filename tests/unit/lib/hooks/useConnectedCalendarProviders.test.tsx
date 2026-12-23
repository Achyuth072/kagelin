import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useConnectedCalendarProviders } from "@/lib/hooks/useConnectedCalendarProviders";

const mockAuthState: { isGuestMode: boolean } = { isGuestMode: false };

vi.mock("@/components/AuthProvider", () => ({
  useOptionalAuth: () => mockAuthState,
}));

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
};

describe("useConnectedCalendarProviders", () => {
  const origMode = process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.isGuestMode = false;
    delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (origMode === undefined) {
      delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = origMode;
    }
  });

  it("fetches /api/calendar/connected for cloud registered users", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ providers: ["google"], needsReconnect: [] }),
    });

    const { result } = renderHook(() => useConnectedCalendarProviders(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockFetch).toHaveBeenCalledWith("/api/calendar/connected");
    expect(result.current.data).toEqual({
      providers: ["google"],
      needsReconnect: [],
    });
  });

  it("does not fetch in self-hosted mode", () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";

    const { result } = renderHook(() => useConnectedCalendarProviders(), {
      wrapper: createWrapper(),
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("does not fetch in guest mode", () => {
    mockAuthState.isGuestMode = true;

    const { result } = renderHook(() => useConnectedCalendarProviders(), {
      wrapper: createWrapper(),
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe("idle");
  });
});
