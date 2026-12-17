"use client";

import { Suspense, useEffect, useState } from "react";
import { CloudOff, Loader2, WifiOff } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { useRouter, useSearchParams } from "next/navigation";
import { getDataAdapter } from "@/lib/data";
import { useCapabilities } from "@/lib/hooks/useCapabilities";
import { Button } from "@/components/ui/button";
import { MagicLinkAuth } from "@/components/auth/MagicLinkAuth";
import { PasswordAuth } from "@/components/auth/PasswordAuth";
import { ResetPasswordAuth } from "@/components/auth/ResetPasswordAuth";
import { OAuthProviderRow } from "@/components/auth/OAuthProviderRow";
import { AuthShell } from "@/components/auth/AuthShell";
import { PrivacyPolicyLink } from "@/components/ui/privacy-policy-link";
import { TERMS_URL } from "@/lib/links";
import {
  SIGNUP_DISABLED_MESSAGE,
  isSignupDisabledError,
} from "@/lib/auth/format-auth-error";
import { sanitizeNextPath } from "@/lib/auth/safe-redirect";
import {
  clearLastSessionUserId,
  parkedQueueStore,
  useParkedQueueSummary,
} from "@/lib/sync/parked-queue";

export type AuthMode = "sign-in" | "sign-up";

const MODE_COPY: Record<
  AuthMode,
  {
    heading: string;
    subtitle: string;
    toggleLabel: string;
    toggleTarget: AuthMode;
  }
> = {
  "sign-in": {
    heading: "Welcome to Kagelin",
    subtitle: "Work quietly. Own everything.",
    toggleLabel: "New here? Create an account",
    toggleTarget: "sign-up",
  },
  "sign-up": {
    heading: "Create your account",
    subtitle:
      "An account backs up your tasks, habits, and focus data to the cloud across devices. Everything else works in guest mode.",
    toggleLabel: "Already have an account? Sign in",
    toggleTarget: "sign-in",
  },
};

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="relative w-full">
      <div className="absolute inset-0 flex items-center">
        <span className="w-full border-t border-border" />
      </div>
      <div className="relative flex justify-center text-xs uppercase">
        <span className="bg-card px-3 text-muted-foreground font-medium">
          {label}
        </span>
      </div>
    </div>
  );
}

function GuestContinueButton({
  variant,
  onClick,
}: {
  variant: "default" | "outline";
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant={variant}
      onClick={onClick}
      className="w-full h-11 text-base font-medium transition-all"
    >
      Continue as guest
    </Button>
  );
}

function AuthStatusBanner({
  icon: Icon,
  message,
  actionLabel,
  actionVariant = "outline",
  disabled,
  onAction,
}: {
  icon: typeof CloudOff;
  message: string;
  actionLabel: string;
  actionVariant?: "outline" | "destructive";
  disabled: boolean;
  onAction: () => void;
}) {
  return (
    <div
      role="status"
      className="w-full rounded-lg border border-border bg-background p-3.5 flex items-start justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon
          className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5"
          strokeWidth={2.25}
        />
        <p className="text-xs leading-relaxed text-foreground">{message}</p>
      </div>
      <Button
        type="button"
        variant={actionVariant}
        size="sm"
        onClick={onAction}
        disabled={disabled}
        className="h-8 text-xs shrink-0"
      >
        {actionLabel}
      </Button>
    </div>
  );
}

