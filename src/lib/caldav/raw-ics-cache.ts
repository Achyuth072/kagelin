import { del, get, set } from "idb-keyval";

export const RAW_ICS_CACHE_KEY_PREFIX = "caldav-ics:";
export const RAW_ICS_LRU_INDEX_KEY = "caldav-ics:__lru__";
export const MAX_RAW_ICS_CACHE_ENTRIES = 2000;
export const MAX_RAW_ICS_ENTRY_BYTES = 64 * 1024;

const textEncoder = new TextEncoder();

/**
 * Strips weak-validator prefix (`W/`) and surrounding quotes from an HTTP ETag.
 */
export function normalizeEtag(etag: string): string {
  const trimmed = etag.trim();
  const withoutWeak =
    trimmed.startsWith("W/") || trimmed.startsWith("w/")
      ? trimmed.slice(2).trim()
      : trimmed;
  if (
    withoutWeak.length >= 2 &&
    withoutWeak.startsWith('"') &&
    withoutWeak.endsWith('"')
  ) {
    return withoutWeak.slice(1, -1);
  }
  return withoutWeak;
}

export function buildRawIcsCacheKey(uid: string, etag: string): string {
  return `${RAW_ICS_CACHE_KEY_PREFIX}${uid}:${normalizeEtag(etag)}`;
}

export function hasAttachProperty(ics: string): boolean {
  return /(?:^|\r?\n)ATTACH(?:[;: ])/i.test(ics);
}

export interface RawIcsCache {
  get(uid: string, etag: string): Promise<string | null>;
  set(uid: string, etag: string, ics: string): Promise<boolean>;
  delete(uid: string, etag: string): Promise<void>;
  clear(): Promise<void>;
}

export interface RawIcsCacheOptions {
  maxEntries?: number;
  maxBytes?: number;
}

async function readLruIndex(): Promise<string[]> {
  const raw = await get<unknown>(RAW_ICS_LRU_INDEX_KEY);
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Ephemeral browser IndexedDB cache for raw `.ics` payloads used by Fetch-Patch-Put.
 * Skips items with `ATTACH` or >64 KB and enforces a 2,000-entry LRU cap.
 */
export function createRawIcsCache(
  options: RawIcsCacheOptions = {},
): RawIcsCache {
  const maxEntries = options.maxEntries ?? MAX_RAW_ICS_CACHE_ENTRIES;
  const maxBytes = options.maxBytes ?? MAX_RAW_ICS_ENTRY_BYTES;

  async function touchKey(key: string): Promise<string[]> {
    const index = await readLruIndex();
    const filtered = index.filter((entry) => entry !== key);
    filtered.push(key);
    return filtered;
  }

  async function withIndexedDbFallback<T>(
    fn: () => Promise<T>,
    fallback: T,
  ): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (typeof indexedDB === "undefined" && err instanceof ReferenceError) {
        return fallback;
      }
      throw err;
    }
  }

  return {
    async get(uid: string, etag: string): Promise<string | null> {
      const normalized = normalizeEtag(etag);
      if (!uid || !normalized) return null;
      const key = buildRawIcsCacheKey(uid, normalized);
      return withIndexedDbFallback(async () => {
        const value = await get<unknown>(key);
        if (typeof value !== "string") return null;

        const updatedIndex = await touchKey(key);
        await set(RAW_ICS_LRU_INDEX_KEY, updatedIndex);
        return value;
      }, null);
    },

    async set(uid: string, etag: string, ics: string): Promise<boolean> {
      const normalized = normalizeEtag(etag);
      if (!uid || !normalized) return false;
      if (hasAttachProperty(ics)) return false;
      if (textEncoder.encode(ics).byteLength > maxBytes) return false;

      const key = buildRawIcsCacheKey(uid, normalized);
      return withIndexedDbFallback(async () => {
        await set(key, ics);

        const updatedIndex = await touchKey(key);
        while (updatedIndex.length > maxEntries) {
          const evicted = updatedIndex.shift();
          if (evicted) {
            await del(evicted);
          }
        }
        await set(RAW_ICS_LRU_INDEX_KEY, updatedIndex);
        return true;
      }, false);
    },

    async delete(uid: string, etag: string): Promise<void> {
      const normalized = normalizeEtag(etag);
      if (!uid || !normalized) return;
      const key = buildRawIcsCacheKey(uid, normalized);
      await withIndexedDbFallback(async () => {
        await del(key);
        const index = await readLruIndex();
        await set(
          RAW_ICS_LRU_INDEX_KEY,
          index.filter((entry) => entry !== key),
        );
      }, undefined);
    },

    async clear(): Promise<void> {
      await withIndexedDbFallback(async () => {
        const index = await readLruIndex();
        for (const key of index) {
          await del(key);
        }
        await del(RAW_ICS_LRU_INDEX_KEY);
      }, undefined);
    },
  };
}

export const rawIcsCache = createRawIcsCache();
