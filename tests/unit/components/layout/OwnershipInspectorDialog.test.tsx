import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OwnershipInspectorDialog } from "@/components/layout/OwnershipInspectorDialog";
import { VaultContext, type VaultContextValue } from "@/lib/vault/provider";
import type { NoteVaultAdapter } from "@/lib/vault/types";
import { mockStore } from "@/lib/mock/mock-store";
import { notify } from "@/lib/notify";
import type { Task } from "@/lib/types/task";
import type { Habit } from "@/lib/types/habit";
import type { CalendarEvent } from "@/lib/types/calendar-event";

const mockUseAuth = vi.fn();
vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

const mockUseIsOnline = vi.fn(() => true);
vi.mock("@/lib/hooks/useIsOnline", () => ({
  useIsOnline: () => mockUseIsOnline(),
}));

const mockUsePendingMutationCount = vi.fn(() => 0);
vi.mock("@/lib/hooks/usePendingMutationCount", () => ({
  usePendingMutationCount: () => mockUsePendingMutationCount(),
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn(),
}));

function createTestTask(id: string, content: string): Task {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const todayStr = `${year}-${month}-${day}T10:00:00`;

  return {
    id,
    user_id: "user-1",
    content,
    description: null,
    priority: 4,
    due_date: null,
    do_date: todayStr,
    is_evening: false,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    project_id: null,
    parent_id: null,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    created_at: `${todayStr}Z`,
    updated_at: `${todayStr}Z`,
  };
}

function createTestHabit(id: string, name: string): Habit {
  return {
    id,
    user_id: "user-1",
    name,
    description: null,
    habit_type: "boolean",
    frequency_count: 1,
    frequency_period: "day",
    frequency_days: null,
    color: "#4f46e5",
    icon: null,
    archived_at: null,
    start_date: null,
    sort_order: 0,
    created_at: "2026-11-28T09:00:00Z",
    updated_at: "2026-11-28T09:00:00Z",
  };
}

function createTestEvent(id: string, title: string): CalendarEvent {
  return {
    id,
    user_id: "user-1",
    title,
    description: null,
    location: null,
    start_time: "2026-11-28T14:00:00Z",
    end_time: "2026-11-28T15:00:00Z",
    all_day: false,
    color: "#4f46e5",
    category: null,
    recurrence_rule: null,
    remote_id: null,
    remote_calendar_id: null,
    etag: null,
    ics_uid: null,
    sync_state: null,
    metadata: null,
    is_archived: false,
    created_at: "2026-11-28T09:00:00Z",
    updated_at: "2026-11-28T09:00:00Z",
  };
}

