"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { QueryClientContext, useIsRestoring } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { restoreAndResumeParkedQueue } from "@/lib/sync/parked-queue";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import {
  useEncryptionGate,
  type EncryptionGateStatus,
} from "@/lib/hooks/useEncryptionGate";
import { LoaderOverlay } from "@/components/ui/loader-overlay";

const gateScreenLoading = () => <LoaderOverlay message="Loading..." />;

const EncryptionSetupScreen = dynamic(
  () =>
    import("@/components/encryption/EncryptionSetupScreen").then(
      (mod) => mod.EncryptionSetupScreen,
    ),
  { ssr: false, loading: gateScreenLoading },
);
const UnlockScreen = dynamic(
  () =>
    import("@/components/encryption/UnlockScreen").then(
      (mod) => mod.UnlockScreen,
    ),
  { ssr: false, loading: gateScreenLoading },
);
const EncryptionMigrationScreen = dynamic(
  () =>
    import("@/components/encryption/EncryptionMigrationScreen").then(
      (mod) => mod.EncryptionMigrationScreen,
    ),
  { ssr: false, loading: gateScreenLoading },
);
const NewPassphraseStep = dynamic(
  () =>
    import("@/components/encryption/NewPassphraseStep").then(
      (mod) => mod.NewPassphraseStep,
    ),
  { ssr: false, loading: gateScreenLoading },
);
const ResealIndicator = dynamic(
  () =>
    import("@/components/encryption/ResealIndicator").then(
      (mod) => mod.ResealIndicator,
    ),
  { ssr: false },
);

interface EncryptionGateActions {
  lock: () => Promise<void>;
  beginReseal: () => void;
  holdForRecoveryCode: (held: boolean) => void;
}

const EncryptionGateContext = createContext<EncryptionGateActions | undefined>(
  undefined,
);

const EncryptionGateStatusContext =
  createContext<EncryptionGateStatus>("not-applicable");

export function useEncryptionGateStatus(): EncryptionGateStatus {
  return useContext(EncryptionGateStatusContext);
}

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

  const userId = user?.id ?? null;

  useEffect(() => {
    if (
      !queryClient ||
      !userId ||
      isGuestMode ||
      isRestoring ||
      status !== "unlocked"
    ) {
      if (status !== "unlocked") {
        restoredForUserRef.current = null;
      }
      return;
    }
    if (restoredForUserRef.current === userId) return;
    restoredForUserRef.current = userId;

    let cancelled = false;
    void restoreAndResumeParkedQueue(queryClient, userId, {
      isCancelled: () => cancelled,
    });

    return () => {
      cancelled = true;
      if (restoredForUserRef.current === userId) {
        restoredForUserRef.current = null;
      }
    };
  }, [queryClient, userId, isGuestMode, isRestoring, status]);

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
    <EncryptionGateStatusContext.Provider value={status}>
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
    </EncryptionGateStatusContext.Provider>
  );
}
