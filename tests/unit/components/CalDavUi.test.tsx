// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ExternalCalendar } from "@/lib/types/external-calendar";

let mockIsGuest = false;
vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    isGuestMode: mockIsGuest,
    user: mockIsGuest ? null : { id: "user-1" },
  }),
  useOptionalAuth: () => ({
    isGuestMode: mockIsGuest,
    user: mockIsGuest ? null : { id: "user-1" },
  }),
}));

const mockExternalCalendars: ExternalCalendar[] = [];
vi.mock("@/lib/hooks/useExternalCalendars", () => ({
  useExternalCalendars: () => ({ data: mockExternalCalendars }),
  useUpsertExternalCalendar: () => ({ mutateAsync: vi.fn() }),
  useUpdateExternalCalendar: () => ({ mutateAsync: vi.fn() }),
  useDisconnectCalDavCollection: () => ({ mutateAsync: vi.fn() }),
  isProjectBoundToVTodo: () => false,
  EXTERNAL_CALENDARS_QUERY_KEY: ["external-calendars"],
}));

vi.mock("@/lib/hooks/useConnectedCalendarProviders", () => ({
  useConnectedCalendarProviders: () => ({
    data: { providers: [], needsReconnect: [] },
  }),
  useDisconnectCalendarProvider: () => vi.fn(),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));

import { CalendarReconnectBanner } from "@/components/calendar/CalendarReconnectBanner";
import { ConnectCalendarDialog } from "@/components/calendar/ConnectCalendarDialog";
import { CalDavConnectForm } from "@/components/calendar/CalDavConnectForm";
import { ListTaskCard } from "@/components/tasks/ListTaskCard";
import type { Task } from "@/lib/types/task";

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

describe("CalDAV UI components", () => {
  const origMode = process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;

  beforeEach(() => {
    mockIsGuest = false;
    mockExternalCalendars.length = 0;
  });

  afterEach(() => {
    if (origMode === undefined) {
      delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = origMode;
    }
  });

  it("CalendarReconnectBanner surfaces CalDAV AUTH_FAILED in Self-Hosted mode", () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    mockExternalCalendars.push({
      id: "cal-1",
      user_id: "user-1",
      provider: "caldav",
      name: "Work CalDAV",
      color: "#4B6CB7",
      server_url: null,
      calendar_url: "https://dav.example.com/work/",
      principal_url: null,
      username: null,
      oauth_provider_token_id: null,
      remote_calendar_id: "https://dav.example.com/work/",
      connection_id: "conn-1",
      component_type: "vtodo",
      linked_project_id: "proj-1",
      sync_token: null,
      last_sync_at: null,
      sync_status: "error",
      sync_error: "CalDavSyncError code=AUTH_FAILED status=401",
      sync_enabled: true,
      sync_direction: "bidirectional",
      is_premium_provider: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    renderWithQuery(<CalendarReconnectBanner />);
    expect(screen.getByText(/Work CalDAV/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Update app password/i }),
    ).toBeTruthy();
  });

  it("ConnectCalendarDialog shows Web Guest unavailable notice", () => {
    mockIsGuest = true;
    renderWithQuery(
      <ConnectCalendarDialog open={true} onOpenChange={() => {}} />,
    );
    expect(screen.getByText(/unavailable in Guest mode/i)).toBeTruthy();
  });

  it("CalDavConnectForm shows Cloud pre-connect consent notice and gates submit on it", () => {
    delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    renderWithQuery(
      <CalDavConnectForm onBack={() => {}} onSuccess={() => {}} />,
    );

    expect(
      screen.getByText(/traverse Kagelin's same-origin proxy in transit/i),
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Username/i), {
      target: { value: "alice@icloud.com" },
    });
    fireEvent.change(screen.getByLabelText(/App Password/i), {
      target: { value: "abcd-efgh" },
    });

    const submitBtn = screen.getByRole("button", { name: /Connect CalDAV/i });
    expect((submitBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox"));
    expect((submitBtn as HTMLButtonElement).disabled).toBe(false);
  });

  it("ListTaskCard shows read-only lock badge for readonly_recurring tasks", () => {
    const task: Task = {
      id: "t-1",
      user_id: "u-1",
      project_id: "p-1",
      parent_id: null,
      content: "Weekly standup",
      description: null,
      priority: 4,
      due_date: null,
      do_date: null,
      is_evening: false,
      is_completed: false,
      completed_at: null,
      day_order: 1,
      recurrence: null,
      recurring_series_id: null,
      google_event_id: null,
      google_etag: null,
      sync_state: "readonly_recurring",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    renderWithQuery(
      <ListTaskCard
        task={task}
        project={undefined}
        isDesktop={true}
        isExpanded={false}
        toggleExpand={() => {}}
        handleComplete={() => {}}
        handlePlayFocus={() => {}}
        onDeleteRequest={() => {}}
      />,
    );

    expect(screen.getByText(/Recurring CalDAV/i)).toBeTruthy();
  });
});