describe("OwnershipInspectorDialog", () => {
  let queryClient: QueryClient;
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseIsOnline.mockReturnValue(true);
    mockUsePendingMutationCount.mockReturnValue(0);
    localStorage.clear();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  afterEach(() => {
    Object.assign(navigator, { clipboard: originalClipboard });
  });

  async function renderDialog(props?: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    encryptionStatus?:
      "unlocked" | "needs-unlock" | "needs-setup" | "not-applicable";
    vaultContext?: VaultContextValue;
  }) {
    const dialog = (
      <OwnershipInspectorDialog
        open={props?.open ?? true}
        onOpenChange={props?.onOpenChange ?? vi.fn()}
        encryptionStatus={props?.encryptionStatus ?? "unlocked"}
      />
    );
    let renderResult: ReturnType<typeof render>;
    await act(async () => {
      renderResult = render(
        <QueryClientProvider client={queryClient}>
          {props?.vaultContext ? (
            <VaultContext.Provider value={props.vaultContext}>
              {dialog}
            </VaultContext.Provider>
          ) : (
            dialog
          )}
        </QueryClientProvider>,
      );
    });
    return renderResult!;
  }

  describe("guest mode vs unlocked encryption status rows", () => {
    it("renders unencrypted local status rows for guest mode", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      await renderDialog({ encryptionStatus: "not-applicable" });

      expect(
        screen.getByText("Guest · Local IndexedDB only"),
      ).toBeInTheDocument();
      expect(screen.getByText("Local device storage")).toBeInTheDocument();
      expect(screen.getAllByText("On-device only")).toHaveLength(2);
      expect(
        screen.getByText(
          "Tasks, habits, and events stay in this browser's local storage. Client-side libsodium encryption activates when you sign in for cloud persistence.",
        ),
      ).toBeInTheDocument();
    });

    it("renders libsodium encrypted status rows for unlocked cloud persistence mode", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });

      await renderDialog({ encryptionStatus: "unlocked" });

      expect(
        screen.getByText("Registered · Zero-Knowledge Cloud"),
      ).toBeInTheDocument();
      expect(screen.getByText("Encrypted content")).toBeInTheDocument();
      expect(screen.getByText("Key active")).toBeInTheDocument();
      expect(screen.getByText("Plaintext metadata")).toBeInTheDocument();
      expect(
        screen.getByText(
          "Task titles, notes, steps, habit names, event titles & descriptions",
        ),
      ).toBeInTheDocument();
    });

    it("labels needs-unlock E2EE status as 'Account locked' instead of 'Vault locked'", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });

      await renderDialog({ encryptionStatus: "needs-unlock" });

      expect(screen.getByText("Account locked")).toBeInTheDocument();
      expect(screen.queryByText("Vault locked")).not.toBeInTheDocument();
    });

    it("reports local Vault storage footprint from VaultContext", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      const mockAdapter: NoteVaultAdapter = {
        capabilities: {
          kind: "opfs",
          userOwnedDisk: false,
          cloudSynced: false,
          requiresPermissionReverify: false,
        },
        listFiles: vi.fn().mockResolvedValue([
          {
            path: "Journal/2026/2026-12-27.md",
            kind: "note",
            version: "abc",
            sizeBytes: 2048,
            updatedAt: "2026-12-27T10:00:00Z",
          },
          {
            path: "Notes/ideas.md",
            kind: "note",
            version: "def",
            sizeBytes: 1024,
            updatedAt: "2026-12-27T10:00:00Z",
          },
        ]),
        readFile: vi.fn(),
        writeFile: vi.fn(),
        deleteFile: vi.fn(),
        moveFile: vi.fn(),
      };

      await renderDialog({
        encryptionStatus: "not-applicable",
        vaultContext: {
          adapter: mockAdapter,
          status: "ready",
          ownerScope: "guest",
          savedDailyNoteDates: new Set(["2026-12-27"]),
          markDailyNoteDate: vi.fn(),
          replaceSavedDailyNoteDates: vi.fn(),
          registerPurgeListener: () => () => undefined,
        },
      });

      await waitFor(() => {
        expect(screen.getByText("2 files (3 KB)")).toBeInTheDocument();
      });
    });

    it("shows 'Unavailable' for local Vault when VaultContext status is unavailable", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      await renderDialog({
        encryptionStatus: "not-applicable",
        vaultContext: {
          adapter: null,
          status: "unavailable",
          ownerScope: "guest",
          savedDailyNoteDates: new Set(),
          markDailyNoteDate: vi.fn(),
          replaceSavedDailyNoteDates: vi.fn(),
          registerPurgeListener: () => () => undefined,
        },
      });

      expect(screen.getByText("Local Vault")).toBeInTheDocument();
      expect(screen.getByText("Unavailable")).toBeInTheDocument();
    });
  });

  describe("item counts display", () => {
    it("displays item counts from mockStore in guest mode", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });

      const guestTasks = [
        createTestTask("t-1", "Guest Task 1"),
        createTestTask("t-2", "Guest Task 2"),
        createTestTask("t-3", "Guest Task 3"),
      ];
      const guestHabits = [
        createTestHabit("h-1", "Guest Habit 1"),
        createTestHabit("h-2", "Guest Habit 2"),
      ];
      const guestEvents = [createTestEvent("e-1", "Guest Event 1")];

      vi.spyOn(mockStore, "getTasks").mockReturnValue(guestTasks);
      vi.spyOn(mockStore, "getHabits").mockReturnValue(guestHabits);
      vi.spyOn(mockStore, "getEvents").mockReturnValue(guestEvents);

      await renderDialog();

      const tasksLabel = screen.getByText("Tasks");
      const habitsLabel = screen.getByText("Habits");
      const eventsLabel = screen.getByText("Events");

      expect(tasksLabel.parentElement).toHaveTextContent("3");
      expect(habitsLabel.parentElement).toHaveTextContent("2");
      expect(eventsLabel.parentElement).toHaveTextContent("1");
    });

    it("displays item counts from queryClient in synced mode", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });

      queryClient.setQueryData(
        ["tasks"],
        [
          createTestTask("st-1", "Cloud Task 1"),
          createTestTask("st-2", "Cloud Task 2"),
        ],
      );
      queryClient.setQueryData(
        ["habits"],
        [
          createTestHabit("sh-1", "Cloud Habit 1"),
          createTestHabit("sh-2", "Cloud Habit 2"),
          createTestHabit("sh-3", "Cloud Habit 3"),
          createTestHabit("sh-4", "Cloud Habit 4"),
        ],
      );
      queryClient.setQueryData(
        ["calendar-events"],
        [
          createTestEvent("se-1", "Cloud Event 1"),
          createTestEvent("se-2", "Cloud Event 2"),
        ],
      );

      await renderDialog({ encryptionStatus: "unlocked" });

      const tasksLabel = screen.getByText("Tasks");
      const habitsLabel = screen.getByText("Habits");
      const eventsLabel = screen.getByText("Events");

      expect(tasksLabel.parentElement).toHaveTextContent("2");
      expect(habitsLabel.parentElement).toHaveTextContent("4");
      expect(eventsLabel.parentElement).toHaveTextContent("2");
    });
  });

  describe("last backup display", () => {
    it("displays 'Not backed up yet' when no backup date exists in localStorage", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      await renderDialog();

      expect(screen.getByText("Not backed up yet")).toBeInTheDocument();
    });

    it("displays formatted date and relative time when backup date exists", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      localStorage.setItem("kanso_last_backup_date", "2026-11-20T12:00:00Z");

      await renderDialog();

      expect(screen.getByText(/Nov 20, 2026/)).toBeInTheDocument();
    });
  });

  describe("sync queue status row", () => {
    it("omits Sync Queue row when authenticated, online, and 0 queued", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });
      mockUseIsOnline.mockReturnValue(true);
      mockUsePendingMutationCount.mockReturnValue(0);

      await renderDialog({ encryptionStatus: "unlocked" });

      expect(screen.queryByText("Sync Queue")).not.toBeInTheDocument();
    });

    it("omits Sync Queue row in guest mode even when offline with pending items", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      mockUseIsOnline.mockReturnValue(false);
      mockUsePendingMutationCount.mockReturnValue(2);
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      await renderDialog({ encryptionStatus: "not-applicable" });

      expect(screen.queryByText("Sync Queue")).not.toBeInTheDocument();
    });

    it("renders queued count when authenticated and offline with queued items", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });
      mockUseIsOnline.mockReturnValue(false);
      mockUsePendingMutationCount.mockReturnValue(3);

      await renderDialog({ encryptionStatus: "unlocked" });

      expect(screen.getByText("Sync Queue")).toBeInTheDocument();
      expect(screen.getByText("3 queued (offline)")).toBeInTheDocument();
    });

    it("renders offline idle label when authenticated and offline with 0 queued items", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });
      mockUseIsOnline.mockReturnValue(false);
      mockUsePendingMutationCount.mockReturnValue(0);

      await renderDialog({ encryptionStatus: "unlocked" });

      expect(screen.getByText("Sync Queue")).toBeInTheDocument();
      expect(screen.getByText("Offline (0 queued)")).toBeInTheDocument();
    });

    it("renders syncing count when authenticated and online with queued items", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: false });
      mockUseIsOnline.mockReturnValue(true);
      mockUsePendingMutationCount.mockReturnValue(2);

      await renderDialog({ encryptionStatus: "unlocked" });

      expect(screen.getByText("Sync Queue")).toBeInTheDocument();
      expect(screen.getByText("2 syncing")).toBeInTheDocument();
    });
  });

  describe("'Copy Today (.md)' click handler", () => {
    it("copies today's tasks as markdown and triggers success notification", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      const testTask = createTestTask("t-1", "Plan release");
      vi.spyOn(mockStore, "getTasks").mockReturnValue([testTask]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      await renderDialog();

      const copyButton = screen.getByRole("button", {
        name: /Copy Today \(\.md\)/i,
      });
      fireEvent.click(copyButton);

      await waitFor(() => {
        expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
      });

      const copiedText = vi.mocked(navigator.clipboard.writeText).mock
        .calls[0][0];
      expect(copiedText).toContain("Plan release");
      expect(notify.success).toHaveBeenCalledWith(
        "Copied today's tasks as Markdown",
      );
    });

    it("triggers error notification when clipboard write fails", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(
        new Error("Clipboard access denied"),
      );

      await renderDialog();

      const copyButton = screen.getByRole("button", {
        name: /Copy Today \(\.md\)/i,
      });
      fireEvent.click(copyButton);

      await waitFor(() => {
        expect(notify.error).toHaveBeenCalledWith(
          "Could not copy to clipboard",
        );
      });
    });
  });

  describe("mobile viewport layout", () => {
    it("renders successfully in mobile viewport drawer mode", async () => {
      mockUseAuth.mockReturnValue({ isGuestMode: true });
      vi.spyOn(mockStore, "getTasks").mockReturnValue([]);
      vi.spyOn(mockStore, "getHabits").mockReturnValue([]);
      vi.spyOn(mockStore, "getEvents").mockReturnValue([]);

      const originalMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("max-width: 640px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      try {
        await renderDialog();
        expect(
          screen.getByText("DATA OWNERSHIP · LOCAL-FIRST"),
        ).toBeInTheDocument();
        expect(screen.getByText("Data & Ownership")).toBeInTheDocument();
      } finally {
        window.matchMedia = originalMatchMedia;
      }
    });
  });
});
