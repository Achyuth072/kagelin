"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import {
  setupEncryption,
  type SetupEncryptionPhase,
} from "@/lib/crypto/keyManager";

const SETUP_PHASE_LABELS: Record<SetupEncryptionPhase, string> = {
  "loading-crypto": "Loading encryption...",
  "generating-keys": "Generating content key...",
  "deriving-key": "Deriving key...",
  "wrapping-key": "Wrapping content key...",
  "checking-data": "Checking existing data...",
  "saving-key": "Saving content key...",
  "caching-key": "Opening workspace...",
};
import { RecoveryCodeDisplay } from "@/components/encryption/RecoveryCodeDisplay";
import { NewPassphraseFields } from "@/components/encryption/NewPassphraseFields";
import { useNewPassphraseForm } from "@/lib/hooks/useNewPassphraseForm";

function PassphraseStep({
  userId,
  onSetupComplete,
}: {
  userId: string;
  onSetupComplete: (recoveryCode: string) => void;
}) {
  const {
    passphrase,
    setPassphrase,
    confirmPassphrase,
    setConfirmPassphrase,
    tooShort,
    weak,
    breached,
    handlePassphraseBlur,
    verifyNotBreached,
    mismatch,
    showMismatch,
  } = useNewPassphraseForm();
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState<SetupEncryptionPhase | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase || tooShort || mismatch || breached) return;

    setSubmitting(true);
    setPhase("loading-crypto");
    setError(null);
    try {
      if (!(await verifyNotBreached())) return;
      const { recoveryCode } = await setupEncryption(
        userId,
        passphrase,
        setPhase,
      );
      onSetupComplete(recoveryCode);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't set up encryption.",
      );
    } finally {
      setSubmitting(false);
      setPhase(null);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-5">
      <div className="text-center space-y-1.5">
        <ShieldCheck
          className="h-8 w-8 mx-auto text-brand"
          strokeWidth={2.25}
        />
        <h1 className="text-xl font-bold tracking-tight">
          Protect your content
        </h1>
        <p className="text-sm text-muted-foreground">
          Set a passphrase before you start. It never leaves your device.
        </p>
      </div>

      <div className="space-y-2 text-xs text-muted-foreground bg-secondary/20 border border-border/50 rounded-lg p-3.5">
        <p>
          <span className="font-medium text-foreground">Protected:</span> task
          and habit names, notes, event titles and locations — the words you
          write.
        </p>
        <p>
          <span className="font-medium text-foreground">Not protected:</span>{" "}
          your identity, your email, and your schedule — dates, priorities and
          completion stay readable so reminders and stats keep working.
        </p>
      </div>

      <div
        role="alert"
        className="flex gap-2.5 text-xs text-destructive-surface-foreground bg-destructive-surface border border-destructive-surface-border rounded-lg p-3.5"
      >
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={2.25} />
        <p>
          If you lose <span className="font-medium">both</span> your passphrase
          and your recovery code, your data is unrecoverable — Kagelin cannot
          read it, so there is no support route to get it back.
        </p>
      </div>

      <NewPassphraseFields
        idPrefix="encryption-passphrase"
        passphraseLabel="Passphrase"
        confirmLabel="Confirm passphrase"
        passphrase={passphrase}
        onPassphraseChange={setPassphrase}
        confirmPassphrase={confirmPassphrase}
        onConfirmPassphraseChange={setConfirmPassphrase}
        tooShort={tooShort}
        weak={weak}
        breached={breached}
        onPassphraseBlur={handlePassphraseBlur}
        showMismatch={showMismatch}
        disabled={submitting}
      />

      {error && (
        <p role="alert" className="text-sm text-destructive font-medium">
          {error}
        </p>
      )}

      <Button
        type="submit"
        className="w-full h-11 text-base font-medium"
        disabled={submitting || !passphrase || tooShort || mismatch || breached}
      >
        {submitting ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={2.25} />
            {phase ? SETUP_PHASE_LABELS[phase] : "Setting up..."}
          </>
        ) : (
          "Set passphrase"
        )}
      </Button>
    </form>
  );
}

export function EncryptionSetupScreen({
  userId,
  onComplete,
}: {
  userId: string;
  onComplete: () => void;
}) {
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);

  return (
    <AuthShell>
      {recoveryCode ? (
        <div className="w-full space-y-5">
          <div className="text-center space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">
              Save your recovery code
            </h1>
            <p className="text-sm text-muted-foreground">
              Use this if you ever forget your passphrase. It&apos;s shown only
              once.
            </p>
          </div>
          <RecoveryCodeDisplay
            recoveryCode={recoveryCode}
            onContinue={onComplete}
          />
        </div>
      ) : (
        <PassphraseStep userId={userId} onSetupComplete={setRecoveryCode} />
      )}
    </AuthShell>
  );
}
