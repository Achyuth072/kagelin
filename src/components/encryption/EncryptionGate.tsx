"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { QueryClientContext, useIsRestoring } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { restoreParkedQueue } from "@/lib/sync/parked-queue";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { useEncryptionGate } from "@/lib/hooks/useEncryptionGate";
import { LoaderOverlay } from "@/components/ui/loader-overlay";
import { EncryptionSetupScreen } from "@/components/encryption/EncryptionSetupScreen";
import { UnlockScreen } from "@/components/encryption/UnlockScreen";
import { EncryptionMigrationScreen } from "@/components/encryption/EncryptionMigrationScreen";
import { NewPassphraseStep } from "@/components/encryption/NewPassphraseStep";
import { ResealIndicator } from "@/components/encryption/ResealIndicator";

interface EncryptionGateActions {
  lock: () => Promise<void>;
  beginReseal: () => void;
  holdForRecoveryCode: (held: boolean) => void;
}

const EncryptionGateContext = createContext<EncryptionGateActions | undefined>(
  undefined,
);

export function useEncryptionGateActions(): EncryptionGateActions {
  const ctx = useContext(EncryptionGateContext);
  if (!ctx) {
    throw new Error(
      "useEncryptionGateActions must be used within an unlocked EncryptionGate",
    );
  }
  return ctx;
}

export function EncryptionGate({ children }: { children: React.ReactNode }) {
  const { user, isGuestMode } = useAuth();
  const queryClient = useContext(QueryClientContext);
  const isRestoring = useIsRestoring();
  const restoredForUserRef = useRef<string | null>(null);
  const {
    status,
    recheck,
    lock,
    resealDue,
    resealRun,
    finishReseal,
    beginReseal,
    lockReason,
    holdForRecoveryCode,
  } = useEncryptionGate();

  useEffect(() => {
    if (
      !queryClient ||
      !user ||
      isGuestMode ||
      isRestoring ||
      status !== "unlocked"
    ) {
      if (status !== "unlocked") {
        restoredForUserRef.current = null;
      }
      return;
    }
    if (restoredForUserRef.current === user.id) return;
    restoredForUserRef.current = user.id;

    let cancelled = false;
    restoreParkedQueue(queryClient, user.id)
      .then(() => {
        if (!cancelled) {
          void queryClient.resumePausedMutations();
        }
      })
      .catch((err) => {
        void recordDiagnosticError(err);
      });

    return () => {
      cancelled = true;
    };
  }, [queryClient, user, isGuestMode, isRestoring, status]);

  if (!user || isGuestMode || status === "not-applicable") {
    return <>{children}</>;
  }

  if (status === "loading") {
    return <LoaderOverlay message="Checking encryption status..." />;
  }

  if (status === "unavailable") {
    return (
      <AuthShell>
        <div className="w-full space-y-5 text-center">
          <CloudOff
            className="h-8 w-8 mx-auto text-muted-foreground"
            strokeWidth={2.25}
          />
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">
              Couldn&apos;t check your encryption
            </h1>
            <p className="text-sm text-muted-foreground">
              This device hasn&apos;t stored your key details yet, so it needs a
              connection once before you can unlock.
            </p>
          </div>
          <Button
            type="button"
            onClick={recheck}
            className="w-full h-11 text-base font-medium"
          >
            Try again
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (status === "needs-setup") {
    return <EncryptionSetupScreen userId={user.id} onComplete={recheck} />;
  }

  if (status === "needs-unlock") {
    return (
      <UnlockScreen userId={user.id} onUnlocked={recheck} reason={lockReason} />
    );
  }

  if (status === "needs-migration") {
    return <EncryptionMigrationScreen userId={user.id} onComplete={recheck} />;
  }

  if (status === "needs-passphrase-reset") {
    return <NewPassphraseStep userId={user.id} onDone={recheck} />;
  }

  return (
    <EncryptionGateContext.Provider
      value={{ lock, beginReseal, holdForRecoveryCode }}
    >
      {children}
      {resealDue && (
        <ResealIndicator
          key={resealRun}
          userId={user.id}
          onComplete={() => finishReseal(resealRun)}
        />
      )}
    </EncryptionGateContext.Provider>
  );
}
