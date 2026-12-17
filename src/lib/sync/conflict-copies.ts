"use client";

import { useSyncExternalStore } from "react";
import { del, get, set } from "idb-keyval";
import type { VersionedEntityType } from "@/lib/data/errors";
import { useUiStore } from "@/lib/store/uiStore";

export const CONFLICT_COPIES_IDB_KEY = "kanso_conflict_copies";
export const CONFLICT_COPY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface ConflictCopy {
  key: string;
  entityType: VersionedEntityType;
  entityId: string;
  displayTitle: string;
  losingPatch: Record<string, unknown>;
  includesToggle: boolean;
  expectedVersion: number;
  actualVersion: number | null;
  detectedAt: number;
  updatedAt: number;
}

export interface RecordConflictCopyInput {
  entityType: VersionedEntityType;
  entityId: string;
  displayTitle: string;
  losingPatch: Record<string, unknown>;
  includesToggle?: boolean;
  expectedVersion: number;
  actualVersion: number | null;
}

const EMPTY_SNAPSHOT: ConflictCopy[] = [];

let purgeEpoch = 0;
let hydrated = false;
const memoryMap = new Map<string, ConflictCopy>();
let snapshot: ConflictCopy[] = EMPTY_SNAPSHOT;
let writeQueue: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

export const VERSIONED_ENTITY_META: Record<
  VersionedEntityType,
  { label: string; titleField: string; queryPrefixes: string[] }
> = {
  task: {
    label: "Task",
    titleField: "content",
    queryPrefixes: [
      "tasks",
      "task",
      "subtasks",
      "calendar-tasks",
      "focus-tasks",
    ],
  },
  habit: {
    label: "Habit",
    titleField: "name",
    queryPrefixes: ["habits"],
  },
  project: {
    label: "Project",
    titleField: "name",
    queryPrefixes: ["projects"],
  },
  event: {
    label: "Event",
    titleField: "title",
    queryPrefixes: ["calendar-events", "calendar-tasks"],
  },
};

export function buildConflictCopyKey(
  entityType: VersionedEntityType,
  entityId: string,
): string {
  return `${entityType}:${entityId}`;
}

function extractDisplayTitleFromPatch(
  entityType: VersionedEntityType,
  patch: Record<string, unknown>,
): string | null {
  const candidate = patch[VERSIONED_ENTITY_META[entityType].titleField];
  if (typeof candidate === "string" && candidate.trim().length > 0) {
    return candidate.trim();
  }
  return null;
}

