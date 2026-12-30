"use client";

import { useEffect, useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthPasswordField } from "@/components/auth/AuthPasswordField";
import { Button } from "@/components/ui/button";
import { AUTH_LINK_CLASS } from "@/components/auth/authLinkClass";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/ui/responsive-dialog";
import { RecoveryCodeDisplay } from "@/components/encryption/RecoveryCodeDisplay";
import type { LockReason } from "@/lib/hooks/useEncryptionGate";
import {
  reissueRecoveryCode,
  UnlockError,
  unlockWithPassphrase,
  unlockWithRecoveryCode,
  type UnlockPhase,
} from "@/lib/crypto/keyManager";

const UNLOCK_PHASE_LABELS: Record<UnlockPhase | "reissuing-recovery", string> =
  {
    "loading-crypto": "Loading encryption...",
    "fetching-key": "Fetching content key...",
    "deriving-key": "Deriving key...",
    "unwrapping-key": "Unwrapping content key...",
    "flagging-reset": "Updating recovery status...",
    "caching-key": "Opening workspace...",
    "reissuing-recovery": "Creating new recovery code...",
  };

export function UnlockScreen({
  userId,
  onUnlocked,
  reason = null,
}: {
  userId: string;
  onUnlocked: () => void;
  reason?: LockReason | null;
}) {
  const [mode, setMode] = useState<"passphrase" | "recovery-code">(
    "passphrase",
  );
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState<UnlockPhase | "reissuing-recovery" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value || cooldownSeconds > 0) return;

    setSubmitting(true);
    setPhase("loading-crypto");
    setError(null);
    try {
      if (mode === "passphrase") {
        await unlockWithPassphrase(userId, value, setPhase);
        setFailedAttempts(0);
        setCooldownSeconds(0);
        onUnlocked();
      } else {
        await unlockWithRecoveryCode(userId, value, setPhase);
        setFailedAttempts(0);
        setCooldownSeconds(0);
        // Recovery codes are single-use.
        setPhase("reissuing-recovery");
        const code = await reissueRecoveryCode(userId);
        setNewRecoveryCode(code);
      }
    } catch (err) {
      if (err instanceof UnlockError) {
        const nextFailures = failedAttempts + 1;
        setFailedAttempts(nextFailures);
        if (nextFailures >= 5) {
          setCooldownSeconds(Math.min(2 ** (nextFailures - 5), 5));
        }
      }
      setError(err instanceof Error ? err.message : "Couldn't unlock.");
    } finally {
      setSubmitting(false);
      setPhase(null);
    }
  };

  return (
    <AuthShell>
      <form onSubmit={handleSubmit} className="w-full space-y-5">
        <div className="text-center space-y-1.5">
          <Lock className="h-8 w-8 mx-auto text-brand" strokeWidth={2.25} />
          <h1 className="text-xl font-bold tracking-tight">
            Unlock your content
          </h1>
          <p className="text-sm text-muted-foreground">
            {reason === "key-changed"
              ? "Your content key changed on another device, and changes not yet synced from this one were discarded."
              : "This device doesn't have your key yet."}{" "}
            Enter your {mode === "passphrase" ? "passphrase" : "recovery code"}{" "}
            to continue.
          </p>
          <p className="text-xs text-muted-foreground/80">
            Reminders can only say something is due, not what, until you unlock.
          </p>
        </div>

        <AuthPasswordField
          id="unlock-secret"
          label={mode === "passphrase" ? "Passphrase" : "Recovery code"}
          value={value}
          onChange={(v) => {
            setValue(v);
            setError(null);
          }}
          disabled={submitting}
          autoComplete={mode === "passphrase" ? "current-password" : "off"}
        />

        {error && (
          <p role="alert" className="text-sm text-destructive font-medium">
            {error}
          </p>
        )}

        <Button
          type="submit"
          className="w-full h-11 text-base font-medium"
          disabled={submitting || !value || cooldownSeconds > 0}
        >
          {submitting ? (
            <>
              <Loader2
                className="mr-2 h-4 w-4 animate-spin"
                strokeWidth={2.25}
              />
              {phase ? UNLOCK_PHASE_LABELS[phase] : "Unlocking..."}
            </>
          ) : cooldownSeconds > 0 ? (
            <span className="tabular-nums">
              Try again in {cooldownSeconds}s
            </span>
          ) : (
            "Unlock"
          )}
        </Button>

        <button
          type="button"
          disabled={submitting}
          onClick={() => {
            setMode((m) =>
              m === "passphrase" ? "recovery-code" : "passphrase",
            );
            setValue("");
            setError(null);
          }}
          className={`${AUTH_LINK_CLASS} block mx-auto`}
        >
          {mode === "passphrase"
            ? "Use my recovery code instead"
            : "Use my passphrase instead"}
        </button>
      </form>

      <ResponsiveDialog open={newRecoveryCode !== null} onOpenChange={() => {}}>
        <ResponsiveDialogContent className="sm:max-w-md p-0 overflow-hidden flex flex-col max-h-[85dvh] sm:max-h-[90dvh] border-border/80 shadow-none">
          <ResponsiveDialogHeader className="p-4 sm:p-6 pb-2 shrink-0 text-left">
            <ResponsiveDialogTitle>New recovery code</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              The recovery code you just used no longer works. Save this one —
              it&apos;s shown only once.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          {newRecoveryCode && (
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <RecoveryCodeDisplay
                recoveryCode={newRecoveryCode}
                onContinue={onUnlocked}
                continueLabel="Continue"
              />
            </div>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </AuthShell>
  );
}
