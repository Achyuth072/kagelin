"use client";

import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AuthPasswordField } from "@/components/auth/AuthPasswordField";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/ui/responsive-dialog";
import { RotateContentKeyDialog } from "@/components/encryption/RotateContentKeyDialog";
import { RecoveryCodeDisplay } from "@/components/encryption/RecoveryCodeDisplay";
import { NewPassphraseFields } from "@/components/encryption/NewPassphraseFields";
import {
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  TimerOff,
} from "lucide-react";
import { changePassphrase, reissueRecoveryCode } from "@/lib/crypto/keyManager";
import { useNewPassphraseForm } from "@/lib/hooks/useNewPassphraseForm";
import { notify } from "@/lib/notify";
import { SETTINGS_CARD_CLASS } from "@/components/settings/settingsCardClass";
import { useEncryptionGateActions } from "@/components/encryption/EncryptionGate";
import { ToggleRow } from "@/components/settings/ToggleRow";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useUiStore } from "@/lib/store/uiStore";
import { isSelfHostedMode } from "@/lib/data";

const AUTO_LOCK_MINUTES_OPTIONS = [
  { value: "30", label: "30 minutes" },
  { value: "60", label: "1 hour" },
  { value: "240", label: "4 hours" },
  { value: "1440", label: "24 hours" },
];

