import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SyncIndicator } from "@/components/ui/SyncIndicator";
import { useUiStore } from "@/lib/store/uiStore";

const mockUseAuth = vi.fn();
const mockUseIsOnline = vi.fn();
const mockUsePendingMutationCount = vi.fn();
const mockUseConflictCopies = vi.fn();

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/lib/hooks/useIsOnline", () => ({
  useIsOnline: () => mockUseIsOnline(),
}));

vi.mock("@/lib/hooks/usePendingMutationCount", () => ({
  usePendingMutationCount: () => mockUsePendingMutationCount(),
}));

vi.mock("@/lib/sync/conflict-copies", () => ({
  useConflictCopies: () => mockUseConflictCopies(),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

describe("SyncIndicator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState({ isConflictReviewOpen: false });
    mockUseAuth.mockReturnValue({ isGuestMode: false, loading: false });
    mockUseIsOnline.mockReturnValue(true);
    mockUsePendingMutationCount.mockReturnValue(0);
    mockUseConflictCopies.mockReturnValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("never renders in Guest mode even when offline with queued mutations and conflicts", () => {
    mockUseAuth.mockReturnValue({ isGuestMode: true, loading: false });
    mockUseIsOnline.mockReturnValue(false);
    mockUsePendingMutationCount.mockReturnValue(3);
    mockUseConflictCopies.mockReturnValue([{ key: "task:1" }]);

    const { container } = render(<SyncIndicator />);
    expect(container).toBeEmptyDOMElement();
  });

  it("never renders while auth is loading", () => {
    mockUseAuth.mockReturnValue({ isGuestMode: false, loading: true });
    mockUseIsOnline.mockReturnValue(false);
    mockUsePendingMutationCount.mockReturnValue(2);

    const { container } = render(<SyncIndicator />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when online, idle, and conflict-free", () => {
    const { container } = render(<SyncIndicator />);
    expect(container).toBeEmptyDOMElement();
  });

  it("prioritizes conflicts over offline and queued mutations and opens Conflict Review on click", () => {
    mockUseIsOnline.mockReturnValue(false);
    mockUsePendingMutationCount.mockReturnValue(4);
    mockUseConflictCopies.mockReturnValue([
      { key: "task:1" },
      { key: "habit:2" },
    ]);

    render(<SyncIndicator />);

    const button = screen.getByRole("button", { name: "Review 2 conflicts" });
    expect(button).toBeInTheDocument();

    fireEvent.click(button);
    expect(useUiStore.getState().isConflictReviewOpen).toBe(true);
  });

  it("shows singular conflict label for 1 conflict", () => {
    mockUseConflictCopies.mockReturnValue([{ key: "task:1" }]);

    render(<SyncIndicator />);

    expect(
      screen.getByRole("button", { name: "Review 1 conflict" }),
    ).toBeInTheDocument();
  });

  it("renders nothing when offline with no queued mutations or conflicts (covered by OfflineIndicator)", () => {
    mockUseIsOnline.mockReturnValue(false);

    const { container } = render(<SyncIndicator />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows Offline with queued count and pluralized popover copy when offline with pending mutations", () => {
    mockUseIsOnline.mockReturnValue(false);
    mockUsePendingMutationCount.mockReturnValue(3);

    render(<SyncIndicator />);

    const button = screen.getByRole("button", { name: "Offline · 3 queued" });
    expect(button).toBeInTheDocument();

    fireEvent.click(button);
    expect(
      screen.getByText(
        "3 changes are saved on this device and will sync automatically when you reconnect.",
      ),
    ).toBeInTheDocument();
  });

  it("uses singular popover copy when offline with 1 pending mutation", () => {
    mockUseIsOnline.mockReturnValue(false);
    mockUsePendingMutationCount.mockReturnValue(1);

    render(<SyncIndicator />);

    fireEvent.click(screen.getByRole("button", { name: "Offline · 1 queued" }));
    expect(
      screen.getByText(
        "1 change is saved on this device and will sync automatically when you reconnect.",
      ),
    ).toBeInTheDocument();
  });

  it("stays hidden during fast online saves and shows Syncing only after 1500ms", () => {
    vi.useFakeTimers();
    mockUseIsOnline.mockReturnValue(true);
    mockUsePendingMutationCount.mockReturnValue(2);

    const { container } = render(<SyncIndicator />);

    expect(container).toBeEmptyDOMElement();

    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(container).toBeEmptyDOMElement();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    const button = screen.getByRole("button", { name: "Syncing · 2 queued" });
    expect(button).toBeInTheDocument();

    fireEvent.click(button);
    expect(
      screen.getByText("2 changes are syncing in the background."),
    ).toBeInTheDocument();
  });
});
