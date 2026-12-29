import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotesWorkspace } from "@/components/notes/NotesWorkspace";
import {
  parseFrontmatter,
  serializeFrontmatter,
} from "@/lib/vault/frontmatter";
import { monthlyPeriodicNote, weeklyPeriodicNote } from "@/lib/vault/periodic";
import { VaultContext, type VaultContextValue } from "@/lib/vault/provider";
import type { NoteVaultAdapter, VaultFileMeta } from "@/lib/vault/types";

const mockReplace = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/lib/data", () => ({
  isSelfHostedMode: () => false,
}));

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

function makeMemoryAdapter(initial: Record<string, string> = {}) {
  const store = new Map<string, { content: string; version: string }>();
  let seq = 0;

  for (const [path, content] of Object.entries(initial)) {
    seq += 1;
    store.set(path, { content, version: `v${seq}` });
  }

  const metaFor = (
    path: string,
    content: string,
    version: string,
  ): VaultFileMeta => ({
    path,
    kind: path.startsWith("assets/") ? "asset" : "note",
    version,
    sizeBytes: new TextEncoder().encode(content).byteLength,
    updatedAt: "2026-12-27T12:00:00.000Z",
  });

  const adapter: NoteVaultAdapter = {
    capabilities: {
      kind: "opfs",
      userOwnedDisk: false,
      cloudSynced: false,
      requiresPermissionReverify: false,
    },
    listFiles: vi.fn(async () =>
      Array.from(store.entries()).map(([path, entry]) =>
        metaFor(path, entry.content, entry.version),
      ),
    ),
    readFile: vi.fn(async (path) => {
      const entry = store.get(path);
      if (!entry) return null;
      return {
        meta: metaFor(path, entry.content, entry.version),
        content: entry.content,
      };
    }),
    writeFile: vi.fn(async (path, content, opts) => {
      const existing = store.get(path);
      if (opts?.ifNoneMatch && existing) {
        throw new Error(`Already exists: ${path}`);
      }
      if (
        opts?.expectedVersion !== undefined &&
        existing?.version !== opts.expectedVersion
      ) {
        throw new Error(
          `Version mismatch for ${path}: expected ${opts.expectedVersion}, got ${existing?.version}`,
        );
      }
      seq += 1;
      const version = `v${seq}`;
      store.set(path, { content, version });
      return metaFor(path, content, version);
    }),
    deleteFile: vi.fn(async (path) => {
      store.delete(path);
    }),
    moveFile: vi.fn(async (from, to) => {
      const entry = store.get(from);
      if (!entry) throw new Error(`Missing ${from}`);
      store.delete(from);
      store.set(to, entry);
      return metaFor(to, entry.content, entry.version);
    }),
  };

  return { adapter, store };
}

function renderWorkspace(
  adapter: NoteVaultAdapter | null,
  overrides: Partial<VaultContextValue> = {},
) {
  const vault: VaultContextValue = {
    adapter,
    status: adapter ? "ready" : "unavailable",
    ownerScope: "guest",
    savedDailyNoteDates: new Set(),
    markDailyNoteDate: vi.fn(),
    replaceSavedDailyNoteDates: vi.fn(),
    registerPurgeListener: vi.fn(() => () => undefined),
    ...overrides,
  };
  return {
    vault,
    ...render(
      <VaultContext.Provider value={vault}>
        <NotesWorkspace />
      </VaultContext.Provider>,
    ),
  };
}

