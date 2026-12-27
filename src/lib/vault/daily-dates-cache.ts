import { del, get, set } from "idb-keyval";
import type { VaultOwner } from "./opfs-adapter";

const DAILY_DATES_KEY_PREFIX = "vault:daily-dates:";
const DAILY_DATES_INDEX_KEY = "vault:daily-dates:__index__";
export const DAILY_NOTE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getVaultOwnerScope(owner: VaultOwner): string {
  return owner.kind === "guest" ? "guest" : `account:${owner.userId.trim()}`;
}

export function dailyDatesCacheKey(ownerScope: string): string {
  return `${DAILY_DATES_KEY_PREFIX}${ownerScope}`;
}

function normalizeDates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string" && DAILY_NOTE_DATE_RE.test(item)) {
      valid.add(item);
    }
  }
  return Array.from(valid).sort();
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

async function readIndex(): Promise<string[]> {
  const raw = await get<unknown>(DAILY_DATES_INDEX_KEY);
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : [];
}

export async function loadSavedDailyNoteDates(
  ownerScope: string,
): Promise<string[]> {
  if (!ownerScope) return [];
  return withIndexedDbFallback(
    async () =>
      normalizeDates(await get<unknown>(dailyDatesCacheKey(ownerScope))),
    [],
  );
}

export async function saveSavedDailyNoteDates(
  ownerScope: string,
  dates: Iterable<string>,
): Promise<string[]> {
  if (!ownerScope) return [];
  const normalized = normalizeDates(Array.from(dates));
  const key = dailyDatesCacheKey(ownerScope);
  return withIndexedDbFallback(async () => {
    await set(key, normalized);
    const index = await readIndex();
    if (!index.includes(key)) {
      index.push(key);
      await set(DAILY_DATES_INDEX_KEY, index);
    }
    return normalized;
  }, normalized);
}

export async function updateSavedDailyNoteDate(
  ownerScope: string,
  date: string,
  exists: boolean,
): Promise<string[]> {
  if (!ownerScope) return [];
  const current = await loadSavedDailyNoteDates(ownerScope);
  if (!DAILY_NOTE_DATE_RE.test(date)) return current;
  const next = new Set(current);
  if (exists) next.add(date);
  else next.delete(date);
  return saveSavedDailyNoteDates(ownerScope, next);
}

export async function clearDailyDatesCache(
  ownerScope?: string | null,
): Promise<void> {
  await withIndexedDbFallback(async () => {
    if (ownerScope) {
      const key = dailyDatesCacheKey(ownerScope);
      await del(key);
      const index = await readIndex();
      const remaining = index.filter((entry) => entry !== key);
      if (remaining.length === 0) {
        await del(DAILY_DATES_INDEX_KEY);
      } else if (remaining.length !== index.length) {
        await set(DAILY_DATES_INDEX_KEY, remaining);
      }
      return;
    }

    const index = await readIndex();
    for (const key of index) {
      await del(key);
    }
    await del(DAILY_DATES_INDEX_KEY);
  }, undefined);
}
