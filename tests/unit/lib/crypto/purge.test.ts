import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";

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

import {
  purgeDeviceContent,
  registerVaultPurgeListener,
} from "@/lib/crypto/purge";
import {
  buildRawIcsCacheKey,
  RAW_ICS_LRU_INDEX_KEY,
  rawIcsCache,
} from "@/lib/caldav/raw-ics-cache";
import {
  dailyDatesCacheKey,
  saveSavedDailyNoteDates,
} from "@/lib/vault/daily-dates-cache";
import { keyStore } from "@/lib/crypto/keyStore";
import {
  CONFLICT_COPIES_IDB_KEY,
  conflictCopyStore,
} from "@/lib/sync/conflict-copies";
import {
  LAST_SESSION_USER_ID_KEY,
  PARKED_QUEUE_IDB_KEY,
  parkedQueueStore,
  setLastSessionUserId,
} from "@/lib/sync/parked-queue";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { useUiStore } from "@/lib/store/uiStore";

vi.mock("@/lib/errors/diagnostics", () => ({
  recordDiagnosticError: vi.fn().mockResolvedValue(undefined),
}));

describe("purgeDeviceContent", () => {
  beforeEach(() => {
    idbStore.clear();
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("leaves no key, persisted query cache, or conflict copies behind after purging", async () => {
    await keyStore.save("user-a", new Uint8Array([1, 2, 3, 4]));
    await conflictCopyStore.record({
      entityType: "task",
      entityId: "task-1",
      displayTitle: "Secret task",
      losingPatch: { content: "Secret task" },
      expectedVersion: 1,
      actualVersion: 2,
    });
    useUiStore.getState().setConflictReviewOpen(true);

    const queryClient = new QueryClient();
    queryClient.setQueryData(["tasks"], [{ id: "1", content: "Buy milk" }]);
    idbStore.set("REACT_QUERY_OFFLINE_CACHE", {
      clientState: {
        queries: [
          { queryKey: ["tasks"], state: { data: [{ content: "Buy milk" }] } },
        ],
      },
    });

    await purgeDeviceContent(queryClient);

    expect(await keyStore.load()).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
    expect(idbStore.has(CONFLICT_COPIES_IDB_KEY)).toBe(false);
    expect(conflictCopyStore.getSnapshot()).toEqual([]);
    expect(useUiStore.getState().isConflictReviewOpen).toBe(false);
    expect(JSON.stringify([...idbStore.values()])).not.toContain("content");
  });

  it("closes notifications already showing decrypted text", async () => {
    const notifications = [{ close: vi.fn() }, { close: vi.fn() }];
    const registration = {
      getNotifications: vi.fn().mockResolvedValue(notifications),
    };
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registration),
      },
    });

    await purgeDeviceContent(new QueryClient());

    expect(notifications[0].close).toHaveBeenCalled();
    expect(notifications[1].close).toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("wipes parkedQueueStore and kanso_last_user_id by default", async () => {
    setLastSessionUserId("user-a");
    idbStore.set(PARKED_QUEUE_IDB_KEY, {
      version: 1,
      userId: "user-a",
      count: 1,
      parkedAt: Date.now(),
      mode: "plain",
      mutations: [],
    });
    await parkedQueueStore.hydrate();

    await purgeDeviceContent(new QueryClient());

    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(localStorage.getItem(LAST_SESSION_USER_ID_KEY)).toBeNull();
    expect(parkedQueueStore.getSnapshot()).toEqual({
      count: 0,
      parkedAt: null,
    });
  });

  it("preserves parkedQueueStore and kanso_last_user_id when preserveParkedQueue is true", async () => {
    setLastSessionUserId("user-a");
    const parkedRecord = {
      version: 1,
      userId: "user-a",
      count: 2,
      parkedAt: Date.now(),
      mode: "plain" as const,
      mutations: [],
    };
    idbStore.set(PARKED_QUEUE_IDB_KEY, parkedRecord);
    await parkedQueueStore.hydrate();
    await keyStore.save("user-a", new Uint8Array([1, 2, 3, 4]));
    idbStore.set("REACT_QUERY_OFFLINE_CACHE", { clientState: { queries: [] } });

    await purgeDeviceContent(new QueryClient(), { preserveParkedQueue: true });

    expect(await keyStore.load()).toBeNull();
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
    expect(idbStore.get(PARKED_QUEUE_IDB_KEY)).toEqual(parkedRecord);
    expect(localStorage.getItem(LAST_SESSION_USER_ID_KEY)).toBe("user-a");
    expect(parkedQueueStore.getSnapshot().count).toBe(2);
  });

  it("completes all storage wipes via Promise.allSettled even if closeDisplayedNotifications throws", async () => {
    await keyStore.save("user-a", new Uint8Array([1, 2, 3, 4]));
    idbStore.set("REACT_QUERY_OFFLINE_CACHE", { clientState: { queries: [] } });
    idbStore.set(PARKED_QUEUE_IDB_KEY, {
      version: 1,
      userId: "user-a",
      count: 1,
      parkedAt: Date.now(),
      mode: "plain",
      mutations: [],
    });
    setLastSessionUserId("user-a");

    const swError = new Error("SW registration unavailable");
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: vi.fn().mockRejectedValue(swError),
      },
    });

    await expect(
      purgeDeviceContent(new QueryClient()),
    ).resolves.toBeUndefined();

    expect(await keyStore.load()).toBeNull();
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
    expect(idbStore.has(PARKED_QUEUE_IDB_KEY)).toBe(false);
    expect(localStorage.getItem(LAST_SESSION_USER_ID_KEY)).toBeNull();
    expect(recordDiagnosticError).toHaveBeenCalledWith(swError);

    vi.unstubAllGlobals();
  });

  it("invokes registered vault purge listeners synchronously before async cleanup and supports unsubscribe", async () => {
    const events: string[] = [];
    const listener = vi.fn(() => events.push("listener"));
    const unsubscribed = vi.fn(() => events.push("unsubscribed"));
    const disposeActive = registerVaultPurgeListener(listener);
    const disposeInactive = registerVaultPurgeListener(unsubscribed);
    disposeInactive();

    const throwing = vi.fn(() => {
      events.push("throwing");
      throw new Error("editor cleanup failed");
    });
    const disposeThrowing = registerVaultPurgeListener(throwing);

    const purgePromise = purgeDeviceContent(new QueryClient());
    // Must execute synchronously before the returned promise resolves.
    expect(events).toEqual(["listener", "throwing"]);

    await purgePromise;
    expect(unsubscribed).not.toHaveBeenCalled();
    expect(recordDiagnosticError).toHaveBeenCalledTimes(1);

    disposeActive();
    disposeThrowing();
  });

  it("clears daily-dates-cache and preserves OPFS by default (memory-only)", async () => {
    await saveSavedDailyNoteDates("account:user-b", ["2026-12-26"]);
    // Also seed an unindexed entry for the explicit userId passed to purgeDeviceContent.
    idbStore.set(dailyDatesCacheKey("account:user-a"), ["2026-12-27"]);

    const getDirectory = vi.fn();
    vi.stubGlobal("navigator", {
      storage: { getDirectory },
    });

    await purgeDeviceContent(new QueryClient(), { userId: "user-a" });

    expect(idbStore.has(dailyDatesCacheKey("account:user-a"))).toBe(false);
    expect(idbStore.has(dailyDatesCacheKey("account:user-b"))).toBe(false);
    expect(getDirectory).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("deletes OPFS vault/accounts/<userId>/ only when vaultPurgeMode is delete-opfs with a valid userId", async () => {
    const removeEntry = vi.fn().mockResolvedValue(undefined);
    const accountsDir = { removeEntry };
    const vaultDir = {
      getDirectoryHandle: vi.fn().mockResolvedValue(accountsDir),
    };
    const rootDir = {
      getDirectoryHandle: vi.fn().mockResolvedValue(vaultDir),
    };
    const getDirectory = vi.fn().mockResolvedValue(rootDir);
    vi.stubGlobal("navigator", { storage: { getDirectory } });

    await purgeDeviceContent(new QueryClient(), {
      vaultPurgeMode: "delete-opfs",
      userId: null,
    });
    expect(getDirectory).not.toHaveBeenCalled();

    await purgeDeviceContent(new QueryClient(), {
      vaultPurgeMode: "delete-opfs",
      userId: "user-a",
    });

    expect(rootDir.getDirectoryHandle).toHaveBeenCalledWith("vault", {
      create: false,
    });
    expect(vaultDir.getDirectoryHandle).toHaveBeenCalledWith("accounts", {
      create: false,
    });
    expect(removeEntry).toHaveBeenCalledWith("user-a", { recursive: true });

    vi.unstubAllGlobals();
  });

  it("rejects traversal userId when vaultPurgeMode is delete-opfs without touching OPFS", async () => {
    const getDirectory = vi.fn();
    vi.stubGlobal("navigator", { storage: { getDirectory } });

    await purgeDeviceContent(new QueryClient(), {
      vaultPurgeMode: "delete-opfs",
      userId: "../guest",
    });

    expect(getDirectory).not.toHaveBeenCalled();
    expect(recordDiagnosticError).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it("clears cached CalDAV raw .ics payloads and LRU index on purge", async () => {
    await rawIcsCache.set(
      "evt-1",
      '"etag-1"',
      "BEGIN:VCALENDAR\r\nSUMMARY:Private meeting\r\nEND:VCALENDAR",
    );
    const cacheKey = buildRawIcsCacheKey("evt-1", '"etag-1"');
    expect(idbStore.has(cacheKey)).toBe(true);
    expect(idbStore.has(RAW_ICS_LRU_INDEX_KEY)).toBe(true);

    await purgeDeviceContent(new QueryClient());

    expect(idbStore.has(cacheKey)).toBe(false);
    expect(idbStore.has(RAW_ICS_LRU_INDEX_KEY)).toBe(false);
    expect(await rawIcsCache.get("evt-1", '"etag-1"')).toBeNull();
  });

  it("preserves dayClosedDate and dayClosedAnchorIds across E2EE lock purges", async () => {
    useUiStore.getState().markDayClosed("2027-01-02", ["tmw-1", "tmw-2"]);

    await purgeDeviceContent(new QueryClient());
    expect(useUiStore.getState().dayClosedDate).toBe("2027-01-02");
    expect(useUiStore.getState().dayClosedAnchorIds).toEqual([
      "tmw-1",
      "tmw-2",
    ]);
  });

  it("clears DnD live regions without mutating React-managed aria-live containers", async () => {
    const dndRegion = document.createElement("div");
    dndRegion.id = "DndLiveRegion-0";
    dndRegion.textContent = "Picked up task: Secret payroll";
    document.body.appendChild(dndRegion);

    const reactLiveRegion = document.createElement("div");
    reactLiveRegion.setAttribute("aria-live", "polite");
    const childSpan = document.createElement("span");
    childSpan.textContent = "Status";
    reactLiveRegion.appendChild(childSpan);
    document.body.appendChild(reactLiveRegion);

    try {
      await purgeDeviceContent(new QueryClient());

      expect(dndRegion.textContent).toBe("");
      expect(reactLiveRegion.contains(childSpan)).toBe(true);
      expect(childSpan.textContent).toBe("Status");
    } finally {
      dndRegion.remove();
      reactLiveRegion.remove();
    }
  });
});
