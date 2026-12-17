import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictReviewDialog } from "@/components/sync/ConflictReviewDialog";
import { useUiStore } from "@/lib/store/uiStore";
import { conflictCopyStore } from "@/lib/sync/conflict-copies";

const {
  idbStore,
  mockAdapter,
  mockUseIsOnline,
  mockNotify,
  mockTaskMutations,
} = vi.hoisted(() => ({
  idbStore: new Map<string, unknown>(),
  mockAdapter: {
    tasks: {
      getTask: vi.fn(),
      getProject: vi.fn(),
    },
    habits: {
      listHabits: vi.fn(),
    },
    calendar: {
      getEvent: vi.fn(),
    },
  },
  mockUseIsOnline: vi.fn(() => true),
  mockNotify: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
  mockTaskMutations: {
    update: vi.fn(),
    toggle: vi.fn(),
  },
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn((key: string) => Promise.resolve(idbStore.get(key))),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => mockAdapter,
}));

vi.mock("@/lib/hooks/useIsOnline", () => ({
  useIsOnline: () => mockUseIsOnline(),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

vi.mock("@/lib/notify", () => ({
  notify: mockNotify,
}));

vi.mock("@/lib/mutations/task", () => ({
  taskMutations: mockTaskMutations,
}));

function renderDialog(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ConflictReviewDialog />
    </QueryClientProvider>,
  );
}

describe("ConflictReviewDialog", () => {
  let queryClient: QueryClient;

  beforeEach(async () => {
    vi.clearAllMocks();
    idbStore.clear();
    mockUseIsOnline.mockReturnValue(true);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    await conflictCopyStore.clear();
    useUiStore.getState().setConflictReviewOpen(true);

    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  it("renders Current (server) vs Yours (rejected) from on-demand fetch and handles unreadable fields", async () => {
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "t-1",
      displayTitle: "Draft spec",
      losingPatch: { content: "Draft final spec", description: "My notes" },
      expectedVersion: 1,
      actualVersion: 2,
    });

    mockAdapter.tasks.getTask.mockResolvedValueOnce({
      id: "t-1",
      content: null,
      description: "Server notes",
      priority: 3,
      version: 2,
      unreadable: ["content"],
    });

    renderDialog(queryClient);

    expect(await screen.findByText("Can't be read")).toBeInTheDocument();
    expect(screen.getAllByText("Draft final spec").length).toBeGreaterThan(0);
    expect(screen.getByText("Server notes")).toBeInTheDocument();
    expect(screen.getByText("My notes")).toBeInTheDocument();
    // Unchanged priority field must not be rendered
    expect(screen.queryByText("Priority")).not.toBeInTheDocument();
  });

  it("disables Apply mine while offline while keeping Copy text and Discard enabled", async () => {
    mockUseIsOnline.mockReturnValue(false);
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "t-1",
      displayTitle: "Task",
      losingPatch: { content: "Offline edit" },
      expectedVersion: 1,
      actualVersion: 2,
    });
    mockAdapter.tasks.getTask.mockResolvedValueOnce({
      id: "t-1",
      content: "Server edit",
      version: 2,
    });

    renderDialog(queryClient);

    await screen.findAllByText("Server edit");
    expect(
      screen.getByText(/Offline — reconnect to apply your version/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply mine/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Copy text/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "Offline edit",
      );
      expect(mockNotify.success).toHaveBeenCalledWith("Copied to clipboard");
    });

    fireEvent.click(screen.getByRole("button", { name: /Discard/i }));
    await waitFor(() => {
      expect(conflictCopyStore.getSnapshot()).toHaveLength(0);
    });
  });

  it("shows deleted-remotely state and disables Apply mine when server record is null", async () => {
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "t-1",
      displayTitle: "Deleted task",
      losingPatch: { content: "My edit" },
      expectedVersion: 1,
      actualVersion: 2,
    });
    mockAdapter.tasks.getTask.mockResolvedValueOnce(null);

    renderDialog(queryClient);

    expect(
      await screen.findByText("This item was deleted on another device"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply mine/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Copy text/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Discard/i })).toBeEnabled();
  });

  it("shows retryable error state on fetch failure and applies changes on Apply mine", async () => {
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "t-1",
      displayTitle: "Retry task",
      losingPatch: { content: "My edit" },
      expectedVersion: 1,
      actualVersion: 2,
    });
    mockAdapter.tasks.getTask
      .mockRejectedValueOnce(new Error("Connection reset"))
      .mockResolvedValueOnce({
        id: "t-1",
        content: "Server edit",
        version: 2,
      });
    mockTaskMutations.update.mockResolvedValueOnce({
      id: "t-1",
      content: "My edit",
      version: 3,
    });

    renderDialog(queryClient);

    expect(await screen.findByText("Connection reset")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));

    expect((await screen.findAllByText("Server edit")).length).toBeGreaterThan(
      0,
    );

    fireEvent.click(screen.getByRole("button", { name: /Apply mine/i }));
    await waitFor(() => {
      expect(mockTaskMutations.update).toHaveBeenCalledWith({
        id: "t-1",
        content: "My edit",
        expectedVersion: 2,
      });
      expect(conflictCopyStore.getSnapshot()).toHaveLength(0);
      expect(mockNotify.success).toHaveBeenCalledWith("Applied your changes");
    });
  });
});