function AuthPageContent({ initialMode }: { initialMode: AuthMode }) {
  const {
    user,
    loading,
    isGuestMode,
    offlineSessionUnverified,
    recheckSession,
    signInAsGuest,
  } = useAuth();
  const { count: parkedCount } = useParkedQueueSummary();
  const {
    capabilities,
    isLoading: capabilitiesLoading,
    isSelfHosted,
  } = useCapabilities();
  const router = useRouter();
  const searchParams = useSearchParams();
  const error = searchParams?.get("error");
  const redirectParam = searchParams?.get("redirect");
  const targetDestination = redirectParam
    ? sanitizeNextPath(redirectParam)
    : null;
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [view, setView] = useState<"password" | "magic-link" | "reset">(
    "password",
  );
  const [discardingParked, setDiscardingParked] = useState(false);
  const [recheckingSession, setRecheckingSession] = useState(false);

  useEffect(() => {
    if (loading || (user && !isGuestMode)) return;
    void parkedQueueStore.hydrate();
  }, [loading, user, isGuestMode]);

  useEffect(() => {
    if (loading || !user || isGuestMode) return;

    let cancelled = false;
    (async () => {
      // Only admins can ever land on /admin/metrics, and only they have a
      // reason to set this — a plain fetch here (not useProfile) keeps this
      // one-time redirect decision independent of the query cache.
      const profile = await getDataAdapter()
        .profile.getProfile(user.id)
        .catch(() => null);

      if (cancelled) return;

      const wantsMetrics =
        profile?.is_admin &&
        (profile.settings as { adminLandingPage?: string } | null)
          ?.adminLandingPage === "metrics";
      const defaultDest = wantsMetrics ? "/admin/metrics" : "/";
      const destination =
        targetDestination && targetDestination !== "/"
          ? targetDestination
          : defaultDest;
      router.push(destination);
    })();

    return () => {
      cancelled = true;
    };
  }, [user, loading, isGuestMode, router, targetDestination]);

  // user && !isGuestMode means the redirect effect above is either about to
  // fire or already awaiting the profile lookup — never flash the form.
  if (loading || capabilitiesLoading || (user && !isGuestMode)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2
          className="h-6 w-6 text-muted-foreground animate-spin"
          strokeWidth={2.25}
        />
        <span className="sr-only">Loading...</span>
      </div>
    );
  }

  const handleGuestSignIn = () => {
    signInAsGuest();
    const destination =
      targetDestination && targetDestination !== "/" ? targetDestination : "/";
    router.push(destination);
  };

  const handleDiscardParkedQueue = async () => {
    setDiscardingParked(true);
    try {
      await parkedQueueStore.clear();
      clearLastSessionUserId();
    } finally {
      setDiscardingParked(false);
    }
  };

  const handleRecheckSession = async () => {
    setRecheckingSession(true);
    try {
      await recheckSession();
    } finally {
      setRecheckingSession(false);
    }
  };

  const effectiveMode: AuthMode = isSelfHosted
    ? capabilities && !capabilities.setupComplete
      ? "sign-up"
      : "sign-in"
    : mode;

  const copy = isSelfHosted
    ? effectiveMode === "sign-up"
      ? {
          heading: "Set up your Kagelin server",
          subtitle: "Create the owner account for this self-hosted instance.",
          toggleLabel: "",
          toggleTarget: "sign-in" as AuthMode,
        }
      : {
          heading: "Welcome to Kagelin",
          subtitle: "Sign in to your self-hosted server.",
          toggleLabel: "",
          toggleTarget: "sign-in" as AuthMode,
        }
    : MODE_COPY[effectiveMode];

  return (
    <AuthShell
      footer={
        isSelfHosted ? undefined : (
          <div className="px-4">
            <p className="text-[11px] leading-relaxed text-muted-foreground text-center">
              By continuing, you agree to our{" "}
              <a
                href={TERMS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-foreground"
              >
                Terms of Service
              </a>{" "}
              and <PrivacyPolicyLink />. Guest data stays on this device. Export
              a ZIP or back it up to your own WebDAV server anytime.
            </p>
          </div>
        )
      }
    >
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          {copy.heading}
        </h1>
        <p
          className={
            effectiveMode === "sign-in"
              ? "text-[13px] font-medium text-muted-foreground/80 lowercase tracking-wide"
              : "text-sm text-muted-foreground leading-relaxed"
          }
        >
          {copy.subtitle}
        </p>
        {!isSelfHosted && (
          <button
            type="button"
            onClick={() => {
              setView((v) => (v === "reset" ? "password" : v));
              setMode(copy.toggleTarget);
            }}
            className="text-sm font-medium text-muted-foreground hover:text-foreground underline-offset-4 hover:underline transition-colors pt-1"
          >
            {copy.toggleLabel}
          </button>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="text-sm text-destructive font-medium text-center bg-destructive-surface p-3 rounded-lg w-full"
        >
          {isSignupDisabledError(error)
            ? SIGNUP_DISABLED_MESSAGE
            : "Authentication failed. Please try again."}
        </p>
      )}

      {offlineSessionUnverified && (
        <AuthStatusBanner
          icon={WifiOff}
          message="You're offline. Kagelin will verify your session when you're back online."
          actionLabel={recheckingSession ? "Checking..." : "Try again"}
          disabled={recheckingSession}
          onAction={handleRecheckSession}
        />
      )}

      {parkedCount > 0 && (
        <AuthStatusBanner
          icon={CloudOff}
          message={`You have ${parkedCount} unsynced offline ${parkedCount === 1 ? "change" : "changes"}. Sign back in to sync them.`}
          actionLabel={discardingParked ? "Discarding..." : "Discard"}
          actionVariant="destructive"
          disabled={discardingParked}
          onAction={handleDiscardParkedQueue}
        />
      )}

      {!isSelfHosted && effectiveMode === "sign-in" && (
        <>
          <GuestContinueButton variant="default" onClick={handleGuestSignIn} />
          <SectionDivider label="Or sign in to your account" />
        </>
      )}

      {!isSelfHosted && view === "reset" ? (
        <ResetPasswordAuth onBackToSignIn={() => setView("password")} />
      ) : isSelfHosted || view === "password" ? (
        <PasswordAuth
          key={effectiveMode}
          mode={effectiveMode}
          onSwitchToSignIn={() => setMode("sign-in")}
          onForgotPassword={isSelfHosted ? undefined : () => setView("reset")}
          onSwitchToMagicLink={
            isSelfHosted ? undefined : () => setView("magic-link")
          }
        />
      ) : (
        <MagicLinkAuth
          key={effectiveMode}
          onSwitchToPassword={() => setView("password")}
        />
      )}

      {!isSelfHosted && (
        <>
          <SectionDivider label="Or continue with" />

          <OAuthProviderRow />

          {effectiveMode === "sign-up" && (
            <GuestContinueButton
              variant="outline"
              onClick={handleGuestSignIn}
            />
          )}
        </>
      )}
    </AuthShell>
  );
}

export function AuthPage({ initialMode }: { initialMode: AuthMode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2
            className="h-6 w-6 text-muted-foreground animate-spin"
            strokeWidth={2.25}
          />
          <span className="sr-only">Loading...</span>
        </div>
      }
    >
      <AuthPageContent initialMode={initialMode} />
    </Suspense>
  );
}
