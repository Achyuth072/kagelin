import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthPage } from "@/components/auth/AuthPage";
import { useAuth } from "@/components/AuthProvider";

const mockHydrate = vi.fn().mockResolvedValue(undefined);
const mockClear = vi.fn().mockResolvedValue(undefined);
const mockClearLastSessionUserId = vi.fn();
const mockUseParkedQueueSummary = vi.fn(() => ({
  count: 0,
  parkedAt: null as number | null,
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/auth/Turnstile", () => ({
  Turnstile: () => <div data-testid="turnstile-widget" />,
}));

vi.mock("@/lib/sync/parked-queue", () => ({
  parkedQueueStore: {
    hydrate: () => mockHydrate(),
    clear: () => mockClear(),
  },
  useParkedQueueSummary: () => mockUseParkedQueueSummary(),
  clearLastSessionUserId: () => mockClearLastSessionUserId(),
}));

function mockAuth(overrides: Partial<ReturnType<typeof useAuth>> = {}) {
  vi.mocked(useAuth).mockReturnValue({
    user: null,
    session: null,
    loading: false,
    isGuestMode: false,
    offlineSessionUnverified: false,
    recheckSession: vi.fn().mockResolvedValue(undefined),
    signInWithOAuth: vi.fn(),
    signInWithMagicLink: vi.fn().mockResolvedValue({ error: null }),
    signUpWithPassword: vi.fn().mockResolvedValue({ error: null }),
    signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
    resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
    updatePassword: vi.fn().mockResolvedValue({ error: null }),
    signInAsGuest: vi.fn(),
    signOut: vi.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useAuth>);
}

describe("AuthPage parked-queue and offline notices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth();
    mockUseParkedQueueSummary.mockReturnValue({ count: 0, parkedAt: null });
  });

  it("hydrates parkedQueueStore on mount when signed out and hides banner when count is 0", () => {
    render(<AuthPage initialMode="sign-in" />);

    expect(mockHydrate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/unsynced offline/i)).not.toBeInTheDocument();
  });

  it("renders singular parked-queue banner when 1 change is parked", () => {
    mockUseParkedQueueSummary.mockReturnValue({
      count: 1,
      parkedAt: Date.now(),
    });

    render(<AuthPage initialMode="sign-in" />);

    expect(
      screen.getByText(
        "You have 1 unsynced offline change. Sign back in to sync them.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
  });

  it("renders plural parked-queue banner and clears parked queue + last user id on Discard", async () => {
    mockUseParkedQueueSummary.mockReturnValue({
      count: 3,
      parkedAt: Date.now(),
    });

    render(<AuthPage initialMode="sign-in" />);

    expect(
      screen.getByText(
        "You have 3 unsynced offline changes. Sign back in to sync them.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    await waitFor(() => {
      expect(mockClear).toHaveBeenCalledTimes(1);
      expect(mockClearLastSessionUserId).toHaveBeenCalledTimes(1);
    });
  });

  it("renders offline-recheck notice with Try again button when offlineSessionUnverified is true without purging", async () => {
    const recheckSession = vi.fn().mockResolvedValue(undefined);
    mockAuth({
      offlineSessionUnverified: true,
      recheckSession,
    });

    render(<AuthPage initialMode="sign-in" />);

    expect(
      screen.getByText(
        "You're offline. Kagelin will verify your session when you're back online.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(recheckSession).toHaveBeenCalledTimes(1);
    });
    expect(mockClear).not.toHaveBeenCalled();
  });
});
