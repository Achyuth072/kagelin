"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { useIsRestoring, useQueryClient } from "@tanstack/react-query";
import {
  getStartupSession,
  setMutationNetworkMode,
} from "@/components/QueryProvider";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { getDataAdapter, isSelfHostedMode } from "@/lib/data";
import type { PasswordReauth } from "@/lib/data/types";
import { EMAIL_CONFIRMED_PATH } from "@/lib/auth/auth-routes";
import { sanitizeNextPath } from "@/lib/auth/safe-redirect";
import {
  notifyVaultPurgeListeners,
  purgeDeviceContent,
  type VaultPurgeMode,
} from "@/lib/crypto/purge";
import {
  clearDailyDatesCache,
  getVaultOwnerScope,
} from "@/lib/vault/daily-dates-cache";
import { removeOpfsVault } from "@/lib/vault/opfs-adapter";
import { conflictCopyStore } from "@/lib/sync/conflict-copies";
import {
  getLastSessionUserId,
  parkAndPurgeOnExpiredSession,
  restoreAndResumeParkedQueue,
  setLastSessionUserId,
} from "@/lib/sync/parked-queue";
import { migrationIntent } from "@/lib/migration/intent";
import { clearTelemetryQueue } from "@/lib/telemetry/client";
import { resetTelemetryConsent } from "@/lib/telemetry/store";
import { useUiStore } from "@/lib/store/uiStore";
import type { OAuthProviderId } from "@/lib/auth/providers";
import type {
  User,
  Session,
  AuthError,
  UserIdentity,
} from "@supabase/supabase-js";

type SignOutOptions = {
  vaultPurgeMode?: VaultPurgeMode;
};

type AuthContextType = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isGuestMode: boolean;
  offlineSessionUnverified: boolean;
  recheckSession: () => Promise<void>;
  signInWithOAuth: (provider: OAuthProviderId) => Promise<void>;
  signInWithMagicLink: (
    email: string,
    captchaToken: string,
  ) => Promise<{ error: AuthError | null }>;
  signUpWithPassword: (
    email: string,
    password: string,
    captchaToken: string,
  ) => Promise<{ error: AuthError | null }>;
  resendSignupConfirmation: (
    email: string,
    captchaToken?: string,
  ) => Promise<{ error: AuthError | null }>;
  signInWithPassword: (
    email: string,
    password: string,
    captchaToken: string,
  ) => Promise<{ error: AuthError | null }>;
  resetPasswordForEmail: (
    email: string,
    captchaToken: string,
  ) => Promise<{ error: AuthError | null }>;
  updatePassword: (
    password: string,
    reauth?: string | PasswordReauth,
  ) => Promise<{ error: AuthError | null }>;
  reauthenticate: () => Promise<{ error: AuthError | null }>;
  linkIdentity: (
    provider: OAuthProviderId,
  ) => Promise<{ error: AuthError | null }>;
  unlinkIdentity: (
    identity: UserIdentity,
  ) => Promise<{ error: AuthError | null }>;
  signInAsGuest: () => void;
  signOut: (options?: SignOutOptions) => Promise<void>;
  signOutAllDevices: (
    options?: SignOutOptions,
  ) => Promise<{ error: AuthError | null }>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function setGuestFlag() {
  localStorage.setItem("kanso_guest_mode", "true");
  document.cookie =
    "kanso_guest_mode=true; path=/; max-age=31536000; SameSite=Lax";
}

function clearGuestFlag() {
  localStorage.removeItem("kanso_guest_mode");
  document.cookie = "kanso_guest_mode=; path=/; max-age=0";
}

function hasGuestFlag() {
  return localStorage.getItem("kanso_guest_mode") === "true";
}

function makeGuestUser(): User {
  return {
    id: "guest",
    email: "guest@demo.kanso",
    app_metadata: {},
    user_metadata: { display_name: "Guest User" },
    aud: "authenticated",
    created_at: new Date().toISOString(),
  } as User;
}

