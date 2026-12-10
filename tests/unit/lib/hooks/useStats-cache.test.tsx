/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { subDays } from "date-fns";

vi.mock("@/lib/data", () => ({ getDataAdapter: vi.fn() }));
vi.mock("@/components/AuthProvider", () => ({ useAuth: vi.fn() }));

import { useStats } from "@/lib/hooks/useStats";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";

const mockGetDataAdapter = vi.mocked(getDataAdapter);
const mockUseAuth = vi.mocked(useAuth);

describe("useStats cloud cache reuse across periods", () => {
  let queryClient: QueryClient;
  let listFocusLogs: ReturnType<typeof vi.fn>;
  let listStatsTasks: ReturnType<typeof vi.fn>;
  let listStatsHabitEntries: ReturnType<typeof vi.fn>;
  let listStatsHabits: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockUseAuth.mockReturnValue({ isGuestMode: false } as any);

    const now = new Date();
    const recentIso = subDays(now, 2).toISOString();
    const olderIso = subDays(now, 20).toISOString();

    listFocusLogs = vi.fn().mockResolvedValue([
      { start_time: recentIso, duration_seconds: 3600 },
      { start_time: olderIso, duration_seconds: 7200 },
    ]);
    listStatsTasks = vi.fn().mockResolvedValue([
      {
        is_completed: true,
        completed_at: recentIso,
        project_id: null,
        priority: 1,
      },
      {
        is_completed: true,
        completed_at: olderIso,
        project_id: null,
        priority: 2,
      },
    ]);
    listStatsHabitEntries = vi.fn().mockResolvedValue([]);
    listStatsHabits = vi.fn().mockResolvedValue([]);

    mockGetDataAdapter.mockReturnValue({
      auth: { getUserId: vi.fn().mockResolvedValue("user-1") },
      focus: {
        listFocusLogs,
        listStatsTasks,
        listStatsHabitEntries,
        listStatsHabits,
      },
    } as any);
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("reuses cached wider period data when switching to a narrower period without refetching cloud", async () => {
    const first = renderHook(() => useStats("30d"), { wrapper });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    expect(first.result.current.data?.totalFocusHours).toBe(3);
    expect(listFocusLogs).toHaveBeenCalledTimes(1);

    const second = renderHook(() => useStats("7d"), { wrapper });
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
    expect(second.result.current.data?.totalFocusHours).toBe(1);
    expect(listFocusLogs).toHaveBeenCalledTimes(1);
    expect(listStatsTasks).toHaveBeenCalledTimes(1);
  });
});
