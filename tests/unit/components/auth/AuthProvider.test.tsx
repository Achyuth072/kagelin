import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AuthProvider, useAuth } from "@/components/AuthProvider";
import { createClient } from "@/lib/supabase/client";
import { purgeDeviceContent } from "@/lib/crypto/purge";
import {
  LAST_SESSION_USER_ID_KEY,
  parkAndPurgeOnExpiredSession,
} from "@/lib/sync/parked-queue";
import {
  TELEMETRY_CONSENT_KEY,
  TELEMETRY_DEVICE_ID_KEY,
  TELEMETRY_FIRST_ACTION_KEY,
  markFirstAction,
  resetTelemetryConsentCache,
  setTelemetryConsent,
} from "@/lib/telemetry/store";
import type { Session, User, UserIdentity } from "@supabase/supabase-js";

vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/crypto/purge", () => ({
  purgeDeviceContent: vi.fn().mockResolvedValue(undefined),
  notifyVaultPurgeListeners: vi.fn(),
}));

vi.mock("@/lib/sync/parked-queue", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/sync/parked-queue")
  >("@/lib/sync/parked-queue");
  return {
    ...actual,
    parkAndPurgeOnExpiredSession: vi.fn().mockResolvedValue(undefined),
    restoreParkedQueue: vi.fn().mockResolvedValue(false),
  };
});

// AuthProvider is always nested inside a QueryClientProvider in production
// (see app/layout.tsx) — signOut() reaches it via useQueryClient().
function withQueryClient(children: React.ReactNode) {
  const queryClient = new QueryClient();
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const mockUser = { id: "real-user-id", email: "real@user.com" } as User;
const mockSession = { user: mockUser } as Session;

function mockSupabase(session: Session | null) {
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session } }),
      // Real Supabase fires INITIAL_SESSION right after subscribing.
      onAuthStateChange: vi.fn((callback) => {
        queueMicrotask(() => callback("INITIAL_SESSION", session));
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signInWithOAuth: vi.fn(),
      signInWithOtp: vi.fn().mockResolvedValue({ error: null }),
      signUp: vi.fn().mockResolvedValue({ error: null }),
      signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      reauthenticate: vi.fn().mockResolvedValue({ error: null }),
      linkIdentity: vi.fn().mockResolvedValue({ error: null }),
      unlinkIdentity: vi.fn().mockResolvedValue({ error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session } }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
  };
}