describe("NotesWorkspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a calm fallback notice when local vault storage is unavailable", () => {
    renderWorkspace(null);

    const notice = screen.getByTestId("vault-unavailable-notice");
    expect(notice).toBeInTheDocument();
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).toHaveTextContent(/local note storage is unavailable/i);
  });

  it("reconciles daily-dates-cache against listFiles() on mount", async () => {
    const { adapter } = makeMemoryAdapter({
      "Journal/2026/2026-12-26.md": "Yesterday",
      "Journal/2026/2026-12-27.md": "Today",
      "Journal/Weekly/2026-12-27.md": "Week review",
      "Notes/idea.md": serializeFrontmatter(
        { id: "ab12cd34-0000-4000-8000-000000000000", title: "Idea" },
        "Body",
      ),
    });
    const { vault } = renderWorkspace(adapter);

    await waitFor(() => {
      expect(vault.replaceSavedDailyNoteDates).toHaveBeenCalledWith([
        "2026-12-26",
        "2026-12-27",
      ]);
    });
  });

  it("does not overwrite daily-dates-cache when listFiles() fails", async () => {
    const { adapter } = makeMemoryAdapter();
    vi.mocked(adapter.listFiles).mockRejectedValueOnce(new Error("Read error"));
    const { vault } = renderWorkspace(adapter);

    expect(await screen.findByRole("alert")).toHaveTextContent("Read error");
    expect(vault.replaceSavedDailyNoteDates).not.toHaveBeenCalled();
  });

  it("filters Daily, Periodic, and Notes with font-mono badges and empty states", async () => {
    const { adapter } = makeMemoryAdapter({
      "Journal/2026/2026-12-27.md": "Daily note",
      "Journal/Weekly/2026-12-27.md": "Weekly note",
      "Journal/Monthly/2026-12.md": "Monthly note",
      "Notes/roadmap.md": serializeFrontmatter(
        { id: "deadbeef-1111-4000-8000-000000000000", title: "Roadmap" },
        "Steps",
      ),
    });

    renderWorkspace(adapter);

    expect(await screen.findByText("DAY-2026-12-27")).toBeInTheDocument();
    expect(screen.queryByText("WEEK-2026-12-27")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Periodic" }));
    expect(await screen.findByText("WEEK-2026-12-27")).toBeInTheDocument();
    expect(screen.getByText("MONTH-2026-12")).toBeInTheDocument();
    expect(screen.queryByText("DAY-2026-12-27")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Notes" }));
    expect(await screen.findByText("NOTE-DEAD")).toBeInTheDocument();
    expect(screen.getByText("Roadmap")).toBeInTheDocument();
  });

  it("shows empty states when a category has no notes", async () => {
    const { adapter } = makeMemoryAdapter();
    renderWorkspace(adapter);

    expect(await screen.findByTestId("notes-empty-state")).toHaveTextContent(
      /no daily notes yet/i,
    );

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Periodic" }));
    expect(screen.getByTestId("notes-empty-state")).toHaveTextContent(
      /no periodic notes yet/i,
    );

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Notes" }));
    expect(screen.getByTestId("notes-empty-state")).toHaveTextContent(
      /no standalone notes yet/i,
    );
  });

  it("opens Today's Daily Note via query param without creating an empty file", async () => {
    const { adapter } = makeMemoryAdapter();
    const today = format(new Date(), "yyyy-MM-dd");

    renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /today/i }));

    expect(mockReplace).toHaveBeenCalledWith(
      `/notes?path=${encodeURIComponent(`Journal/${today.slice(0, 4)}/${today}.md`)}`,
      { scroll: false },
    );
    expect(adapter.writeFile).not.toHaveBeenCalled();
  });

  it("opens an unsaved draft on + New Note without writing a file until the user types", async () => {
    const { adapter } = makeMemoryAdapter({
      "Notes/untitled.md": serializeFrontmatter(
        { id: "11111111-1111-4000-8000-000000000000", title: "Untitled" },
        "Existing",
      ),
    });

    renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /new note/i }));

    expect(mockReplace).toHaveBeenCalledWith("/notes?new=1", { scroll: false });
    expect(adapter.writeFile).not.toHaveBeenCalled();
  });

  it("materializes a standalone draft with frontmatter id and -2 collision suffixing only after typing", async () => {
    vi.useFakeTimers();
    const { adapter, store } = makeMemoryAdapter({
      "Notes/untitled.md": serializeFrontmatter(
        { id: "11111111-1111-4000-8000-000000000000", title: "Untitled" },
        "Existing",
      ),
    });
    mockSearchParams = new URLSearchParams({ new: "1" });

    renderWorkspace(adapter);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(adapter.writeFile).not.toHaveBeenCalled();

    const bodyEditor = screen.getByRole("textbox", { name: /note editor/i });
    fireEvent.change(bodyEditor, { target: { value: "First thought" } });

    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(adapter.writeFile).toHaveBeenCalledWith(
      "Notes/untitled-2.md",
      expect.stringContaining("id: "),
      { ifNoneMatch: true },
    );
    expect(mockReplace).toHaveBeenCalledWith(
      `/notes?path=${encodeURIComponent("Notes/untitled-2.md")}`,
      { scroll: false },
    );
    const created = parseFrontmatter(store.get("Notes/untitled-2.md")!.content);
    expect(created.frontmatter.id).toBeTruthy();
    expect(created.frontmatter.title).toBe("Untitled");
    expect(created.body).toBe("First thought");
    vi.useRealTimers();
  });

  it("edits standalone Note title in an unboxed input without YAML leakage or conflicts", async () => {
    vi.useFakeTimers();
    const path = "Notes/sketch.md";
    const { adapter, store } = makeMemoryAdapter({
      [path]: serializeFrontmatter(
        {
          id: "cafe0000-0000-4000-8000-000000000000",
          title: "Initial",
          created_at: "2026-12-27T10:00:00.000Z",
        },
        "Body paragraph",
      ),
    });
    mockSearchParams = new URLSearchParams({ path });

    renderWorkspace(adapter);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const titleInput = screen.getByRole("textbox", { name: /note title/i });
    const bodyEditor = screen.getByRole("textbox", { name: /note editor/i });

    expect(titleInput).toHaveValue("Initial");
    expect(bodyEditor).toHaveValue("Body paragraph");
    expect(screen.queryByTestId("notes-ledger-rail")).not.toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: "Renamed Note" } });
    fireEvent.change(bodyEditor, { target: { value: "Updated body" } });

    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
      await Promise.resolve();
    });

    const saved = parseFrontmatter(store.get(path)!.content);
    expect(saved.frontmatter.id).toBe("cafe0000-0000-4000-8000-000000000000");
    expect(saved.frontmatter.title).toBe("Renamed Note");
    expect(saved.body).toBe("Updated body");
    expect(
      screen.queryByTestId("note-conflict-banner"),
    ).not.toBeInTheDocument();
  });

  it("renders a collapsible right-hand DayLedgerPanel for Daily Notes and supports mobile back", async () => {
    const path = "Journal/2026/2026-12-27.md";
    const { adapter } = makeMemoryAdapter({
      [path]: "Walked in the park",
    });
    mockSearchParams = new URLSearchParams({ path });

    renderWorkspace(adapter);

    const rail = await screen.findByTestId("notes-ledger-rail");
    expect(rail).toHaveTextContent("Ledger 2026-12-27..2026-12-27");

    fireEvent.click(
      screen.getByRole("button", { name: /collapse day ledger/i }),
    );
    expect(screen.queryByTestId("notes-ledger-rail")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /show day ledger/i }));
    expect(screen.getByTestId("notes-ledger-rail")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /back to notes list/i }),
    );
    expect(mockReplace).toHaveBeenCalledWith("/notes", { scroll: false });
  });

  it("ignores invalid traversal query paths without calling readFile", async () => {
    const { adapter } = makeMemoryAdapter();
    mockSearchParams = new URLSearchParams({ path: "../etc/passwd" });

    renderWorkspace(adapter);

    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());
    expect(adapter.readFile).not.toHaveBeenCalled();
  });

  it("opens Weekly and Monthly Periodic Notes from Periodic tab without writing files", async () => {
    const { adapter } = makeMemoryAdapter();
    const week = weeklyPeriodicNote(new Date());
    const month = monthlyPeriodicNote(new Date());

    renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Periodic" }));

    fireEvent.click(screen.getByRole("button", { name: /this week/i }));
    expect(mockReplace).toHaveBeenCalledWith(
      `/notes?path=${encodeURIComponent(week.path)}`,
      { scroll: false },
    );

    fireEvent.click(screen.getByRole("button", { name: /this month/i }));
    expect(mockReplace).toHaveBeenCalledWith(
      `/notes?path=${encodeURIComponent(month.path)}`,
      { scroll: false },
    );

    expect(adapter.writeFile).not.toHaveBeenCalled();
  });

  it("renders multi-day DayLedgerPanel for Weekly/Monthly notes and writes zero files for whitespace-only input", async () => {
    vi.useFakeTimers();
    const path = "Journal/Weekly/2026-12-27.md";
    const { adapter } = makeMemoryAdapter();
    mockSearchParams = new URLSearchParams({ path });

    renderWorkspace(adapter);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText("WEEK-2026-12-27")).toBeInTheDocument();
    expect(screen.getByTestId("notes-ledger-rail")).toHaveTextContent(
      "Ledger 2026-12-27..2027-01-02",
    );

    const editor = screen.getByRole("textbox", { name: /note editor/i });
    fireEvent.change(editor, { target: { value: "   \n  " } });
    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    expect(adapter.writeFile).not.toHaveBeenCalled();

    fireEvent.change(editor, { target: { value: "Weekly reflection" } });
    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    expect(adapter.writeFile).toHaveBeenCalledWith(path, "Weekly reflection", {
      expectedVersion: undefined,
    });
  });

  it("renders exact month span in DayLedgerPanel for Monthly Periodic Notes", async () => {
    const path = "Journal/Monthly/2026-12.md";
    const { adapter } = makeMemoryAdapter();
    mockSearchParams = new URLSearchParams({ path });

    renderWorkspace(adapter);

    expect(await screen.findByText("MONTH-2026-12")).toBeInTheDocument();
    expect(screen.getByTestId("notes-ledger-rail")).toHaveTextContent(
      "Ledger 2026-12-01..2026-12-31",
    );
    expect(adapter.writeFile).not.toHaveBeenCalled();
  });

  it("does not read note bodies on mount, hydrates lazily on search focus, and shows snippets", async () => {
    const { adapter } = makeMemoryAdapter({
      "Journal/2026/2026-12-26.md": "Visited the harbor lighthouse yesterday",
      "Journal/2026/2026-12-27.md": "Routine planning session",
      "Journal/Weekly/2026-12-27.md": "Weekly review summary",
    });

    renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());
    // Never reads note bodies on mount
    expect(adapter.readFile).not.toHaveBeenCalled();

    const searchInput = screen.getByRole("searchbox", {
      name: /search notes/i,
    });
    // Metadata match works immediately before body hydration finishes
    fireEvent.change(searchInput, { target: { value: "2026-12-27" } });
    expect(await screen.findByText("DAY-2026-12-27")).toBeInTheDocument();
    expect(screen.getByText("WEEK-2026-12-27")).toBeInTheDocument();

    // Focusing search hydrates local bodies lazily and surfaces body snippets
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: "lighthouse" } });

    expect(await screen.findByText("DAY-2026-12-26")).toBeInTheDocument();
    expect(screen.getByText(/harbor lighthouse/i)).toBeInTheDocument();
    expect(adapter.readFile).toHaveBeenCalledTimes(3);
  });

  it("delegates body search to adapter.search() when available without reading all bodies", async () => {
    const { adapter } = makeMemoryAdapter({
      "Journal/2026/2026-12-26.md": "Remote secret phrase",
      "Journal/2026/2026-12-27.md": "Another day",
    });
    const serverSearch = vi.fn(async (q: string) =>
      q === "secret"
        ? [
            {
              path: "Journal/2026/2026-12-26.md",
              title: "Sat, Dec 26, 2026",
              snippet: "Remote secret phrase",
              updatedAt: "2026-12-27T12:00:00.000Z",
            },
          ]
        : [],
    );
    adapter.search = serverSearch;

    renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

    const searchInput = screen.getByRole("searchbox", {
      name: /search notes/i,
    });
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: "secret" } });

    await waitFor(() => expect(serverSearch).toHaveBeenCalledWith("secret"));
    expect(await screen.findByText("DAY-2026-12-26")).toBeInTheDocument();
    expect(screen.getByText(/remote secret phrase/i)).toBeInTheDocument();
    expect(adapter.readFile).not.toHaveBeenCalled();
  });

  it("hides Delete for unsaved Daily Notes and deletes saved notes after confirmation", async () => {
    const { adapter } = makeMemoryAdapter({
      "Notes/my-note.md":
        "---\nid: abc12345\ntitle: My Note\ncreated_at: 2026-12-27T12:00:00.000Z\nupdated_at: 2026-12-27T12:00:00.000Z\n---\n\nBody text",
    });

    mockSearchParams = new URLSearchParams({
      path: "Journal/2026/2026-12-27.md",
    });
    const { rerender } = renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: /delete note/i }),
    ).not.toBeInTheDocument();

    mockSearchParams = new URLSearchParams({ path: "Notes/my-note.md" });
    rerender(
      <VaultContext.Provider
        value={{
          adapter,
          status: "ready",
          ownerScope: "guest",
          savedDailyNoteDates: new Set<string>(),
          markDailyNoteDate: vi.fn(),
          replaceSavedDailyNoteDates: vi.fn(),
          registerPurgeListener: () => () => {},
        }}
      >
        <NotesWorkspace />
      </VaultContext.Provider>,
    );

    const deleteBtn = await screen.findByRole("button", {
      name: /delete note/i,
    });
    fireEvent.click(deleteBtn);

    const confirmBtn = await screen.findByRole("button", { name: /^delete$/i });
    fireEvent.click(confirmBtn);

    await waitFor(() =>
      expect(adapter.deleteFile).toHaveBeenCalledWith("Notes/my-note.md"),
    );
    expect(await adapter.readFile("Notes/my-note.md")).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/notes", { scroll: false });
  });

  it("closes an open note on mobile predictive back without leaving /notes", async () => {
    const { adapter } = makeMemoryAdapter({
      "Notes/my-note.md": "---\nid: abc12345\ntitle: My Note\n---\n\nBody text",
    });

    const originalMatchMedia = window.matchMedia;
    const originalCloseWatcher = (window as Window & { CloseWatcher?: unknown })
      .CloseWatcher;

    let closeListeners: Array<() => void> = [];
    class FakeCloseWatcher extends EventTarget {
      addEventListener(
        type: string,
        listener: EventListenerOrEventListenerObject,
      ) {
        if (type === "close" && typeof listener === "function") {
          closeListeners.push(listener as () => void);
        }
        super.addEventListener(type, listener);
      }
      destroy() {
        closeListeners = [];
      }
      close() {}
      requestClose() {}
    }

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    (window as Window & { CloseWatcher?: unknown }).CloseWatcher =
      FakeCloseWatcher;

    try {
      mockSearchParams = new URLSearchParams({ path: "Notes/my-note.md" });
      renderWorkspace(adapter);
      await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

      expect(closeListeners.length).toBeGreaterThan(0);
      act(() => {
        closeListeners.forEach((fn) => fn());
      });

      expect(mockReplace).toHaveBeenCalledWith("/notes", { scroll: false });
    } finally {
      window.matchMedia = originalMatchMedia;
      (window as Window & { CloseWatcher?: unknown }).CloseWatcher =
        originalCloseWatcher;
    }
  });

  it("shows a dismissible local storage notice for unsynced OPFS vaults and hides it for synced/disk vaults", async () => {
    localStorage.removeItem("kanso_notes_local_notice_dismissed");
    const { adapter } = makeMemoryAdapter();

    const { unmount } = renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

    const notice = screen.getByTestId("notes-local-storage-notice");
    expect(notice).toHaveTextContent(
      /guest notes are stored in this browser only/i,
    );
    expect(notice).not.toHaveTextContent(/do not sync to the cloud yet/i);
    expect(
      screen.getByRole("link", { name: /back up in settings/i }),
    ).toHaveAttribute("href", "/settings");

    fireEvent.click(
      screen.getByRole("button", { name: /dismiss local storage notice/i }),
    );
    expect(
      screen.queryByTestId("notes-local-storage-notice"),
    ).not.toBeInTheDocument();
    expect(localStorage.getItem("kanso_notes_local_notice_dismissed")).toBe(
      "true",
    );

    unmount();
    localStorage.removeItem("kanso_notes_local_notice_dismissed");

    const { unmount: unmountAccount } = renderWorkspace(adapter, {
      ownerScope: "account:user-1",
    });
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());
    expect(screen.getByTestId("notes-local-storage-notice")).toHaveTextContent(
      /do not sync to the cloud yet/i,
    );

    unmountAccount();
    localStorage.removeItem("kanso_notes_local_notice_dismissed");

    const { adapter: selfHostedAdapter } = makeMemoryAdapter();
    Object.defineProperty(selfHostedAdapter, "capabilities", {
      value: {
        kind: "rest",
        userOwnedDisk: true,
        cloudSynced: true,
        requiresPermissionReverify: false,
      },
    });

    renderWorkspace(selfHostedAdapter);
    await waitFor(() => expect(selfHostedAdapter.listFiles).toHaveBeenCalled());
    expect(
      screen.queryByTestId("notes-local-storage-notice"),
    ).not.toBeInTheDocument();
  });

  it("auto-focuses the note editor on desktop when opening an existing note, but not on mobile", async () => {
    const todayPath = "Journal/2026/2026-12-27.md";
    const { adapter } = makeMemoryAdapter({
      [todayPath]: "Existing daily note content",
    });

    const originalMatchMedia = window.matchMedia;
    const mockMatchMedia = (matchesMobile: boolean) => {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches:
            (matchesMobile && query.includes("max-width: 767px")) ||
            (!matchesMobile && query.includes("pointer: fine")),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    };

    try {
      // Desktop: auto-focuses editor on open
      mockMatchMedia(false);
      mockSearchParams = new URLSearchParams(
        `path=${encodeURIComponent(todayPath)}`,
      );
      const { unmount } = renderWorkspace(adapter);

      const desktopEditor = await screen.findByRole("textbox", {
        name: /note editor/i,
      });
      await waitFor(() => expect(desktopEditor).toHaveFocus());
      unmount();

      // Mobile: does NOT auto-focus editor on open
      mockMatchMedia(true);
      renderWorkspace(adapter);

      const mobileEditor = await screen.findByRole("textbox", {
        name: /note editor/i,
      });
      expect(mobileEditor).not.toHaveFocus();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("focuses the title input instead of the note body when creating a new standalone note on desktop", async () => {
    const { adapter } = makeMemoryAdapter();
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("pointer: fine"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const { rerender, vault } = renderWorkspace(adapter);
      await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { name: /new note/i }));
      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith("/notes?new=1", {
          scroll: false,
        }),
      );

      mockSearchParams = new URLSearchParams({ new: "1" });
      rerender(
        <VaultContext.Provider value={vault}>
          <NotesWorkspace />
        </VaultContext.Provider>,
      );

      const titleInput = await screen.findByRole("textbox", {
        name: /note title/i,
      });
      const editor = await screen.findByRole("textbox", {
        name: /note editor/i,
      });
      await waitFor(() => expect(titleInput).toHaveFocus());
      // Flush any subsequent effects after onTitleFocused() clears focusTitle
      await act(async () => {
        await Promise.resolve();
      });
      expect(titleInput).toHaveFocus();
      expect(editor).not.toHaveFocus();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("closes an active note or unsaved draft via the desktop close button without writing a file", async () => {
    const { adapter } = makeMemoryAdapter();
    mockSearchParams = new URLSearchParams({ new: "1" });

    renderWorkspace(adapter);
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalled());

    const closeButton = await screen.findByRole("button", {
      name: /close note/i,
    });
    expect(closeButton).toHaveClass("hidden", "md:inline-flex");

    fireEvent.click(closeButton);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/notes", { scroll: false }),
    );
    expect(adapter.writeFile).not.toHaveBeenCalled();
  });

  it("refreshes the notes list when vaultRevision increments (e.g. after >n quick capture)", async () => {
    const { adapter, store } = makeMemoryAdapter();
    const { rerender, vault } = renderWorkspace(adapter, { vaultRevision: 0 });
    await waitFor(() => expect(adapter.listFiles).toHaveBeenCalledTimes(1));

    fireEvent.mouseDown(screen.getByRole("tab", { name: /^notes$/i }), {
      button: 0,
      ctrlKey: false,
    });
    await waitFor(() =>
      expect(screen.getByText("No standalone notes yet")).toBeInTheDocument(),
    );

    // Simulate external write from CommandMenu >n quick capture
    store.set("Notes/browser-check-note.md", {
      content: serializeFrontmatter(
        { id: "note-1", title: "Browser Check Note" },
        "",
      ),
      version: "v1",
    });

    rerender(
      <VaultContext.Provider value={{ ...vault, vaultRevision: 1 }}>
        <NotesWorkspace />
      </VaultContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Browser Check Note")).toBeInTheDocument();
    });
    expect(
      screen.queryByText("No standalone notes yet"),
    ).not.toBeInTheDocument();
  });

  it("moves focus to the body editor when pressing Enter on a standalone draft title without re-focusing title", async () => {
    const { adapter, store } = makeMemoryAdapter();
    mockSearchParams = new URLSearchParams({ new: "1" });
    const { rerender, vault } = renderWorkspace(adapter);

    const titleInput = (await screen.findByRole("textbox", {
      name: /note title/i,
    })) as HTMLInputElement;
    const editor = await screen.findByRole("textbox", {
      name: /note editor/i,
    });
    titleInput.focus();
    expect(titleInput).toHaveFocus();

    fireEvent.change(titleInput, { target: { value: "Self-Hosted Plan" } });
    fireEvent.keyDown(titleInput, { key: "Enter" });

    // Wait for async draft creation while URL is still ?new=1
    await waitFor(() =>
      expect(store.has("Notes/self-hosted-plan.md")).toBe(true),
    );
    await act(async () => {
      await Promise.resolve();
    });

    // Focus must be on the body editor, NOT stolen back to the title input
    await waitFor(() => expect(editor).toHaveFocus());
    expect(titleInput).not.toHaveFocus();

    // Simulate async router.replace settling to ?path=Notes/self-hosted-plan.md
    mockSearchParams = new URLSearchParams({
      path: "Notes/self-hosted-plan.md",
    });
    rerender(
      <VaultContext.Provider value={vault}>
        <NotesWorkspace />
      </VaultContext.Provider>,
    );

    const promotedEditor = await screen.findByRole("textbox", {
      name: /note editor/i,
    });
    await waitFor(() => expect(promotedEditor).toHaveFocus());

    const created = parseFrontmatter(
      store.get("Notes/self-hosted-plan.md")!.content,
    );
    expect(created.frontmatter.title).toBe("Self-Hosted Plan");
  });
});
