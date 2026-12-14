import { describe, it, expect, vi, beforeEach } from "vitest";

const queryCollection = vi.fn();
const fetchCollectionMeta = vi.fn();

vi.mock("@/lib/caldav/client", () => ({
  createCalDavTransport: () => ({
    queryCollection: (...args: unknown[]) => queryCollection(...args),
    fetchCollectionMeta: (...args: unknown[]) => fetchCollectionMeta(...args),
  }),
}));

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => ({
    profile: {
      getCalDavProxyBasePath: () => "/api/caldav",
    },
  }),
}));

async function makeAdapter() {
  const { getAdapter } = await import("@/lib/sync/adapter-interface");
  await import("@/lib/sync/caldav-adapter");
  const adapter = getAdapter("caldav");
  await adapter.initialize({
    externalCalendar: {
      id: "cal-1",
      user_id: "user-1",
      provider: "caldav",
      name: "Cal",
      color: "#3b82f6",
      server_url: "https://caldav.example",
      calendar_url: "https://caldav.example/cal",
      principal_url: null,
      username: null,
      oauth_provider_token_id: null,
      remote_calendar_id: null,
      connection_id: "conn-1",
      sync_token: null,
      last_sync_at: null,
      sync_status: "pending",
      sync_error: null,
      sync_enabled: true,
      sync_direction: "bidirectional",
      is_premium_provider: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  });
  return adapter;
}

describe("CalDAVAdapter.fullSync — time range", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchCollectionMeta.mockResolvedValue({ ctag: "c1" });
    queryCollection.mockResolvedValue({ items: [] });
  });

  it("bounds the fetch to pastDays/futureDays instead of pulling the whole calendar", async () => {
    const adapter = await makeAdapter();
    const before = Date.now();

    await adapter.fullSync(10, 20);

    const [, , timeRange] = queryCollection.mock.calls[0];
    const start = new Date(timeRange.start).getTime();
    const end = new Date(timeRange.end).getTime();

    expect(before - start).toBeCloseTo(10 * 24 * 60 * 60 * 1000, -3);
    expect(end - before).toBeCloseTo(20 * 24 * 60 * 60 * 1000, -3);
  });

  it("defaults to 90 days back / 365 forward", async () => {
    const adapter = await makeAdapter();

    await adapter.fullSync();

    const [, , timeRange] = queryCollection.mock.calls[0];
    const spanDays =
      (new Date(timeRange.end).getTime() -
        new Date(timeRange.start).getTime()) /
      (24 * 60 * 60 * 1000);

    expect(spanDays).toBeCloseTo(455, 0);
  });
});
