import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { ConnectCalendarDialog } from "@/components/calendar/ConnectCalendarDialog";

vi.mock("@/lib/hooks/useConnectedCalendarProviders", () => ({
  useConnectedCalendarProviders: () => ({
    data: { providers: [], needsReconnect: [] },
  }),
  useDisconnectCalendarProvider: () => vi.fn(),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useExternalCalendars", () => ({
  useExternalCalendars: () => ({ data: [] }),
  useDisconnectCalDavCollection: () => ({ mutateAsync: vi.fn() }),
}));

describe("ConnectCalendarDialog", () => {
  it("renders Google, Outlook, and CalDAV provider options", () => {
    render(<ConnectCalendarDialog open onOpenChange={() => {}} />);

    expect(screen.getByText("Google")).toBeInTheDocument();
    expect(screen.getByText("Outlook")).toBeInTheDocument();
    expect(screen.getByText("CalDAV")).toBeInTheDocument();
  });
});