function rebuildSnapshot(): void {
  if (memoryMap.size === 0) {
    snapshot = EMPTY_SNAPSHOT;
    return;
  }
  snapshot = Array.from(memoryMap.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function pruneExpiredFromMap(now = Date.now()): boolean {
  let changed = false;
  for (const [key, entry] of memoryMap.entries()) {
    if (now - entry.updatedAt > CONFLICT_COPY_TTL_MS) {
      memoryMap.delete(key);
      changed = true;
    }
  }
  return changed;
}

function enqueue<T>(op: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(op, op);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function persistCurrentMap(capturedEpoch: number): Promise<void> {
  if (capturedEpoch !== purgeEpoch) return;
  if (memoryMap.size === 0) {
    await del(CONFLICT_COPIES_IDB_KEY);
    return;
  }
  await set(CONFLICT_COPIES_IDB_KEY, snapshot);
}

async function ensureHydratedInternal(capturedEpoch: number): Promise<void> {
  if (capturedEpoch !== purgeEpoch) return;

  if (hydrated) {
    if (pruneExpiredFromMap()) {
      rebuildSnapshot();
      notifyListeners();
      await persistCurrentMap(capturedEpoch);
    }
    return;
  }

  const stored = await get<ConflictCopy[]>(CONFLICT_COPIES_IDB_KEY);
  if (capturedEpoch !== purgeEpoch) return;

  memoryMap.clear();
  const now = Date.now();
  let prunedOnLoad = false;

  if (Array.isArray(stored)) {
    for (const entry of stored) {
      if (!entry || typeof entry.key !== "string") continue;
      if (now - entry.updatedAt > CONFLICT_COPY_TTL_MS) {
        prunedOnLoad = true;
        continue;
      }
      memoryMap.set(entry.key, entry);
    }
  }

  hydrated = true;
  rebuildSnapshot();
  notifyListeners();

  if (prunedOnLoad) {
    await persistCurrentMap(capturedEpoch);
  }
}

function enqueueWrite(mutate: () => boolean): Promise<void> {
  const capturedEpoch = purgeEpoch;
  return enqueue(async () => {
    if (capturedEpoch !== purgeEpoch) return;
    await ensureHydratedInternal(capturedEpoch);
    if (capturedEpoch !== purgeEpoch) return;

    if (!mutate()) return;

    rebuildSnapshot();
    notifyListeners();
    await persistCurrentMap(capturedEpoch);
  });
}

export const conflictCopyStore = {
  hydrate(): Promise<void> {
    const capturedEpoch = purgeEpoch;
    return enqueue(() => ensureHydratedInternal(capturedEpoch));
  },

  record(input: RecordConflictCopyInput): Promise<void> {
    return enqueueWrite(() => {
      const key = buildConflictCopyKey(input.entityType, input.entityId);
      const now = Date.now();
      const existing = memoryMap.get(key);
      const patchTitle = extractDisplayTitleFromPatch(
        input.entityType,
        input.losingPatch,
      );

      if (existing) {
        memoryMap.set(key, {
          ...existing,
          displayTitle:
            patchTitle ?? (existing.displayTitle || input.displayTitle),
          losingPatch: {
            ...existing.losingPatch,
            ...input.losingPatch,
          },
          includesToggle:
            existing.includesToggle || Boolean(input.includesToggle),
          actualVersion: input.actualVersion,
          updatedAt: now,
        });
      } else {
        memoryMap.set(key, {
          key,
          entityType: input.entityType,
          entityId: input.entityId,
          displayTitle: patchTitle ?? input.displayTitle,
          losingPatch: { ...input.losingPatch },
          includesToggle: Boolean(input.includesToggle),
          expectedVersion: input.expectedVersion,
          actualVersion: input.actualVersion,
          detectedAt: now,
          updatedAt: now,
        });
      }

      return true;
    });
  },

  narrow(
    entityType: VersionedEntityType,
    entityId: string,
    nextPatch: Record<string, unknown>,
    nextActualVersion?: number | null,
  ): Promise<void> {
    return enqueueWrite(() => {
      const key = buildConflictCopyKey(entityType, entityId);
      const existing = memoryMap.get(key);
      if (!existing) return false;

      memoryMap.set(key, {
        ...existing,
        losingPatch: { ...nextPatch },
        actualVersion:
          nextActualVersion !== undefined
            ? nextActualVersion
            : existing.actualVersion,
        updatedAt: Date.now(),
      });

      return true;
    });
  },

  remove(entityType: VersionedEntityType, entityId: string): Promise<void> {
    return enqueueWrite(() => {
      const key = buildConflictCopyKey(entityType, entityId);
      return memoryMap.delete(key);
    });
  },

  clear(): Promise<void> {
    purgeEpoch += 1;
    hydrated = false;
    memoryMap.clear();
    rebuildSnapshot();
    notifyListeners();
    useUiStore.getState().setConflictReviewOpen(false);

    return enqueue(async () => {
      await del(CONFLICT_COPIES_IDB_KEY);
    });
  },

  getSnapshot(): ConflictCopy[] {
    return snapshot;
  },

  getServerSnapshot(): ConflictCopy[] {
    return EMPTY_SNAPSHOT;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useConflictCopies(): ConflictCopy[] {
  return useSyncExternalStore(
    conflictCopyStore.subscribe,
    conflictCopyStore.getSnapshot,
    conflictCopyStore.getServerSnapshot,
  );
}