function AutoLockCard() {
  const autoLockEnabled = useUiStore((s) => s.autoLockEnabled);
  const setAutoLockEnabled = useUiStore((s) => s.setAutoLockEnabled);
  const autoLockMinutes = useUiStore((s) => s.autoLockMinutes);
  const setAutoLockMinutes = useUiStore((s) => s.setAutoLockMinutes);

  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="pb-3 px-4 pt-5">
        <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
          <TimerOff className="h-4 w-4 text-brand" strokeWidth={2.25} />
          Auto-Lock
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground lowercase">
          Lock after inactivity. Reminders still fire while Locked, but lose
          their detail — only that something is due, not what. Unsynced local
          notes are hidden while Locked, not deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pb-5 pt-0">
        <ToggleRow
          icon={TimerOff}
          title="Lock after inactivity"
          description="Off by default — doesn't sign you out"
          checked={autoLockEnabled}
          onChange={setAutoLockEnabled}
        />
        <Select
          value={String(autoLockMinutes)}
          onValueChange={(val) => setAutoLockMinutes(Number(val))}
          disabled={!autoLockEnabled}
        >
          <SelectTrigger
            className="w-full h-10 bg-background/30 border-border/40"
            aria-label="Auto-lock interval"
          >
            <SelectValue placeholder="Interval" />
          </SelectTrigger>
          <SelectContent>
            {AUTO_LOCK_MINUTES_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

function LockNowCard() {
  const { lock } = useEncryptionGateActions();
  const [locking, setLocking] = useState(false);

  const handleLock = async () => {
    setLocking(true);
    try {
      await lock();
    } catch (err) {
      setLocking(false);
      notify.error(
        err instanceof Error ? err.message : "Couldn't lock right now.",
      );
    }
  };

  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="pb-3 px-4 pt-5">
        <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
          <Lock className="h-4 w-4 text-brand" strokeWidth={2.25} />
          Lock Now
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground lowercase">
          Discards your key and decrypted data from this device without signing
          out. Unlocking again only asks for your passphrase. Unsynced local
          notes are hidden while Locked, not deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pb-5 pt-0">
        <Button
          type="button"
          variant="outline"
          disabled={locking}
          onClick={handleLock}
          className="h-11 sm:h-9 px-4 text-xs font-semibold border-border/50"
        >
          {locking ? (
            <>
              <Loader2
                className="mr-1.5 h-3.5 w-3.5 animate-spin"
                strokeWidth={2.25}
              />
              Locking...
            </>
          ) : (
            "Lock now"
          )}
        </Button>
      </CardContent>
    </Card>
  );
}

function ChangePassphraseCard({
  userId,
  onRotateInstead,
}: {
  userId: string;
  onRotateInstead: () => void;
}) {
  const [currentPassphrase, setCurrentPassphrase] = useState("");
  const {
    passphrase: newPassphrase,
    setPassphrase: setNewPassphrase,
    confirmPassphrase,
    setConfirmPassphrase,
    tooShort,
    weak,
    breached,
    handlePassphraseBlur,
    verifyNotBreached,
    mismatch,
    showMismatch,
    reset: resetNewPassphrase,
  } = useNewPassphraseForm();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !currentPassphrase ||
      !newPassphrase ||
      tooShort ||
      mismatch ||
      breached
    )
      return;

    setSubmitting(true);
    setError(null);
    try {
      if (!(await verifyNotBreached())) return;
      await changePassphrase(userId, currentPassphrase, newPassphrase);
      notify.success("Passphrase changed");
      setCurrentPassphrase("");
      resetNewPassphrase();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't change passphrase.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="pb-3 px-4 pt-5">
        <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
          <ShieldCheck className="h-4 w-4 text-brand" strokeWidth={2.25} />
          Change Passphrase
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground lowercase">
          Rewraps your content key. Your content itself is never re-read or
          re-uploaded.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pb-5 pt-0">
        <form onSubmit={handleSubmit} className="space-y-4">
          <AuthPasswordField
            id="encryption-current-passphrase"
            label="Current Passphrase"
            labelClassName="text-[11px] uppercase tracking-wider text-muted-foreground"
            value={currentPassphrase}
            onChange={setCurrentPassphrase}
            disabled={submitting}
            autoComplete="current-password"
          />

          <NewPassphraseFields
            idPrefix="encryption-new-passphrase"
            passphraseLabel="New Passphrase"
            confirmLabel="Confirm New Passphrase"
            labelClassName="text-[11px] uppercase tracking-wider text-muted-foreground"
            passphrase={newPassphrase}
            onPassphraseChange={setNewPassphrase}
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
            <p role="alert" className="text-xs text-destructive font-medium">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={
              submitting ||
              !currentPassphrase ||
              !newPassphrase ||
              tooShort ||
              mismatch ||
              breached
            }
            className="h-11 sm:h-9 px-4 text-xs font-semibold bg-brand hover:bg-brand/90 text-brand-foreground transition-all"
          >
            {submitting ? (
              <>
                <Loader2
                  className="mr-1.5 h-3.5 w-3.5 animate-spin"
                  strokeWidth={2.25}
                />
                Changing...
              </>
            ) : (
              "Change passphrase"
            )}
          </Button>
          <Button
            type="button"
            variant="link"
            onClick={onRotateInstead}
            className="h-auto p-0 ml-3 text-xs text-muted-foreground"
          >
            Also rotate my key
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function RecoveryCodeCard({ userId }: { userId: string }) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const code = await reissueRecoveryCode(userId);
      setNewCode(code);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Couldn't generate a new code.";
      setError(message);
      notify.error(message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="pb-3 px-4 pt-5">
        <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
          <RefreshCw className="h-4 w-4 text-brand" strokeWidth={2.25} />
          Recovery Code
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground lowercase">
          Generating a new code immediately invalidates your old one.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pb-5 pt-0 space-y-3">
        {error && (
          <p role="alert" className="text-xs text-destructive font-medium">
            {error}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={generating}
          onClick={handleGenerate}
          className="h-11 sm:h-9 px-4 text-xs font-semibold border-border/50"
        >
          {generating ? (
            <>
              <Loader2
                className="mr-1.5 h-3.5 w-3.5 animate-spin"
                strokeWidth={2.25}
              />
              Generating...
            </>
          ) : (
            "Generate new recovery code"
          )}
        </Button>
      </CardContent>

      <ResponsiveDialog
        open={newCode !== null}
        onOpenChange={(open) => {
          if (!open) setNewCode(null);
        }}
      >
        <ResponsiveDialogContent className="sm:max-w-md p-0 overflow-hidden flex flex-col max-h-[85dvh] sm:max-h-[90dvh] border-border/80 shadow-none">
          <ResponsiveDialogHeader className="p-4 sm:p-6 pb-2 shrink-0 text-left">
            <ResponsiveDialogTitle>New recovery code</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              Your old recovery code no longer works. Save this one — it&apos;s
              shown only once.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          {newCode && (
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <RecoveryCodeDisplay
                recoveryCode={newCode}
                onContinue={() => setNewCode(null)}
                continueLabel="Done"
              />
            </div>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </Card>
  );
}

function RotateKeyCard({ onRotate }: { onRotate: () => void }) {
  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="pb-3 px-4 pt-5">
        <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
          <KeyRound className="h-4 w-4 text-brand" strokeWidth={2.25} />
          Rotate Content Key
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground lowercase">
          For when you think your key leaked. Replaces the key, re-encrypts your
          content and signs out your other devices.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pb-5 pt-0">
        <Button
          type="button"
          variant="outline"
          onClick={onRotate}
          className="h-11 sm:h-9 px-4 text-xs font-semibold border-border/50"
        >
          Rotate content key
        </Button>
      </CardContent>
    </Card>
  );
}

function EncryptionSectionContent({ userId }: { userId: string }) {
  const { lock, beginReseal, holdForRecoveryCode } = useEncryptionGateActions();
  const [rotateOpen, setRotateOpen] = useState(false);

  return (
    <div className="space-y-6">
      <LockNowCard />
      <AutoLockCard />
      <ChangePassphraseCard
        userId={userId}
        onRotateInstead={() => setRotateOpen(true)}
      />
      <RecoveryCodeCard userId={userId} />
      <RotateKeyCard onRotate={() => setRotateOpen(true)} />
      <RotateContentKeyDialog
        userId={userId}
        open={rotateOpen}
        onOpenChange={setRotateOpen}
        onCommitted={beginReseal}
        onKeyNotSaved={lock}
        onHoldRecoveryCode={holdForRecoveryCode}
      />
    </div>
  );
}

export function EncryptionSection() {
  const { user, isGuestMode } = useAuth();

  if (isSelfHostedMode() || isGuestMode || !user) return null;

  return <EncryptionSectionContent userId={user.id} />;
}
