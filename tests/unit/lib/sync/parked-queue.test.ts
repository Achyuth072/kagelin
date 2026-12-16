import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, dehydrate } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";

const idbStore = new Map<string, unknown>();
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => idbStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

const selfHostedState = { value: false };
vi.mock("@/lib/data", () => ({
  isSelfHostedMode: () => selfHostedState.value,
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    warning: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("@/lib/errors/diagnostics", () => ({
  recordDiagnosticError: vi.fn().mockResolvedValue(undefined),
}));

import { keyStore } from "@/lib/crypto/keyStore";
import { envelopeKeyId, SCHEME_V2 } from "@/lib/crypto/envelope";
import { notify } from "@/lib/notify";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import {
  LAST_SESSION_USER_ID_KEY,
  PARKED_QUEUE_IDB_KEY,
  PARKED_QUEUE_TTL_MS,
  getLastSessionUserId,
  parkAndPurgeOnExpiredSession,
  parkedQueueStore,
  restoreParkedQueue,
  setLastSessionUserId,
  useParkedQueueSummary,
  type ParkedQueueRecord,
} from "@/lib/sync/parked-queue";

const KEY_A = new Uint8Array(32).fill(7);
const KEY_B = new Uint8Array(32).fill(9);

function makePausedMutation(
  mutationKey: string[],
  variables: unknown,
  submittedAt = 1000,
) {
  return {
    mutationKey,
    mutationId: submittedAt,
    state: {
      context: {
        rollback: { kind: "createTask", clientId: "c1", parentId: null },
      },
      data: undefined,
      error: null,
      failureCount: 0,
      failureReason: null,
      isPaused: true,
      status: "pending" as const,
      variables,
      submittedAt,
    },
  };
}

function seedPersistedWithPaused(
  mutations: ReturnType<typeof makePausedMutation>[],
) {
  idbStore.set("REACT_QUERY_OFFLINE_CACHE", {
    buster: "",
    timestamp: Date.now(),
    clientState: {
      queries: [
        {
          queryKey: ["tasks"],
          state: { data: [{ id: "1", content: "Secret read" }] },
        },
      ],
      mutations,
    },
  });
}

describe("parkedQueueStore & lifecycle", () => {
  beforeEach(async () => {
    selfHostedState.value = false;
    idbStore.clear();
    localStorage.clear();
    vi.clearAllMocks();
    await keyStore.clear();
    await parkedQueueStore.clear();
  });

  it("seals paused mutations with xchacha20poly1305-v2 on Cloud E2EE, purges device content, and restores on same-user unlock", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    setLastSessionUserId("user-a");

    const pausedPersisted = makePausedMutation(
      ["createTask"],
      { content: "Buy oat milk" },
      1001,
    );
    seedPersistedWithPaused([pausedPersisted]);

    // Also include a duplicate of pausedPersisted and a distinct in-memory paused mutation
    const client = new QueryClient();
    const pausedMemory = makePausedMutation(
      ["updateTask"],
      { id: "t1", content: "Secret memory edit" },
      1002,
    );
    const dehydratedMemory = dehydrate(client);
    dehydratedMemory.mutations = [pausedPersisted, pausedMemory];

    // Hydrate into client so MutationCache has paused mutations
    const { hydrate } = await import("@tanstack/react-query");
    hydrate(client, dehydratedMemory);

    await parkAndPurgeOnExpiredSession(client);

    // Keystore and persisted query cache must be purged
    expect(await keyStore.load()).toBeNull();
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
    expect(client.getQueryCache().getAll()).toHaveLength(0);

    // Parked record must exist in IDB with zero plaintext
    const stored = idbStore.get(PARKED_QUEUE_IDB_KEY) as ParkedQueueRecord;
    expect(stored).toBeDefined();
    expect(stored.version).toBe(1);
    expect(stored.userId).toBe("user-a");
    expect(stored.mode).toBe("sealed");
    expect(stored.keyId).toBe("1");
    expect(stored.count).toBe(2);
    expect(stored.mutations).toBeUndefined();
    expect(stored.ciphertext?.startsWith(`${SCHEME_V2}:1:`)).toBe(true);
    expect(envelopeKeyId(stored.ciphertext!)).toBe("1");
    expect(JSON.stringify(stored)).not.toContain("Buy oat milk");
    expect(JSON.stringify(stored)).not.toContain("Secret memory edit");

    // Summary hook reflects parked count
    const { result } = renderHook(() => useParkedQueueSummary());
    expect(result.current.count).toBe(2);

    // Simulate user-a signing back in and unlocking
    await keyStore.save("user-a", KEY_A, "1");
    const freshClient = new QueryClient();
    let restored = false;
    await act(async () => {
      restored = await restoreParkedQueue(freshClient, "user-a");
    });

    expect(restored).toBe(true);
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(result.current.count).toBe(0);

    const restoredMutations = freshClient.getMutationCache().getAll();
    expect(restoredMutations).toHaveLength(2);
    expect(restoredMutations.map((m) => m.options.mutationKey)).toEqual([
      ["createTask"],
      ["updateTask"],
    ]);
    expect(restoredMutations[0].state.isPaused).toBe(true);
  });

  it("rejects AAD tampering when record.userId is altered", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "Private" }, 2001),
    ]);

    await parkAndPurgeOnExpiredSession(new QueryClient());

    const stored = idbStore.get(PARKED_QUEUE_IDB_KEY) as ParkedQueueRecord;
    // Tamper userId to user-b and try to restore as user-b with user-b's key
    idbStore.set(PARKED_QUEUE_IDB_KEY, { ...stored, userId: "user-b" });
    await keyStore.save("user-b", KEY_A, "1");

    const freshClient = new QueryClient();
    const restored = await restoreParkedQueue(freshClient, "user-b");

    expect(restored).toBe(false);
    expect(freshClient.getMutationCache().getAll()).toHaveLength(0);
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(recordDiagnosticError).toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalled();
  });

  it("preserves existing parked queue on repeat signed-out reload, and clears lastSessionUserId when 0 parked mutations exist", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    setLastSessionUserId("user-a");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "Task 1" }, 3001),
    ]);

    await parkAndPurgeOnExpiredSession(new QueryClient());
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(true);
    expect(getLastSessionUserId()).toBe("user-a");

    // Repeat signed-out reload with empty query cache
    await parkAndPurgeOnExpiredSession(new QueryClient());
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(true);
    expect(parkedQueueStore.getSnapshot().count).toBe(1);

    // Clear parked queue, then reload signed-out with 0 mutations -> clears kanso_last_user_id
    await parkedQueueStore.clear();
    await parkAndPurgeOnExpiredSession(new QueryClient());
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(localStorage.getItem(LAST_SESSION_USER_ID_KEY)).toBeNull();
  });

  it("aborts in-flight parking if parkedQueueStore.clear() (explicit sign-out/lock) fires concurrently", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "Should be wiped" }, 4001),
    ]);

    const parkPromise = parkAndPurgeOnExpiredSession(new QueryClient());
    const clearPromise = parkedQueueStore.clear();

    await Promise.all([parkPromise, clearPromise]);

    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(parkedQueueStore.getSnapshot()).toEqual({
      count: 0,
      parkedAt: null,
    });
  });

  it("decrypts before merging back-to-back parks for the same user", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "First" }, 5001),
    ]);
    await parkAndPurgeOnExpiredSession(new QueryClient());

    // User unlocks, queues another offline edit, expires again
    await keyStore.save("user-a", KEY_A, "1");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "Second" }, 5002),
    ]);
    await parkAndPurgeOnExpiredSession(new QueryClient());

    const stored = idbStore.get(PARKED_QUEUE_IDB_KEY) as ParkedQueueRecord;
    expect(stored.count).toBe(2);

    await keyStore.save("user-a", KEY_A, "1");
    const freshClient = new QueryClient();
    await restoreParkedQueue(freshClient, "user-a");
    expect(freshClient.getMutationCache().getAll()).toHaveLength(2);
  });

  it("discards parked queue with a warning toast when content key was rotated", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "Old key task" }, 6001),
    ]);
    await parkAndPurgeOnExpiredSession(new QueryClient());

    // Key rotated to keyId "2" while signed out
    await keyStore.save("user-a", KEY_B, "2", { "1": KEY_A });
    const freshClient = new QueryClient();
    const restored = await restoreParkedQueue(freshClient, "user-a");

    expect(restored).toBe(false);
    expect(freshClient.getMutationCache().getAll()).toHaveLength(0);
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(notify.warning).toHaveBeenCalledWith(
      expect.stringContaining("content key was rotated"),
    );
  });

  it("discards parked queue when a different user unlocks", async () => {
    await keyStore.save("user-a", KEY_A, "1");
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "User A task" }, 7001),
    ]);
    await parkAndPurgeOnExpiredSession(new QueryClient());

    await keyStore.save("user-b", KEY_B, "1");
    const freshClient = new QueryClient();
    const restored = await restoreParkedQueue(freshClient, "user-b");

    expect(restored).toBe(false);
    expect(freshClient.getMutationCache().getAll()).toHaveLength(0);
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
  });

  it("expires stale parked queues older than 7 days", async () => {
    const expiredRecord: ParkedQueueRecord = {
      version: 1,
      userId: "user-a",
      count: 1,
      parkedAt: Date.now() - PARKED_QUEUE_TTL_MS - 1000,
      mode: "plain",
      mutations: [makePausedMutation(["createTask"], { content: "Old" }, 8001)],
    };
    idbStore.set(PARKED_QUEUE_IDB_KEY, expiredRecord);

    await act(async () => {
      await parkedQueueStore.hydrate();
    });

    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(parkedQueueStore.getSnapshot()).toEqual({
      count: 0,
      parkedAt: null,
    });
  });

  it("never parks plaintext on Cloud E2EE if keyStore has no key", async () => {
    // keyStore is empty (e.g. device was already locked)
    seedPersistedWithPaused([
      makePausedMutation(["createTask"], { content: "Locked edit" }, 9001),
    ]);

    await parkAndPurgeOnExpiredSession(new QueryClient());

    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
  });

  it("parks with mode plain on Self-Hosted and restores for same user", async () => {
    selfHostedState.value = true;
    setLastSessionUserId("owner-1");
    seedPersistedWithPaused([
      makePausedMutation(
        ["createTask"],
        { content: "Self-hosted edit" },
        10001,
      ),
    ]);

    await parkAndPurgeOnExpiredSession(new QueryClient());

    const stored = idbStore.get(PARKED_QUEUE_IDB_KEY) as ParkedQueueRecord;
    expect(stored.mode).toBe("plain");
    expect(stored.userId).toBe("owner-1");
    expect(stored.count).toBe(1);
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);

    const freshClient = new QueryClient();
    const restored = await restoreParkedQueue(freshClient, "owner-1");

    expect(restored).toBe(true);
    expect(freshClient.getMutationCache().getAll()).toHaveLength(1);
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
  });
});