describe("AuthProvider", () => {
  beforeEach(() => {
    localStorage.clear();
    resetTelemetryConsentCache();
    document.cookie = "kanso_guest_mode=; path=/; max-age=0";
  });

  it("lets a real Supabase session override a stale guest flag", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    document.cookie = "kanso_guest_mode=true; path=/";
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(mockSession) as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={true}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => {
      expect(result.current.isGuestMode).toBe(false);
    });

    expect(result.current.user?.id).toBe("real-user-id");
    expect(localStorage.getItem("kanso_guest_mode")).toBeNull();
    expect(document.cookie).not.toContain("kanso_guest_mode=true");
  });

  it("stays in guest mode when there is no real session, including after the INITIAL_SESSION event fires", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(null) as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={true}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.isGuestMode).toBe(true);
    expect(result.current.user?.id).toBe("guest");

    // The queued INITIAL_SESSION(null) event must not stomp guest mode.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(result.current.isGuestMode).toBe(true);
    expect(result.current.user?.id).toBe("guest");
  });

  it("syncs initialIsGuest into localStorage when localStorage is empty", async () => {
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(null) as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={true}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.isGuestMode).toBe(true);
    expect(localStorage.getItem("kanso_guest_mode")).toBe("true");
  });

  it("does not re-enter guest mode on SIGNED_OUT when mounted with initialIsGuest={true}", async () => {
    let authCallback:
      ((event: string, session: Session | null) => void) | null = null;
    const supabase = mockSupabase(null);
    supabase.auth.onAuthStateChange = vi.fn((callback) => {
      authCallback = callback;
      queueMicrotask(() => callback("INITIAL_SESSION", null));
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={true}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => {
      expect(result.current.isGuestMode).toBe(true);
    });

    authCallback!("SIGNED_IN", mockSession);
    await waitFor(() => {
      expect(result.current.isGuestMode).toBe(false);
      expect(result.current.user?.id).toBe("real-user-id");
    });

    authCallback!("SIGNED_OUT", null);
    await waitFor(() => {
      expect(result.current.user).toBeNull();
    });
    expect(result.current.isGuestMode).toBe(false);
    expect(localStorage.getItem("kanso_guest_mode")).toBeNull();
  });

  it("passes the given Provider straight through to supabase.auth.signInWithOAuth, redirect included", async () => {
    const supabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.signInWithOAuth("gitlab");

    expect(supabase.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "gitlab",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  });

  it("passes email, captcha token and the callback redirect through to supabase.auth.signInWithOtp", async () => {
    const supabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.signInWithMagicLink(
      "real@user.com",
      "captcha-token-abc",
    );

    expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "real@user.com",
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        captchaToken: "captcha-token-abc",
      },
    });
  });

  it("passes email, password, captcha token and the email-confirmed redirect through to supabase.auth.signUp (Finding 3: no auto sign-in after signup confirmation)", async () => {
    const supabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.signUpWithPassword(
      "new@user.com",
      "hunter22",
      "captcha-token-abc",
    );

    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      email: "new@user.com",
      password: "hunter22",
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/email-confirmed")}`,
        captchaToken: "captcha-token-abc",
      },
    });
  });

  it("passes email, password and captcha token through to supabase.auth.signInWithPassword", async () => {
    const supabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.signInWithPassword(
      "real@user.com",
      "hunter22",
      "captcha-token-abc",
    );

    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "real@user.com",
      password: "hunter22",
      options: { captchaToken: "captcha-token-abc" },
    });
  });

  it("passes email, captcha token and the update-password redirect through to supabase.auth.resetPasswordForEmail", async () => {
    const supabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.resetPasswordForEmail(
      "real@user.com",
      "captcha-token-abc",
    );

    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
      "real@user.com",
      {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/update-password")}`,
        captchaToken: "captcha-token-abc",
      },
    );
  });

  it("passes the new password through to supabase.auth.updateUser", async () => {
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.updatePassword("new-hunter22");

    expect(supabase.auth.updateUser).toHaveBeenCalledWith({
      password: "new-hunter22",
    });
  });

  it("passes a reauthentication nonce through to supabase.auth.updateUser when provided", async () => {
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.updatePassword("new-hunter22", "123456");

    expect(supabase.auth.updateUser).toHaveBeenCalledWith({
      password: "new-hunter22",
      nonce: "123456",
    });
  });

  it("calls supabase.auth.reauthenticate() to send a verification code", async () => {
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.reauthenticate();

    expect(supabase.auth.reauthenticate).toHaveBeenCalledTimes(1);
  });

  it("signs out a guest by clearing the local flag, without calling Supabase", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    const supabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={true}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.isGuestMode).toBe(true));

    await result.current.signOut();

    await waitFor(() => expect(result.current.isGuestMode).toBe(false));
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem("kanso_guest_mode")).toBeNull();
    // Guest data is the user's only copy — must never be purged.
    expect(purgeDeviceContent).not.toHaveBeenCalled();
  });

  it("signs out a registered user via Supabase, not the guest-flag path, and purges the device's content", async () => {
    markFirstAction();
    setTelemetryConsent("granted");
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));

    await result.current.signOut();

    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
    expect(purgeDeviceContent).toHaveBeenCalledTimes(1);
    expect(purgeDeviceContent).toHaveBeenCalledWith(expect.anything(), {
      userId: "real-user-id",
      vaultPurgeMode: "memory-only",
    });
    expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBeNull();
    expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeNull();
    expect(localStorage.getItem(TELEMETRY_FIRST_ACTION_KEY)).toBeNull();
  });

  it("captures userId before auth.signOut clears the user and forwards delete-opfs when requested", async () => {
    let authCb: ((event: string, session: Session | null) => void) | null =
      null;
    const supabase = mockSupabase(mockSession);
    supabase.auth.onAuthStateChange = vi.fn((cb) => {
      authCb = cb;
      queueMicrotask(() => cb("INITIAL_SESSION", mockSession));
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    supabase.auth.signOut = vi.fn(async () => {
      authCb?.("SIGNED_OUT", null);
      return { error: null };
    });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));

    await result.current.signOut({ vaultPurgeMode: "delete-opfs" });

    expect(purgeDeviceContent).toHaveBeenCalledWith(expect.anything(), {
      userId: "real-user-id",
      vaultPurgeMode: "delete-opfs",
    });
  });

  it("forwards vaultPurgeMode on signOutAllDevices success and never purges on error", async () => {
    const supabase = mockSupabase(mockSession);
    supabase.auth.signOut = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: "Network error" } })
      .mockResolvedValueOnce({ error: null });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));

    const failed = await result.current.signOutAllDevices({
      vaultPurgeMode: "delete-opfs",
    });
    expect(failed.error?.message).toBe("Network error");
    expect(purgeDeviceContent).not.toHaveBeenCalled();

    const succeeded = await result.current.signOutAllDevices({
      vaultPurgeMode: "delete-opfs",
    });
    expect(succeeded.error).toBeNull();
    expect(purgeDeviceContent).toHaveBeenCalledWith(expect.anything(), {
      userId: "real-user-id",
      vaultPurgeMode: "delete-opfs",
    });
  });

  it("resets telemetry consent on guest sign-out and signOutAllDevices", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    markFirstAction();
    setTelemetryConsent("denied");
    const guestSupabase = mockSupabase(null);
    vi.mocked(createClient).mockReturnValue(
      guestSupabase as unknown as ReturnType<typeof createClient>,
    );

    const guestHook = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={true}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() =>
      expect(guestHook.result.current.isGuestMode).toBe(true),
    );
    await guestHook.result.current.signOut();

    expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBeNull();
    expect(localStorage.getItem(TELEMETRY_FIRST_ACTION_KEY)).toBeNull();

    markFirstAction();
    setTelemetryConsent("granted");
    const realSupabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      realSupabase as unknown as ReturnType<typeof createClient>,
    );

    const realHook = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() =>
      expect(realHook.result.current.user?.id).toBe("real-user-id"),
    );
    await realHook.result.current.signOutAllDevices();

    expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBeNull();
    expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeNull();
    expect(localStorage.getItem(TELEMETRY_FIRST_ACTION_KEY)).toBeNull();
  });

  it("forces the account picker for google and github", async () => {
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.linkIdentity("github");

    expect(supabase.auth.linkIdentity).toHaveBeenCalledWith({
      provider: "github",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/settings?tab=account&connecting=github")}`,
        queryParams: { prompt: "select_account" },
      },
    });

    await result.current.linkIdentity("google");

    expect(supabase.auth.linkIdentity).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/settings?tab=account&connecting=google")}`,
        queryParams: { prompt: "select_account" },
      },
    });
  });

  it("does not force an account picker for gitlab", async () => {
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.linkIdentity("gitlab");

    expect(supabase.auth.linkIdentity).toHaveBeenCalledWith({
      provider: "gitlab",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/settings?tab=account&connecting=gitlab")}`,
      },
    });
  });

  it("passes identity to supabase.auth.unlinkIdentity", async () => {
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    const identity = {
      identity_id: "id-123",
      id: "id-123",
      user_id: "real-user-id",
      provider: "github",
    };
    await result.current.unlinkIdentity(identity);

    expect(supabase.auth.unlinkIdentity).toHaveBeenCalledWith(identity);
  });

  it("refreshes the session after unlinking so the removed provider stops showing as connected (Finding 6)", async () => {
    const emailIdentity = {
      identity_id: "email-1",
      id: "email-1",
      user_id: "real-user-id",
      provider: "email",
    } as UserIdentity;
    const githubIdentity = {
      identity_id: "github-1",
      id: "github-1",
      user_id: "real-user-id",
      provider: "github",
    } as UserIdentity;

    const linkedSession = {
      user: { ...mockUser, identities: [emailIdentity, githubIdentity] },
    } as Session;
    const supabase = mockSupabase(linkedSession);
    // getSession keeps serving the cached pre-unlink snapshot, which is what
    // makes it the wrong call to refresh from.
    supabase.auth.refreshSession = vi.fn().mockResolvedValue({
      data: {
        session: { user: { ...mockUser, identities: [emailIdentity] } },
      },
    });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await result.current.unlinkIdentity(githubIdentity);

    expect(supabase.auth.refreshSession).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(result.current.user?.identities?.map((i) => i.provider)).toEqual([
        "email",
      ]),
    );
  });

  it("calls parkAndPurgeOnExpiredSession on passive SIGNED_OUT, not on explicit signOut", async () => {
    let authCb: ((event: string, session: Session | null) => void) | null =
      null;
    const supabase = mockSupabase(mockSession);
    supabase.auth.onAuthStateChange = vi.fn((cb) => {
      authCb = cb;
      queueMicrotask(() => cb("INITIAL_SESSION", mockSession));
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));

    // Passive SIGNED_OUT triggers parkAndPurgeOnExpiredSession
    authCb!("SIGNED_OUT", null);
    await waitFor(() =>
      expect(parkAndPurgeOnExpiredSession).toHaveBeenCalledTimes(1),
    );
  });

  it("does not call parkAndPurgeOnExpiredSession when signOut triggers SIGNED_OUT", async () => {
    let authCb: ((event: string, session: Session | null) => void) | null =
      null;
    const supabase = mockSupabase(mockSession);
    supabase.auth.onAuthStateChange = vi.fn((cb) => {
      authCb = cb;
      queueMicrotask(() => cb("INITIAL_SESSION", mockSession));
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    supabase.auth.signOut = vi.fn(async () => {
      authCb?.("SIGNED_OUT", null);
      return { error: null };
    });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));

    await result.current.signOut();

    expect(purgeDeviceContent).toHaveBeenCalledTimes(1);
    expect(parkAndPurgeOnExpiredSession).not.toHaveBeenCalled();
  });

  it("purges before setting user when switching accounts across reload", async () => {
    localStorage.setItem(LAST_SESSION_USER_ID_KEY, "previous-user-id");
    const supabase = mockSupabase(mockSession);
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));
    expect(purgeDeviceContent).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LAST_SESSION_USER_ID_KEY)).toBe("real-user-id");
  });

  it("exposes offlineSessionUnverified on offline getSession failure and rechecks on online", async () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, "onLine", {
      value: false,
      configurable: true,
    });

    const supabase = mockSupabase(null);
    supabase.auth.getSession = vi
      .fn()
      .mockResolvedValueOnce({
        data: { session: null },
        error: new Error("Failed to fetch"),
      })
      .mockResolvedValueOnce({
        data: { session: mockSession },
        error: null,
      });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.offlineSessionUnverified).toBe(true);
    expect(purgeDeviceContent).not.toHaveBeenCalled();

    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
    });
    window.dispatchEvent(new Event("online"));

    await waitFor(() => expect(result.current.user?.id).toBe("real-user-id"));
    expect(result.current.offlineSessionUnverified).toBe(false);

    Object.defineProperty(navigator, "onLine", {
      value: originalOnLine,
      configurable: true,
    });
  });

  it("parks and purges when offline boot reconnects online to an expired session", async () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, "onLine", {
      value: false,
      configurable: true,
    });

    const supabase = mockSupabase(null);
    supabase.auth.getSession = vi
      .fn()
      .mockResolvedValueOnce({
        data: { session: null },
        error: new Error("Failed to fetch"),
      })
      .mockResolvedValueOnce({
        data: { session: null },
        error: null,
      });
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.offlineSessionUnverified).toBe(true);
    expect(parkAndPurgeOnExpiredSession).not.toHaveBeenCalled();

    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
    });
    window.dispatchEvent(new Event("online"));

    await waitFor(() =>
      expect(parkAndPurgeOnExpiredSession).toHaveBeenCalledTimes(1),
    );
    expect(result.current.offlineSessionUnverified).toBe(false);

    Object.defineProperty(navigator, "onLine", {
      value: originalOnLine,
      configurable: true,
    });
  });

  it("unblocks returning guests immediately without waiting on getSession(), while still letting a real session override", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    let resolveSession: (value: {
      data: { session: Session | null };
    }) => void = () => {};
    const supabase = mockSupabase(null);
    supabase.auth.getSession = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        }),
    );
    vi.mocked(createClient).mockReturnValue(
      supabase as unknown as ReturnType<typeof createClient>,
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <AuthProvider initialIsGuest={false}>{children}</AuthProvider>,
        ),
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.isGuestMode).toBe(true);
    expect(result.current.user?.id).toBe("guest");

    resolveSession({ data: { session: mockSession } });

    await waitFor(() => {
      expect(result.current.isGuestMode).toBe(false);
    });
    expect(result.current.user?.id).toBe("real-user-id");
  });
});
