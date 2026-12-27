"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/components/AuthProvider";
import { registerVaultPurgeListener } from "@/lib/crypto/purge";
import {
  DAILY_NOTE_DATE_RE,
  getVaultOwnerScope,
  loadSavedDailyNoteDates,
  saveSavedDailyNoteDates,
  updateSavedDailyNoteDate,
} from "./daily-dates-cache";
import { OpfsVaultAdapter, type VaultOwner } from "./opfs-adapter";
import { VaultUnavailableError, type NoteVaultAdapter } from "./types";

export type VaultStatus = "ready" | "unavailable";

export interface VaultContextValue {
  adapter: NoteVaultAdapter | null;
  status: VaultStatus;
  ownerScope: string | null;
  savedDailyNoteDates: ReadonlySet<string>;
  markDailyNoteDate: (date: string, exists: boolean) => void;
  replaceSavedDailyNoteDates: (dates: Iterable<string>) => void;
  registerPurgeListener: (fn: () => void) => () => void;
}

const EMPTY_DATE_SET: ReadonlySet<string> = new Set();

export const VaultContext = createContext<VaultContextValue | null>(null);

function isOpfsSurfaceAvailable(): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.storage?.getDirectory !== "function"
  ) {
    return false;
  }
  if (
    typeof FileSystemFileHandle !== "undefined" &&
    typeof FileSystemFileHandle.prototype?.createWritable !== "function"
  ) {
    return false;
  }
  return true;
}

function createOpfsAdapterSafely(owner: VaultOwner): {
  adapter: NoteVaultAdapter | null;
  status: VaultStatus;
} {
  if (!isOpfsSurfaceAvailable()) {
    return { adapter: null, status: "unavailable" };
  }
  try {
    return { adapter: new OpfsVaultAdapter(owner), status: "ready" };
  } catch (err) {
    if (err instanceof VaultUnavailableError) {
      return { adapter: null, status: "unavailable" };
    }
    throw err;
  }
}

export function VaultProvider({ children }: { children: ReactNode }) {
  const { user, isGuestMode } = useAuth();
  const owner: VaultOwner | null = isGuestMode
    ? { kind: "guest" }
    : user?.id
      ? { kind: "account", userId: user.id }
      : null;
  const ownerScope = owner ? getVaultOwnerScope(owner) : null;

  const { adapter, status } = owner
    ? createOpfsAdapterSafely(owner)
    : { adapter: null, status: "unavailable" as const };

  const [cacheState, setCacheState] = useState<{
    scope: string | null;
    dates: ReadonlySet<string>;
  }>({ scope: ownerScope, dates: EMPTY_DATE_SET });

  const savedDailyNoteDates =
    cacheState.scope === ownerScope ? cacheState.dates : EMPTY_DATE_SET;

  useEffect(() => {
    if (!ownerScope) return;
    let cancelled = false;
    void loadSavedDailyNoteDates(ownerScope)
      .then((dates) => {
        if (!cancelled) {
          setCacheState({ scope: ownerScope, dates: new Set(dates) });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCacheState({ scope: ownerScope, dates: EMPTY_DATE_SET });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ownerScope]);

  useEffect(() => {
    return registerVaultPurgeListener(() => {
      setCacheState({ scope: null, dates: EMPTY_DATE_SET });
    });
  }, []);

  const markDailyNoteDate = useCallback(
    (date: string, exists: boolean) => {
      if (!DAILY_NOTE_DATE_RE.test(date)) return;
      setCacheState((prev) => {
        const current = prev.scope === ownerScope ? prev.dates : EMPTY_DATE_SET;
        if (exists === current.has(date)) {
          return prev.scope === ownerScope
            ? prev
            : { scope: ownerScope, dates: current };
        }
        const next = new Set(current);
        if (exists) next.add(date);
        else next.delete(date);
        return { scope: ownerScope, dates: next };
      });
      if (ownerScope) {
        void updateSavedDailyNoteDate(ownerScope, date, exists).catch(
          () => undefined,
        );
      }
    },
    [ownerScope],
  );

  const replaceSavedDailyNoteDates = useCallback(
    (dates: Iterable<string>) => {
      const normalized = new Set<string>();
      for (const date of dates) {
        if (DAILY_NOTE_DATE_RE.test(date)) normalized.add(date);
      }
      setCacheState({ scope: ownerScope, dates: normalized });
      if (ownerScope) {
        void saveSavedDailyNoteDates(ownerScope, normalized).catch(
          () => undefined,
        );
      }
    },
    [ownerScope],
  );

  return (
    <VaultContext.Provider
      value={{
        adapter,
        status,
        ownerScope,
        savedDailyNoteDates,
        markDailyNoteDate,
        replaceSavedDailyNoteDates,
        registerPurgeListener: registerVaultPurgeListener,
      }}
    >
      {children}
    </VaultContext.Provider>
  );
}

export function useOptionalVault(): VaultContextValue | null {
  return useContext(VaultContext);
}

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) {
    throw new Error("useVault must be used within a VaultProvider");
  }
  return ctx;
}
