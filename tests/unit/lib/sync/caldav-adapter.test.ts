import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalDAVAdapter } from "@/lib/sync/caldav-adapter";
import { CalDavSyncError } from "@/lib/caldav/errors";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { CalendarEvent } from "@/lib/types/calendar-event";

const mockTransport = {
  fetchCollectionMeta: vi.fn(),
  syncCollection: vi.fn(),
  queryCollection: vi.fn(),
  getObject: vi.fn(),
  putObject: vi.fn(),
  deleteObject: vi.fn(),
};

vi.mock("@/lib/caldav/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/caldav/client")>();
  return {
    ...actual,
    createCalDavTransport: () => mockTransport,
  };
});

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => ({
    profile: {
      getCalDavProxyBasePath: () => "/api/caldav",
    },
  }),
}));

vi.mock("@/lib/caldav/raw-ics-cache", () => ({
  rawIcsCache: {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
  },
}));

const baseCal: ExternalCalendar = {
  id: "cal-1",
  user_id: "user-1",
  provider: "caldav",
  name: "Work",
  color: "#3b82f6",
  server_url: "https://caldav.example.com",
  calendar_url: "https://caldav.example.com/u/work/",
  principal_url: null,
  username: null,
  oauth_provider_token_id: null,
  remote_calendar_id: null,
  connection_id: "conn-1",
  component_type: "vevent",
  linked_project_id: null,
  sync_token: null,
  last_sync_at: null,
  sync_status: "pending",
  sync_error: null,
  sync_enabled: true,
  sync_direction: "bidirectional",
  is_premium_provider: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const baseEvent: CalendarEvent = {
  id: "evt-1",
  user_id: "user-1",
  title: "Standup",
  description: null,
  location: null,
  start_time: "2026-05-01T09:00:00Z",
  end_time: "2026-05-01T09:30:00Z",
  all_day: false,
  category: null,
  recurrence_rule: null,
  metadata: null,
  remote_calendar_id: "cal-1",
  remote_id: "https://caldav.example.com/u/work/uid-1.ics",
  etag: '"etag-1"',
  ics_uid: "uid-1",
  sync_state: "pending_create",
  color: "#3b82f6",
  is_archived: false,
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
};

describe("CalDAVAdapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws if connection_id or calendar_url is missing", async () => {
    const adapter = new CalDAVAdapter();
    await expect(
      adapter.initialize({
        externalCalendar: { ...baseCal, connection_id: null },
      }),
    ).rejects.toThrow("connection_id");
  });

  it("pushes new event with If-None-Match: * and recovers on 412", async () => {
    const adapter = new CalDAVAdapter();
    await adapter.initialize({ externalCalendar: baseCal });

    mockTransport.putObject.mockRejectedValueOnce(
      new CalDavSyncError({
        code: "PRECONDITION_FAILED",
        httpStatus: 412,
        method: "PUT",
        phase: "put",
        message: "Already exists",
      }),
    );
    mockTransport.getObject.mockResolvedValueOnce({
      href: "https://caldav.example.com/u/work/uid-1.ics",
      etag: '"etag-existing"',
      ics: "BEGIN:VCALENDAR\r\nEND:VCALENDAR",
    });

    const res = await adapter.pushEvent(baseEvent);
    expect(mockTransport.putObject).toHaveBeenCalledWith(
      "https://caldav.example.com/u/work/uid-1.ics",
      expect.stringContaining("BEGIN:VEVENT"),
      { ifNoneMatch: "*" },
    );
    expect(res).toEqual({
      remoteId: "https://caldav.example.com/u/work/uid-1.ics",
      etag: '"etag-existing"',
    });
  });

  it("deletes remote event", async () => {
    const adapter = new CalDAVAdapter();
    await adapter.initialize({ externalCalendar: baseCal });
    mockTransport.deleteObject.mockResolvedValueOnce(undefined);

    await adapter.deleteRemoteEvent(
      "https://caldav.example.com/u/work/uid-1.ics",
    );
    expect(mockTransport.deleteObject).toHaveBeenCalledWith(
      "https://caldav.example.com/u/work/uid-1.ics",
    );
  });
});