export function AuthProvider({
  children,
  initialIsGuest = false,
}: {
  children: React.ReactNode;
  // Mirrors the server-side `kanso_guest_mode` cookie so first render matches SSR output (avoids a hydration error).
  initialIsGuest?: boolean;
}) {
  const [isGuestMode, setIsGuestMode] = useState<boolean>(initialIsGuest);
  const [user, setUser] = useState<User | null>(() =>
    initialIsGuest ? makeGuestUser() : null,
  );
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(!isGuestMode);
  const [offlineSessionUnverified, setOfflineSessionUnverified] =
    useState(false);
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  const lastRealUserIdRef = useRef<string | null>(null);
  const explicitSignOutRef = useRef(false);

  useEffect(() => {
    setMutationNetworkMode(queryClient, isGuestMode);
  }, [queryClient, isGuestMode]);

  const checkSessionRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let cancelled = false;

    // A real session always wins — a stale guest flag must not shadow it.
    const applyRealSession = async (s: Session) => {
      setOfflineSessionUnverified(false);
      const prevUserId = lastRealUserIdRef.current ?? getLastSessionUserId();
      if (prevUserId && prevUserId !== s.user.id) {
        try {
          await purgeDeviceContent(queryClient);
        } catch (err) {
          void recordDiagnosticError(err);
        }
        resetTelemetryConsent();
        clearTelemetryQueue();
        useUiStore.getState().clearDayClosed();
      }
      if (cancelled) return;
      setLastSessionUserId(s.user.id);
      lastRealUserIdRef.current = s.user.id;
      // Record intent before clearing the flag so migration binds to this account.
      if (hasGuestFlag()) migrationIntent.record(s.user.id);
      clearGuestFlag();
      setSession(s);
      setUser(s.user);
      setIsGuestMode(false);
      void conflictCopyStore.hydrate();
    };

    const applyNoRealSession = ({
      allowInitialGuest = false,
      isStartup = false,
    }: { allowInitialGuest?: boolean; isStartup?: boolean } = {}) => {
      setOfflineSessionUnverified(false);
      if ((allowInitialGuest && initialIsGuest) || hasGuestFlag()) {
        setGuestFlag();
        setUser(makeGuestUser());
        setIsGuestMode(true);
      } else {
        // Startup unauthenticated park-or-purge is owned by QueryProvider.onSuccess after IDB restore settles.
        if (!isStartup && !explicitSignOutRef.current) {
          parkAndPurgeOnExpiredSession(queryClient).catch((err) =>
            recordDiagnosticError(err),
          );
        }
        if (lastRealUserIdRef.current) {
          resetTelemetryConsent();
          clearTelemetryQueue();
          useUiStore.getState().clearDayClosed();
        }
        lastRealUserIdRef.current = null;
        clearGuestFlag();
        setSession(null);
        setUser(null);
        setIsGuestMode(false);
      }
    };

    const auth = getDataAdapter().auth;

    const checkSession = async ({ isStartup = true } = {}) => {
      const startedAsGuest = isStartup && (initialIsGuest || hasGuestFlag());
      if (startedAsGuest) {
        setGuestFlag();
        setUser(makeGuestUser());
        setIsGuestMode(true);
        setLoading(false);
      }
      try {
        const currentSession = isStartup
          ? await getStartupSession(queryClient)
          : await auth.getSession();
        if (cancelled) return;
        if (currentSession) {
          await applyRealSession(currentSession as unknown as Session);
        } else if (!startedAsGuest) {
          applyNoRealSession({ allowInitialGuest: true, isStartup });
        }
      } catch (err) {
        if (cancelled) return;
        if (startedAsGuest) return;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setOfflineSessionUnverified(true);
        } else {
          void recordDiagnosticError(err);
          applyNoRealSession({ allowInitialGuest: true, isStartup });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    checkSessionRef.current = () => checkSession({ isStartup: false });
    void checkSession({ isStartup: true });

    const handleOnline = () => {
      void checkSession({ isStartup: false });
    };
    window.addEventListener("online", handleOnline);

    const unsubscribe = auth.onAuthStateChange((event, currentSession) => {
      // getSession() above already resolved this snapshot.
      if (event === "INITIAL_SESSION") return;

      if (currentSession) {
        void applyRealSession(currentSession as unknown as Session).then(() => {
          if (!cancelled) setLoading(false);
        });
      } else {
        applyNoRealSession();
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      unsubscribe();
    };
  }, [queryClient, initialIsGuest]);

  useEffect(() => {
    if (!isSelfHostedMode() || !user || isGuestMode || isRestoring) return;
    let cancelled = false;
    void restoreAndResumeParkedQueue(queryClient, user.id, {
      isCancelled: () => cancelled,
    });
    return () => {
      cancelled = true;
    };
  }, [queryClient, user, isGuestMode, isRestoring]);

  const recheckSession = useCallback(async () => {
    await checkSessionRef.current?.();
  }, []);

  const getCallbackUrl = () => {
    if (typeof window === "undefined") return "/auth/callback";
    const searchParams = new URLSearchParams(window.location.search);
    const redirectParam = searchParams.get("redirect");
    const safeRedirect = redirectParam ? sanitizeNextPath(redirectParam) : null;
    return safeRedirect && safeRedirect !== "/"
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeRedirect)}`
      : `${window.location.origin}/auth/callback`;
  };

  const signInWithOAuth = useCallback(async (provider: OAuthProviderId) => {
    await getDataAdapter().auth.signInWithOAuth?.(provider, getCallbackUrl());
  }, []);

  const signInWithMagicLink = useCallback(
    async (email: string, captchaToken: string) => {
      const res = await getDataAdapter().auth.signInWithMagicLink?.(email, {
        emailRedirectTo: getCallbackUrl(),
        captchaToken,
      });
      return { error: (res?.error as AuthError | null) ?? null };
    },
    [],
  );

  const signUpWithPassword = useCallback(
    async (email: string, password: string, captchaToken: string) => {
      const { error } = await getDataAdapter().auth.signUpWithPassword(
        email,
        password,
        {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(EMAIL_CONFIRMED_PATH)}`,
          captchaToken,
        },
      );
      return { error: error as AuthError | null };
    },
    [],
  );

  const resendSignupConfirmation = useCallback(
    async (email: string, captchaToken?: string) => {
      const res = await getDataAdapter().auth.resendSignupConfirmation?.(
        email,
        {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(EMAIL_CONFIRMED_PATH)}`,
          ...(captchaToken ? { captchaToken } : {}),
        },
      );
      return { error: (res?.error as AuthError | null) ?? null };
    },
    [],
  );

  const signInWithPassword = useCallback(
    async (email: string, password: string, captchaToken: string) => {
      const { error } = await getDataAdapter().auth.signInWithPassword(
        email,
        password,
        captchaToken,
      );
      return { error: error as AuthError | null };
    },
    [],
  );

  const resetPasswordForEmail = useCallback(
    async (email: string, captchaToken: string) => {
      // Routes through the callback's existing `next` handling — no separate recovery-detection logic needed there.
      const res = await getDataAdapter().auth.resetPasswordForEmail?.(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/update-password")}`,
        captchaToken,
      });
      return { error: (res?.error as AuthError | null) ?? null };
    },
    [],
  );

  const updatePassword = useCallback(
    async (password: string, reauth?: string | PasswordReauth) => {
      const normalized: PasswordReauth | undefined =
        typeof reauth === "string" ? { nonce: reauth } : reauth;
      const { error } = await getDataAdapter().auth.updatePassword(
        password,
        normalized,
      );
      return { error: error as AuthError | null };
    },
    [],
  );

  // Only relevant when Secure Password Change is on and the session is
  // >24h old — supabase.auth.updateUser() then fails with error code
  // "reauthentication_needed" until this has been called and its nonce
  // passed back into updatePassword().
  const reauthenticate = useCallback(async () => {
    const res = await getDataAdapter().auth.reauthenticate?.();
    return { error: (res?.error as AuthError | null) ?? null };
  }, []);

  const linkIdentity = useCallback(async (provider: OAuthProviderId) => {
    // `connecting` lets AccountSection name the provider on a linking failure — see docs/adr/0012-identity-linking.md.
    const next = `/settings?tab=account&connecting=${provider}`;
    const res = await getDataAdapter().auth.linkIdentity?.({
      provider,
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      // Forces the account picker; otherwise linking silently reuses whichever account is already signed in.
      ...((provider === "google" || provider === "github") && {
        queryParams: { prompt: "select_account" },
      }),
    });
    return { error: (res?.error as AuthError | null) ?? null };
  }, []);

  const unlinkIdentity = useCallback(async (identity: UserIdentity) => {
    const auth = getDataAdapter().auth;
    const res = await auth.unlinkIdentity?.(identity);
    const error = (res?.error as AuthError | null) ?? null;
    if (!error) {
      // getSession() would return the stale cached `identities`, still showing the disconnected provider as connected.
      const refreshed = await auth.refreshSession?.();
      if (refreshed) {
        const refreshedSession = refreshed as unknown as Session;
        setSession(refreshedSession);
        setUser(refreshedSession.user);
      }
    }
    return { error };
  }, []);

  const signInAsGuest = useCallback(() => {
    setGuestFlag();
    setUser(makeGuestUser());
    setIsGuestMode(true);
  }, []);

  const purgeDeviceContentSafely = useCallback(
    async (opts?: {
      userId?: string | null;
      vaultPurgeMode?: VaultPurgeMode;
    }) => {
      try {
        await purgeDeviceContent(queryClient, opts);
      } catch (err) {
        // A purge failure must not strand the user: the session has already ended.
        void recordDiagnosticError(err);
      }
    },
    [queryClient],
  );

  const signOut = useCallback(
    async (options?: SignOutOptions) => {
      if (isGuestMode) {
        // Abort active note editor autosave timers before exiting Guest mode.
        notifyVaultPurgeListeners();
        const vaultPurgeMode = options?.vaultPurgeMode ?? "memory-only";
        await clearDailyDatesCache(getVaultOwnerScope({ kind: "guest" })).catch(
          () => {},
        );
        if (vaultPurgeMode === "delete-opfs") {
          await removeOpfsVault({ kind: "guest" }).catch((err) => {
            void recordDiagnosticError(err);
          });
        }
        clearGuestFlag();
        resetTelemetryConsent();
        clearTelemetryQueue();
        useUiStore.getState().clearDayClosed();
        setUser(null);
        setIsGuestMode(false);
      } else {
        const currentUserId = user?.id ?? null;
        const vaultPurgeMode = options?.vaultPurgeMode ?? "memory-only";
        explicitSignOutRef.current = true;
        try {
          await getDataAdapter().auth.signOut({ scope: "local" });
          await purgeDeviceContentSafely({
            userId: currentUserId,
            vaultPurgeMode,
          });
          resetTelemetryConsent();
          clearTelemetryQueue();
          useUiStore.getState().clearDayClosed();
        } finally {
          explicitSignOutRef.current = false;
        }
      }
    },
    [isGuestMode, user?.id, purgeDeviceContentSafely],
  );

  const signOutAllDevices = useCallback(
    async (options?: SignOutOptions) => {
      const currentUserId = user?.id ?? null;
      const vaultPurgeMode = options?.vaultPurgeMode ?? "memory-only";
      explicitSignOutRef.current = true;
      try {
        const { error } = await getDataAdapter().auth.signOut({
          scope: "global",
        });
        if (!error) {
          await purgeDeviceContentSafely({
            userId: currentUserId,
            vaultPurgeMode,
          });
          resetTelemetryConsent();
          clearTelemetryQueue();
          useUiStore.getState().clearDayClosed();
        }
        return { error: error as AuthError | null };
      } finally {
        explicitSignOutRef.current = false;
      }
    },
    [user?.id, purgeDeviceContentSafely],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isGuestMode,
        offlineSessionUnverified,
        recheckSession,
        signInWithOAuth,
        signInWithMagicLink,
        signUpWithPassword,
        resendSignupConfirmation,
        signInWithPassword,
        resetPasswordForEmail,
        updatePassword,
        reauthenticate,
        linkIdentity,
        unlinkIdentity,
        signInAsGuest,
        signOut,
        signOutAllDevices,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function useOptionalAuth() {
  return useContext(AuthContext);
}
