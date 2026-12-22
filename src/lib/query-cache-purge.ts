import type { QueryClient } from "@tanstack/react-query";
import { get, set, del } from "idb-keyval";

const PERSISTED_QUERY_CACHE_KEY = "REACT_QUERY_OFFLINE_CACHE";
const PERSIST_DEBOUNCE_MS = 1000;

let pendingPersistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistClient: unknown = null;

function clearPendingPersist(): void {
  if (pendingPersistTimer !== null) {
    clearTimeout(pendingPersistTimer);
    pendingPersistTimer = null;
  }
  pendingPersistClient = null;
}

// Shared with QueryProvider so persistence and purge target the same store.
// Debounced so rapid cache updates (e.g. DnD drops) don't block the main thread
// with synchronous IndexedDB structured-clone writes mid-interaction.
export const asyncStoragePersister = {
  persistClient: async (client: unknown) => {
    pendingPersistClient = client;
    if (pendingPersistTimer !== null) {
      clearTimeout(pendingPersistTimer);
    }
    pendingPersistTimer = setTimeout(() => {
      const latest = pendingPersistClient;
      pendingPersistTimer = null;
      pendingPersistClient = null;
      if (latest !== null) {
        void set(PERSISTED_QUERY_CACHE_KEY, latest);
      }
    }, PERSIST_DEBOUNCE_MS);
  },
  restoreClient: async () => {
    return await get(PERSISTED_QUERY_CACHE_KEY);
  },
  removeClient: async () => {
    clearPendingPersist();
    await del(PERSISTED_QUERY_CACHE_KEY);
  },
};

export async function purgePersistedQueryCache(
  queryClient: QueryClient,
): Promise<void> {
  // Cancel in-flight queries so resolving fetches do not repopulate the purged cache.
  await queryClient.cancelQueries();
  queryClient.clear();
  await asyncStoragePersister.removeClient();
}
