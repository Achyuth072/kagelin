"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { AuthPasswordField } from "@/components/auth/AuthPasswordField";
import { NewPassphraseFields } from "@/components/encryption/NewPassphraseFields";
import { RecoveryCodeDisplay } from "@/components/encryption/RecoveryCodeDisplay";
import { useNewPassphraseForm } from "@/lib/hooks/useNewPassphraseForm";
import {
  rotateContentKey,
  type RotateContentKeyResult,
} from "@/lib/crypto/keyManager";

export function RotateContentKeyDialog({
  userId,
  open,
  onOpenChange,
  onCommitted,
  onKeyNotSaved,
  onHoldRecoveryCode,
}: {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Fires once the rotation is committed and this device holds the new key, so the caller
  // can start the Re-seal.
  onCommitted: () => void;
  // Fires once the user has saved the recovery code, so the device can unlock again.
  onKeyNotSaved: () => void;
  // True from the moment the key is replaced until the recovery code is dismissed, so a write
  // rejected meanwhile cannot lock the device and unmount the code.
  onHoldRecoveryCode: (held: boolean) => void;
}) {
  const [step, setStep] = useState<"explain" | "passphrase" | "done">(
    "explain",
  );
  const [result, setResult] = useState<RotateContentKeyResult | null>(null);
  const [currentPassphrase, setCurrentPassphrase] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    reset,
  } = useNewPassphraseForm();

  // Leaving the page mid-rotation must not leave the device ignoring a rejected key.
  useEffect(() => () => onHoldRecoveryCode(false), [onHoldRecoveryCode]);

  const close = () => {
    onHoldRecoveryCode(false);
    if (result && !result.keySavedOnDevice) onKeyNotSaved();
    onOpenChange(false);
    setStep("explain");
    setResult(null);
    setError(null);
    setCurrentPassphrase("");
    reset();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassphrase || !passphrase || tooShort || mismatch || breached)
      return;

    setSubmitting(true);
    setError(null);
    if (!(await verifyNotBreached())) {
      setSubmitting(false);
      return;
    }
    onHoldRecoveryCode(true);
    try {
      const rotated = await rotateContentKey(
        userId,
        currentPassphrase,
        passphrase,
      );
      setResult(rotated);
      setStep("done");
      if (rotated.keySavedOnDevice) onCommitted();
    } catch (err) {
      onHoldRecoveryCode(false);
      setError(
        err instanceof Error ? err.message : "Couldn't rotate your key.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      // The recovery code is shown once; closing is only allowed through "Done".
      onOpenChange={(next) => {
        if (submitting || step === "done") return;
        if (next) onOpenChange(true);
        else close();
      }}
    >
      <ResponsiveDialogContent className="sm:max-w-md p-0 overflow-hidden flex flex-col max-h-[85dvh] sm:max-h-[90dvh] border-border/80 shadow-none">
        <ResponsiveDialogHeader className="p-4 sm:p-6 pb-2 shrink-0 text-left">
          <ResponsiveDialogTitle>Rotate content key</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {step === "explain" &&
              "Use this if you think your key leaked. It replaces the key that protects your content."}
            {step === "passphrase" &&
              "Choose a new passphrase. Your old passphrase and recovery code will stop working."}
            {step === "done" &&
              "Your key is rotated. Save this new recovery code — it's shown only once."}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {step === "explain" && (
            <div className="space-y-4 text-sm text-muted-foreground">
              <ul className="list-disc space-y-1.5 pl-5">
                <li>Every other device is signed out.</li>
                <li>Changes not yet synced from those devices are lost.</li>
                <li>
                  Your passphrase and recovery code both change. The old ones
                  stop working.
                </li>
                <li>
                  Your content is re-encrypted in the background. You can keep
                  using Kagelin meanwhile.
                </li>
                <li>
                  Backups made before today keep copies sealed with the old key
                  for up to 30 days.
                </li>
              </ul>
              <Button
                type="button"
                className="h-11 sm:h-9 px-4 text-xs font-semibold"
                onClick={() => setStep("passphrase")}
              >
                Continue
              </Button>
            </div>
          )}

          {step === "passphrase" && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <AuthPasswordField
                id="rotate-current-passphrase"
                label="Current Passphrase"
                value={currentPassphrase}
                onChange={setCurrentPassphrase}
                disabled={submitting}
                autoComplete="current-password"
              />
              <NewPassphraseFields
                idPrefix="rotate-passphrase"
                passphraseLabel="New Passphrase"
                confirmLabel="Confirm New Passphrase"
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
                <p
                  role="alert"
                  className="text-xs text-destructive font-medium"
                >
                  {error}
                </p>
              )}
              <Button
                type="submit"
                disabled={
                  submitting ||
                  !currentPassphrase ||
                  !passphrase ||
                  tooShort ||
                  mismatch ||
                  breached
                }
                className="h-11 sm:h-9 px-4 text-xs font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="mr-1.5 h-3.5 w-3.5 animate-spin"
                      strokeWidth={2.25}
                    />
                    Rotating...
                  </>
                ) : (
                  "Rotate key"
                )}
              </Button>
            </form>
          )}

          {step === "done" && result && (
            <div className="space-y-4">
              {!result.otherSessionsSignedOut && (
                <p
                  role="alert"
                  className="text-xs text-destructive font-medium"
                >
                  We couldn&apos;t sign out your other devices. Sign out of them
                  yourself.
                </p>
              )}
              <RecoveryCodeDisplay
                recoveryCode={result.recoveryCode}
                onContinue={close}
                continueLabel="Done"
              />
            </div>
          )}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
