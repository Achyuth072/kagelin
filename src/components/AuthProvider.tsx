"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { setMutationNetworkMode } from "@/components/QueryProvider";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { createClient } from "@/lib/supabase/client";
import { EMAIL_CONFIRMED_PATH } from "@/lib/auth/auth-routes";
import { sanitizeNextPath } from "@/lib/auth/safe-redirect";
import { purgeDeviceContent } from "@/lib/crypto/purge";
import { migrationIntent } from "@/lib/migration/intent";
import { clearTelemetryQueue } from "@/lib/telemetry/client";
import { resetTelemetryConsent } from "@/lib/telemetry/store";
import type { OAuthProviderId } from "@/lib/auth/providers";
import type {
  User,
  Session,
  AuthError,
  UserIdentity,
} from "@supabase/supabase-js";

type AuthContextType = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isGuestMode: boolean;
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
    nonce?: string,
  ) => Promise<{ error: AuthError | null }>;
  reauthenticate: () => Promise<{ error: AuthError | null }>;
  linkIdentity: (
    provider: OAuthProviderId,
  ) => Promise<{ error: AuthError | null }>;
  unlinkIdentity: (
    identity: UserIdentity,
  ) => Promise<{ error: AuthError | null }>;
  signInAsGuest: () => void;
  signOut: () => Promise<void>;
  signOutAllDevices: () => Promise<{ error: AuthError | null }>;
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
  const supabase = createClient();
  const queryClient = useQueryClient();
  const lastRealUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    setMutationNetworkMode(queryClient, isGuestMode);
  }, [queryClient, isGuestMode]);

  useEffect(() => {
    // Purge cached content on passive session termination so subsequent logins cannot inherit keys.
    const purge = () => {
      purgeDeviceContent(queryClient).catch((err) =>
        recordDiagnosticError(err),
      );
    };

    // A real session always wins — a stale guest flag must not shadow it.
    const applyRealSession = (s: Session) => {
      if (
        lastRealUserIdRef.current &&
        lastRealUserIdRef.current !== s.user.id
      ) {
        purge();
        resetTelemetryConsent();
        clearTelemetryQueue();
      }
      lastRealUserIdRef.current = s.user.id;
      // Record intent before clearing the flag so migration binds to this account.
      if (hasGuestFlag()) migrationIntent.record(s.user.id);
      clearGuestFlag();
      setSession(s);
      setUser(s.user);
      setIsGuestMode(false);
    };

    const applyNoRealSession = (allowInitialGuest = false) => {
      if ((allowInitialGuest && initialIsGuest) || hasGuestFlag()) {
        setGuestFlag();
        setUser(makeGuestUser());
        setIsGuestMode(true);
      } else {
        // Purge keys left behind if a session ended while the tab was closed.
        purge();
        if (lastRealUserIdRef.current) {
          resetTelemetryConsent();
          clearTelemetryQueue();
        }
        lastRealUserIdRef.current = null;
        clearGuestFlag();
        setSession(null);
        setUser(null);
        setIsGuestMode(false);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) applyRealSession(session);
      else applyNoRealSession(true);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // getSession() above already resolved this snapshot.
      if (event === "INITIAL_SESSION") return;

      if (session) applyRealSession(session);
      else applyNoRealSession();
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [supabase.auth, queryClient, initialIsGuest]);

  const getCallbackUrl = () => {
    if (typeof window === "undefined") return "/auth/callback";
    const searchParams = new URLSearchParams(window.location.search);
    const redirectParam = searchParams.get("redirect");
    const safeRedirect = redirectParam ? sanitizeNextPath(redirectParam) : null;
    return safeRedirect && safeRedirect !== "/"
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeRedirect)}`
      : `${window.location.origin}/auth/callback`;
  };

  const signInWithOAuth = useCallback(
    async (provider: OAuthProviderId) => {
      await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: getCallbackUrl() },
      });
    },
    [supabase.auth],
  );

  const signInWithMagicLink = useCallback(
    async (email: string, captchaToken: string) => {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: getCallbackUrl(),
          captchaToken,
        },
      });
      return { error };
    },
    [supabase.auth],
  );

  const signUpWithPassword = useCallback(
    async (email: string, password: string, captchaToken: string) => {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(EMAIL_CONFIRMED_PATH)}`,
          captchaToken,
        },
      });
      return { error };
    },
    [supabase.auth],
  );

  const resendSignupConfirmation = useCallback(
    async (email: string, captchaToken?: string) => {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(EMAIL_CONFIRMED_PATH)}`,
          ...(captchaToken ? { captchaToken } : {}),
        },
      });
      return { error };
    },
    [supabase.auth],
  );

  const signInWithPassword = useCallback(
    async (email: string, password: string, captchaToken: string) => {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      });
      return { error };
    },
    [supabase.auth],
  );

  const resetPasswordForEmail = useCallback(
    async (email: string, captchaToken: string) => {
      // Routes through the callback's existing `next` handling — no separate recovery-detection logic needed there.
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/update-password")}`,
        captchaToken,
      });
      return { error };
    },
    [supabase.auth],
  );

  const updatePassword = useCallback(
    async (password: string, nonce?: string) => {
      const { error } = await supabase.auth.updateUser({ password, nonce });
      return { error };
    },
    [supabase.auth],
  );

  // Only relevant when Secure Password Change is on and the session is
  // >24h old — supabase.auth.updateUser() then fails with error code
  // "reauthentication_needed" until this has been called and its nonce
  // passed back into updatePassword().
  const reauthenticate = useCallback(async () => {
    const { error } = await supabase.auth.reauthenticate();
    return { error };
  }, [supabase.auth]);

  const linkIdentity = useCallback(
    async (provider: OAuthProviderId) => {
      // `connecting` lets AccountSection name the provider on a linking failure — see docs/adr/0012-identity-linking.md.
      const next = `/settings?tab=account&connecting=${provider}`;
      const { error } = await supabase.auth.linkIdentity({
        provider,
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          // Forces the account picker; otherwise linking silently reuses whichever account is already signed in.
          ...((provider === "google" || provider === "github") && {
            queryParams: { prompt: "select_account" },
          }),
        },
      });
      return { error };
    },
    [supabase.auth],
  );

  const unlinkIdentity = useCallback(
    async (identity: UserIdentity) => {
      const { error } = await supabase.auth.unlinkIdentity(identity);
      if (!error) {
        // getSession() would return the stale cached `identities`, still showing the disconnected provider as connected.
        const {
          data: { session },
        } = await supabase.auth.refreshSession();
        if (session) {
          setSession(session);
          setUser(session.user);
        }
      }
      return { error };
    },
    [supabase.auth],
  );

  const signInAsGuest = useCallback(() => {
    setGuestFlag();
    setUser(makeGuestUser());
    setIsGuestMode(true);
  }, []);

  const purgeDeviceContentSafely = useCallback(async () => {
    try {
      await purgeDeviceContent(queryClient);
    } catch (err) {
      // A purge failure must not strand the user: the session has already ended.
      void recordDiagnosticError(err);
    }
  }, [queryClient]);

  const signOut = useCallback(async () => {
    if (isGuestMode) {
      // Guest data is the user's only copy — never purged.
      clearGuestFlag();
      resetTelemetryConsent();
      clearTelemetryQueue();
      setUser(null);
      setIsGuestMode(false);
    } else {
      await supabase.auth.signOut({ scope: "local" });
      await purgeDeviceContentSafely();
      resetTelemetryConsent();
      clearTelemetryQueue();
    }
  }, [supabase.auth, isGuestMode, purgeDeviceContentSafely]);

  const signOutAllDevices = useCallback(async () => {
    const { error } = await supabase.auth.signOut({ scope: "global" });
    if (!error) {
      await purgeDeviceContentSafely();
      resetTelemetryConsent();
      clearTelemetryQueue();
    }
    return { error };
  }, [supabase.auth, purgeDeviceContentSafely]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isGuestMode,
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
