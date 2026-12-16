import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const { idbStore, deferredGets } = vi.hoisted(() => ({
  idbStore: new Map<string, unknown>(),
  deferredGets: [] as Array<{
    resolve: (val: unknown) => void;
  }>,
}));

let deferNextGet = false;

vi.mock("idb-keyval", () => ({
  get: vi.fn((key: string) => {
    if (deferNextGet) {
      deferNextGet = false;
      return new Promise((resolve) => {
        deferredGets.push({ resolve });
      });
    }
    return Promise.resolve(idbStore.get(key));
  }),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

import {
  CONFLICT_COPIES_IDB_KEY,
  CONFLICT_COPY_TTL_MS,
  conflictCopyStore,
  useConflictCopies,
  type ConflictCopy,
} from "@/lib/sync/conflict-copies";
import { useUiStore } from "@/lib/store/uiStore";

describe("conflictCopyStore", () => {
  beforeEach(async () => {
    deferNextGet = false;
    deferredGets.length = 0;
    idbStore.clear();
    await conflictCopyStore.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("persists outside REACT_QUERY_OFFLINE_CACHE and notifies useConflictCopies", async () => {
    const { result } = renderHook(() => useConflictCopies());
    expect(result.current).toEqual([]);

    await act(async () => {
      await conflictCopyStore.record({
        entityType: "task",
        entityId: "task-1",
        displayTitle: "Write docs",
        losingPatch: { content: "Write docs", priority: 1 },
        expectedVersion: 1,
        actualVersion: 2,
      });
    });

    expect(result.current).toHaveLength(1);
    expect(result.current[0]).toMatchObject({
      key: "task:task-1",
      entityType: "task",
      entityId: "task-1",
      displayTitle: "Write docs",
      losingPatch: { content: "Write docs", priority: 1 },
      includesToggle: false,
      expectedVersion: 1,
      actualVersion: 2,
    });
    expect(idbStore.has(CONFLICT_COPIES_IDB_KEY)).toBe(true);
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
  });

  it("coalesces multiple rejections for the same record in replay order", async () => {
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "task-1",
      displayTitle: "Original",
      losingPatch: { content: "Edit A", priority: 2 },
      includesToggle: false,
      expectedVersion: 1,
      actualVersion: 2,
    });

    vi.advanceTimersByTime(1000);

    await conflictCopyStore.record({
      entityType: "task",
      entityId: "task-1",
      displayTitle: "Task",
      losingPatch: { is_completed: true },
      includesToggle: true,
      expectedVersion: 1,
      actualVersion: 3,
    });

    const items = conflictCopyStore.getSnapshot();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      key: "task:task-1",
      displayTitle: "Edit A",
      losingPatch: { content: "Edit A", priority: 2, is_completed: true },
      includesToggle: true,
      expectedVersion: 1,
      actualVersion: 3,
    });
    expect(items[0].updatedAt).toBeGreaterThan(items[0].detectedAt);
  });

  it("prunes entries older than 7 days on hydration", async () => {
    const now = Date.now();
    const expired: ConflictCopy = {
      key: "project:p-old",
      entityType: "project",
      entityId: "p-old",
      displayTitle: "Stale Project",
      losingPatch: { name: "Stale Project" },
      includesToggle: false,
      expectedVersion: 1,
      actualVersion: 2,
      detectedAt: now - CONFLICT_COPY_TTL_MS - 10_000,
      updatedAt: now - CONFLICT_COPY_TTL_MS - 1,
    };
    const fresh: ConflictCopy = {
      key: "project:p-fresh",
      entityType: "project",
      entityId: "p-fresh",
      displayTitle: "Fresh Project",
      losingPatch: { name: "Fresh Project" },
      includesToggle: false,
      expectedVersion: 1,
      actualVersion: 2,
      detectedAt: now - 1000,
      updatedAt: now - 1000,
    };

    idbStore.set(CONFLICT_COPIES_IDB_KEY, [expired, fresh]);
    await conflictCopyStore.hydrate();

    const items = conflictCopyStore.getSnapshot();
    expect(items.map((i) => i.entityId)).toEqual(["p-fresh"]);
    const persisted = idbStore.get(CONFLICT_COPIES_IDB_KEY) as ConflictCopy[];
    expect(persisted.map((i) => i.entityId)).toEqual(["p-fresh"]);
  });

  it("narrows and removes conflict copies", async () => {
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "task-1",
      displayTitle: "Task 1",
      losingPatch: { content: "New", is_completed: true },
      includesToggle: true,
      expectedVersion: 1,
      actualVersion: 2,
    });

    await conflictCopyStore.narrow("task", "task-1", { is_completed: true }, 3);
    expect(conflictCopyStore.getSnapshot()[0]).toMatchObject({
      losingPatch: { is_completed: true },
      actualVersion: 3,
      includesToggle: true,
    });

    await conflictCopyStore.remove("task", "task-1");
    expect(conflictCopyStore.getSnapshot()).toEqual([]);
    expect(idbStore.has(CONFLICT_COPIES_IDB_KEY)).toBe(false);
  });

  it("prevents in-flight hydrate/record from leaking after clear() via purgeEpoch", async () => {
    const staleEntry: ConflictCopy = {
      key: "habit:h-1",
      entityType: "habit",
      entityId: "h-1",
      displayTitle: "Run",
      losingPatch: { name: "Run 5k" },
      includesToggle: false,
      expectedVersion: 1,
      actualVersion: 2,
      detectedAt: Date.now(),
      updatedAt: Date.now(),
    };
    idbStore.set(CONFLICT_COPIES_IDB_KEY, [staleEntry]);

    useUiStore.getState().setConflictReviewOpen(true);

    // Start an async hydrate that stalls on idb-keyval get()
    deferNextGet = true;
    const hydratePromise = conflictCopyStore.hydrate();
    await Promise.resolve();

    // Immediately call clear() before get() resolves
    const clearPromise = conflictCopyStore.clear();

    expect(conflictCopyStore.getSnapshot()).toEqual([]);
    expect(useUiStore.getState().isConflictReviewOpen).toBe(false);

    // Resolve the stale get() from before clear()
    expect(deferredGets).toHaveLength(1);
    deferredGets[0].resolve([staleEntry]);

    await hydratePromise;
    await clearPromise;

    expect(conflictCopyStore.getSnapshot()).toEqual([]);
    expect(idbStore.has(CONFLICT_COPIES_IDB_KEY)).toBe(false);
  });

  it("excludes isConflictReviewOpen from useUiStore persisted partialize and merge", () => {
    useUiStore.getState().setConflictReviewOpen(true);
    const persistApi = useUiStore.persist;
    const options = persistApi.getOptions();

    const partialized = options.partialize?.(useUiStore.getState()) as Record<
      string,
      unknown
    >;
    expect("isConflictReviewOpen" in partialized).toBe(false);
    expect("setConflictReviewOpen" in partialized).toBe(false);

    const merged = options.merge?.(
      { isConflictReviewOpen: true },
      { ...useUiStore.getState(), isConflictReviewOpen: false },
    );
    expect(merged?.isConflictReviewOpen).toBe(false);
  });
});
