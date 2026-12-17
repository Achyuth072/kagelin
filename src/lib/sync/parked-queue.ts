"use client";

import { useSyncExternalStore } from "react";
import {
  dehydrate,
  hydrate,
  type DehydratedState,
  type QueryClient,
} from "@tanstack/react-query";
import { del, get, set } from "idb-keyval";
import { decryptField, encryptField } from "@/lib/crypto/contentCipher";
import { envelopeKeyId, type Binding } from "@/lib/crypto/envelope";
import { keyStore } from "@/lib/crypto/keyStore";
import { purgeDeviceContent } from "@/lib/crypto/purge";
import { isSelfHostedMode } from "@/lib/data";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { notify } from "@/lib/notify";
import { asyncStoragePersister } from "@/lib/query-cache-purge";

export const PARKED_QUEUE_IDB_KEY = "kanso_parked_mutations";
export const PARKED_QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const LAST_SESSION_USER_ID_KEY = "kanso_last_user_id";

export type DehydratedMutation = DehydratedState["mutations"][number];

export interface ParkedQueueRecord {
  version: 1;
  userId: string;
  count: number;
  parkedAt: number;
  mode: "sealed" | "plain";
  keyId?: string;
  ciphertext?: string;
  mutations?: DehydratedMutation[];
}

export interface ParkedQueueSummary {
  count: number;
  parkedAt: number | null;
}

const EMPTY_SUMMARY: ParkedQueueSummary = { count: 0, parkedAt: null };

let purgeEpoch = 0;
let snapshot: ParkedQueueSummary = EMPTY_SUMMARY;
let writeQueue: Promise<void> = Promise.resolve();
let inFlightParkPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function enqueue<T>(op: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(op, op);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setSummary(next: ParkedQueueSummary): void {
  if (snapshot.count === next.count && snapshot.parkedAt === next.parkedAt) {
    return;
  }
  snapshot = next;
  notifyListeners();
}

function bindingForUser(userId: string): Binding {
  return {
    userId,
    table: PARKED_QUEUE_IDB_KEY,
    column: "payload",
    rowId: userId,
  };
}

function isValidRecord(value: unknown): value is ParkedQueueRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<ParkedQueueRecord>;
  return (
    record.version === 1 &&
    typeof record.userId === "string" &&
    record.userId.length > 0 &&
    typeof record.count === "number" &&
    Number.isFinite(record.count) &&
    typeof record.parkedAt === "number" &&
    Number.isFinite(record.parkedAt) &&
    (record.mode === "sealed" || record.mode === "plain")
  );
}

function isExpiredRecord(record: ParkedQueueRecord, now = Date.now()): boolean {
  return now - record.parkedAt > PARKED_QUEUE_TTL_MS;
}

function mutationDedupeKey(mutation: DehydratedMutation): string {
  return `${JSON.stringify(mutation.mutationKey ?? null)}:${mutation.state.submittedAt}:${JSON.stringify(mutation.state.variables ?? null)}`;
}

function deduplicateMutations(
  mutations: DehydratedMutation[],
): DehydratedMutation[] {
  const seen = new Set<string>();
  const result: DehydratedMutation[] = [];
  for (const mutation of mutations) {
    const key = mutationDedupeKey(mutation);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(mutation);
  }
  return result;
}

function extractPausedFromPersisted(persisted: unknown): DehydratedMutation[] {
  if (!persisted || typeof persisted !== "object") return [];
  const clientState = (persisted as { clientState?: unknown }).clientState;
  if (!clientState || typeof clientState !== "object") return [];
  const mutations = (clientState as { mutations?: unknown }).mutations;
  if (!Array.isArray(mutations)) return [];
  return mutations.filter(
    (m): m is DehydratedMutation =>
      Boolean(m) &&
      typeof m === "object" &&
      (m as DehydratedMutation).state?.isPaused === true,
  );
}

function extractPausedFromMemory(
  queryClient: QueryClient,
): DehydratedMutation[] {
  return dehydrate(queryClient, {
    shouldDehydrateQuery: () => false,
    shouldDehydrateMutation: (mutation) => mutation.state.isPaused === true,
  }).mutations;
}

async function readValidRecordFromIdb(): Promise<ParkedQueueRecord | null> {
  const raw = await get<unknown>(PARKED_QUEUE_IDB_KEY);
  if (raw === undefined) return null;
  if (!isValidRecord(raw) || isExpiredRecord(raw) || raw.count <= 0) {
    await del(PARKED_QUEUE_IDB_KEY);
    return null;
  }
  return raw;
}

