import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteView } from "@/components/notes/NoteView";
import { VaultContext, type VaultContextValue } from "@/lib/vault/provider";
import {
  VaultUnavailableError,
  type NoteVaultAdapter,
  type VaultFileMeta,
} from "@/lib/vault/types";

vi.mock("@/components/notes/DayLedgerPanel", () => ({
  DayLedgerPanel: ({
    startDate,
    endDate,
  }: {
    startDate: string;
    endDate?: string;
  }) => (
    <div data-testid="mock-day-ledger">
      Ledger {startDate}..{endDate ?? startDate}
    </div>
  ),
}));

vi.mock("@/lib/data", () => ({
  isSelfHostedMode: () => false,
}));

function makeMeta(
  path: string,
  content: string,
  version = "v1",
): VaultFileMeta {
  return {
    path,
    kind: "note",
    version,
    sizeBytes: new TextEncoder().encode(content).byteLength,
    updatedAt: "2026-12-27T12:00:00.000Z",
  };
}

function makeAdapter(
  overrides: Partial<NoteVaultAdapter> = {},
): NoteVaultAdapter {
  return {
    capabilities: {
      kind: "opfs",
      userOwnedDisk: false,
      cloudSynced: false,
      requiresPermissionReverify: false,
    },
    listFiles: vi.fn(async () => []),
    readFile: vi.fn(async () => null),
    writeFile: vi.fn(async (path, content) =>
      makeMeta(path, content, `v-${content.length}`),
    ),
    deleteFile: vi.fn(async () => undefined),
    moveFile: vi.fn(async (_from, to) => makeMeta(to, "", "v-moved")),
    ...overrides,
  };
}

function renderWithVault(
  ui: React.ReactNode,
  overrides: Partial<VaultContextValue> = {},
) {
  const value: VaultContextValue = {
    adapter: makeAdapter(),
    status: "ready",
    ownerScope: "guest",
    savedDailyNoteDates: new Set(),
    markDailyNoteDate: vi.fn(),
    replaceSavedDailyNoteDates: vi.fn(),
    registerPurgeListener: vi.fn(() => () => undefined),
    ...overrides,
  };
  return {
    vault: value,
    ...render(
      <VaultContext.Provider value={value}>{ui}</VaultContext.Provider>,
    ),
  };
}

describe("NoteView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a calm non-crashing fallback notice when VaultProvider reports unavailable", () => {
    renderWithVault(<NoteView path="Journal/2026/2026-12-27.md" />, {
      adapter: null,
      status: "unavailable",
    });

    const notice = screen.getByTestId("vault-unavailable-notice");
    expect(notice).toBeInTheDocument();
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).toHaveTextContent(/local note storage is unavailable/i);
    expect(
      screen.queryByRole("textbox", { name: /note editor/i }),
    ).not.toBeInTheDocument();
  });

  it("shows fallback notice if reading a note throws VaultUnavailableError", async () => {
    const adapter = makeAdapter({
      readFile: vi.fn(async () => {
        throw new VaultUnavailableError("Private browsing");
      }),
    });
    renderWithVault(<NoteView path="Journal/2026/2026-12-27.md" />, {
      adapter,
    });

    expect(
      await screen.findByTestId("vault-unavailable-notice"),
    ).toBeInTheDocument();
  });

  it("pairs DayLedgerPanel for Daily Notes and syncs markDailyNoteDate on save and empty delete", async () => {
    vi.useFakeTimers();
    const markDailyNoteDate = vi.fn();
    const adapter = makeAdapter({
      readFile: vi.fn(async () => null),
    });

    renderWithVault(<NoteView path="Journal/2026/2026-12-27.md" />, {
      adapter,
      markDailyNoteDate,
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId("mock-day-ledger")).toHaveTextContent(
      "Ledger 2026-12-27..2026-12-27",
    );

    const openLink = screen.getByRole("link", { name: /open in \/notes/i });
    expect(openLink).toHaveAttribute(
      "href",
      "/notes?path=Journal%2F2026%2F2026-12-27.md",
    );

    const textarea = screen.getByRole("textbox", { name: /note editor/i });
    expect(screen.getByTestId("note-footer")).toHaveTextContent("0 words");

    // Save non-empty daily note -> marks date present
    fireEvent.change(textarea, { target: { value: "Quiet morning walk" } });
    expect(screen.getByTestId("note-footer")).toHaveTextContent("3 words");
    expect(screen.getByTestId("note-footer")).toHaveTextContent(/unsaved/i);

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(adapter.writeFile).toHaveBeenCalledTimes(1);
    expect(markDailyNoteDate).toHaveBeenCalledWith("2026-12-27", true);
    expect(screen.getByTestId("note-footer")).toHaveTextContent(/saved/i);

    // Clear saved daily note -> deletes file & removes date from cache
    fireEvent.change(textarea, { target: { value: "   " } });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(adapter.deleteFile).toHaveBeenCalledWith(
      "Journal/2026/2026-12-27.md",
      { expectedVersion: "v-18" },
    );
    expect(markDailyNoteDate).toHaveBeenCalledWith("2026-12-27", false);
  });

  it("omits DayLedgerPanel for standalone notes and passes range dates for periodic notes", async () => {
    const adapter = makeAdapter();
    const { rerender, vault } = renderWithVault(
      <NoteView path="Notes/ideas.md" showOpenInNotes={false} />,
      { adapter },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("textbox", { name: /note editor/i }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId("mock-day-ledger")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /open in \/notes/i }),
    ).not.toBeInTheDocument();

    rerender(
      <VaultContext.Provider value={vault}>
        <NoteView
          path="Journal/Weekly/2026-12-27.md"
          ledgerStartDate="2026-12-27"
          ledgerEndDate="2027-01-02"
        />
      </VaultContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("mock-day-ledger")).toHaveTextContent(
        "Ledger 2026-12-27..2027-01-02",
      );
    });
  });
});