export function getLastSessionUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = localStorage.getItem(LAST_SESSION_USER_ID_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function setLastSessionUserId(userId: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LAST_SESSION_USER_ID_KEY, userId);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function clearLastSessionUserId(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LAST_SESSION_USER_ID_KEY);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export const parkedQueueStore = {
  getPurgeEpoch(): number {
    return purgeEpoch;
  },

  hydrate(): Promise<void> {
    const capturedEpoch = purgeEpoch;
    return enqueue(async () => {
      if (capturedEpoch !== purgeEpoch) return;
      const record = await readValidRecordFromIdb();
      if (capturedEpoch !== purgeEpoch) return;
      setSummary(
        record
          ? { count: record.count, parkedAt: record.parkedAt }
          : EMPTY_SUMMARY,
      );
    });
  },

  clear(): Promise<void> {
    purgeEpoch += 1;
    setSummary(EMPTY_SUMMARY);
    return enqueue(async () => {
      await del(PARKED_QUEUE_IDB_KEY);
    });
  },

  getSnapshot(): ParkedQueueSummary {
    return snapshot;
  },

  getServerSnapshot(): ParkedQueueSummary {
    return EMPTY_SUMMARY;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useParkedQueueSummary(): ParkedQueueSummary {
  return useSyncExternalStore(
    parkedQueueStore.subscribe,
    parkedQueueStore.getSnapshot,
    parkedQueueStore.getServerSnapshot,
  );
}

async function runParkAndPurge(queryClient: QueryClient): Promise<void> {
  const capturedEpoch = purgeEpoch;

  const [persistedClient] = await Promise.all([
    asyncStoragePersister.restoreClient().catch(() => undefined),
  ]);
  if (capturedEpoch !== purgeEpoch) return;

  const pausedMutations = deduplicateMutations([
    ...extractPausedFromPersisted(persistedClient),
    ...extractPausedFromMemory(queryClient),
  ]);

  if (pausedMutations.length > 0) {
    if (isSelfHostedMode()) {
      const ownerUserId = getLastSessionUserId();
      if (ownerUserId) {
        await enqueue(async () => {
          if (capturedEpoch !== purgeEpoch) return;
          const existing = await readValidRecordFromIdb();
          if (capturedEpoch !== purgeEpoch) return;

          const priorMutations =
            existing &&
            existing.mode === "plain" &&
            existing.userId === ownerUserId &&
            Array.isArray(existing.mutations)
              ? existing.mutations
              : [];
          const merged = deduplicateMutations([
            ...priorMutations,
            ...pausedMutations,
          ]);
          const parkedAt = Date.now();
          const record: ParkedQueueRecord = {
            version: 1,
            userId: ownerUserId,
            count: merged.length,
            parkedAt,
            mode: "plain",
            mutations: merged,
          };
          await set(PARKED_QUEUE_IDB_KEY, record);
          setSummary({ count: record.count, parkedAt: record.parkedAt });
        });
      }
    } else {
      const ownerUserId = await keyStore.loadUserId();
      if (capturedEpoch !== purgeEpoch) return;
      const keyring = ownerUserId
        ? await keyStore.loadKeyring(ownerUserId, { fresh: true })
        : null;
      if (capturedEpoch !== purgeEpoch) return;

      if (ownerUserId && keyring) {
        await enqueue(async () => {
          if (capturedEpoch !== purgeEpoch) return;
          const existing = await readValidRecordFromIdb();
          if (capturedEpoch !== purgeEpoch) return;

          let priorMutations: DehydratedMutation[] = [];
          if (
            existing &&
            existing.mode === "sealed" &&
            existing.userId === ownerUserId &&
            existing.keyId === keyring.keyId &&
            typeof existing.ciphertext === "string" &&
            envelopeKeyId(existing.ciphertext) === keyring.keyId
          ) {
            try {
              const plaintext = await decryptField(
                keyring.key,
                existing.ciphertext,
                bindingForUser(ownerUserId),
              );
              const parsed = JSON.parse(plaintext);
              if (Array.isArray(parsed)) {
                priorMutations = parsed as DehydratedMutation[];
              }
            } catch {
              // Discard unreadable prior parked record rather than failing the new park.
              priorMutations = [];
            }
          }

          if (capturedEpoch !== purgeEpoch) return;

          const merged = deduplicateMutations([
            ...priorMutations,
            ...pausedMutations,
          ]);
          const ciphertext = await encryptField(
            keyring.key,
            JSON.stringify(merged),
            bindingForUser(ownerUserId),
            keyring.keyId,
          );
          if (capturedEpoch !== purgeEpoch) return;

          const parkedAt = Date.now();
          const record: ParkedQueueRecord = {
            version: 1,
            userId: ownerUserId,
            count: merged.length,
            parkedAt,
            mode: "sealed",
            keyId: keyring.keyId,
            ciphertext,
          };
          await set(PARKED_QUEUE_IDB_KEY, record);
          setSummary({ count: record.count, parkedAt: record.parkedAt });
        });
      }
    }
  }

  if (capturedEpoch !== purgeEpoch) return;

  const validRecord = await enqueue(async () => {
    if (capturedEpoch !== purgeEpoch) return null;
    const record = await readValidRecordFromIdb();
    if (capturedEpoch !== purgeEpoch) return null;
    setSummary(
      record
        ? { count: record.count, parkedAt: record.parkedAt }
        : EMPTY_SUMMARY,
    );
    return record;
  });

  if (capturedEpoch !== purgeEpoch) return;

  await purgeDeviceContent(queryClient, {
    preserveParkedQueue: validRecord !== null,
  });
}

export function parkAndPurgeOnExpiredSession(
  queryClient: QueryClient,
): Promise<void> {
  if (inFlightParkPromise) return inFlightParkPromise;
  inFlightParkPromise = runParkAndPurge(queryClient).finally(() => {
    inFlightParkPromise = null;
  });
  return inFlightParkPromise;
}

export async function restoreParkedQueue(
  queryClient: QueryClient,
  userId: string,
): Promise<boolean> {
  const capturedEpoch = purgeEpoch;
  const discardRecord = async () => {
    await del(PARKED_QUEUE_IDB_KEY);
    setSummary(EMPTY_SUMMARY);
  };

  return enqueue(async () => {
    if (capturedEpoch !== purgeEpoch) return false;

    const record = await readValidRecordFromIdb();
    if (capturedEpoch !== purgeEpoch) return false;
    if (!record) {
      setSummary(EMPTY_SUMMARY);
      return false;
    }

    if (record.userId !== userId) {
      await discardRecord();
      return false;
    }

    if (record.mode === "sealed") {
      if (isSelfHostedMode()) {
        await discardRecord();
        return false;
      }

      const keyring = await keyStore.loadKeyring(userId, { fresh: true });
      if (capturedEpoch !== purgeEpoch || !keyring) return false;

      if (
        record.keyId !== keyring.keyId ||
        !record.ciphertext ||
        envelopeKeyId(record.ciphertext) !== keyring.keyId
      ) {
        await discardRecord();
        notify.warning(
          "Your unsynced offline changes were discarded because your content key was rotated",
        );
        return false;
      }

      try {
        const plaintext = await decryptField(
          keyring.key,
          record.ciphertext,
          bindingForUser(userId),
        );
        const parsed = JSON.parse(plaintext);
        if (!Array.isArray(parsed)) {
          throw new Error("Invalid parked queue payload");
        }
        if (capturedEpoch !== purgeEpoch) return false;
        hydrate(queryClient, {
          queries: [],
          mutations: parsed as DehydratedMutation[],
        });
        await discardRecord();
        return parsed.length > 0;
      } catch (err) {
        await discardRecord();
        void recordDiagnosticError(err, { context: "restoreParkedQueue" });
        notify.error("Could not restore your unsynced offline changes");
        return false;
      }
    }

    // Self-Hosted plain mode
    if (!isSelfHostedMode()) {
      await discardRecord();
      return false;
    }

    if (!Array.isArray(record.mutations) || record.mutations.length === 0) {
      await discardRecord();
      return false;
    }

    hydrate(queryClient, {
      queries: [],
      mutations: record.mutations,
    });
    await discardRecord();
    return true;
  });
}

export async function restoreAndResumeParkedQueue(
  queryClient: QueryClient,
  userId: string,
  options?: { isCancelled?: () => boolean },
): Promise<void> {
  try {
    await restoreParkedQueue(queryClient, userId);
    if (!options?.isCancelled?.()) {
      await queryClient.resumePausedMutations();
    }
  } catch (err) {
    void recordDiagnosticError(err);
  }
}
