import { CalDavSyncError } from "@/lib/caldav/errors";
import { getDataAdapter, getDeploymentPolicy } from "@/lib/data";
import type { DataAdapter } from "@/lib/data/types";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import { describeError } from "@/lib/errors/describeError";
import {
  syncExternalCalendar,
  pushPendingEvents,
  withCollectionLock,
} from "./orchestrator";
import { reconcileBoundProject } from "./task-reconciler";
import { getAdapter, type SyncAdapterConfig } from "./adapter-interface";
import "./register-adapters";

const OAUTH_PROVIDERS = ["google", "outlook"];

// In-memory 429/503 per-connection cooldowns (pause automatic triggers).
const connectionCooldowns = new Map<string, number>();

export function isConnectionInCooldown(connectionId: string): boolean {
  const until = connectionCooldowns.get(connectionId);
  if (!until) return false;
  if (Date.now() >= until) {
    connectionCooldowns.delete(connectionId);
    return false;
  }
  return true;
}

export function setConnectionCooldown(
  connectionId: string,
  retryAfterMs: number,
): void {
  connectionCooldowns.set(
    connectionId,
    Date.now() + Math.max(retryAfterMs, 5_000),
  );
}

export function clearConnectionCooldowns(): void {
  connectionCooldowns.clear();
}

async function handleCalDavSyncError(
  err: unknown,
  cal: ExternalCalendar,
  dataAdapter: DataAdapter,
): Promise<void> {
  if (!(err instanceof CalDavSyncError)) return;
  if ((err.httpStatus === 429 || err.httpStatus === 503) && cal.connection_id) {
    setConnectionCooldown(cal.connection_id, err.retryAfterMs ?? 60_000);
  }
  if (err.code === "AUTH_FAILED") {
    await dataAdapter.calendar
      .updateExternalCalendar(cal.id, {
        sync_status: "error",
        sync_error: describeError(err),
      })
      .catch(() => {});
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      try {
        const value = await fn(items[idx]);
        results[idx] = { status: "fulfilled", value };
      } catch (reason) {
        results[idx] = { status: "rejected", reason };
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    worker(),
  );
  await Promise.all(workers);
  return results;
}

// In-memory token cache — avoids a server round-trip (decrypt + provider call)
// on every sync trigger. Entries are refreshed when within 5 min of expiry.
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const tokenCache = new Map<
  string,
  { accessToken: string; expiresAt: number }
>();

export function clearTokenCache(): void {
  tokenCache.clear();
}

async function getCachedToken(
  userId: string,
  provider: string,
): Promise<string> {
  const cacheKey = userId ? `${userId}:${provider}` : null;
  if (cacheKey) {
    const cached = tokenCache.get(cacheKey);
    if (cached && cached.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
      return cached.accessToken;
    }
  }
  const res = await fetch(
    `/api/calendar/token?provider=${encodeURIComponent(provider)}`,
  );
  if (!res.ok) throw new Error(`${provider} needs reconnecting`);
  const { access_token, expires_at } = (await res.json()) as {
    access_token: string;
    expires_at: number;
  };
  if (cacheKey) {
    tokenCache.set(cacheKey, {
      accessToken: access_token,
      expiresAt: expires_at,
    });
  }
  return access_token;
}

export interface RunSyncSummary {
  configured: number;
  created: number;
  updated: number;
  archived: number;
  pushed: number;
  errors: string[];
}

/**
 * Human-readable summary line for a completed sync. Reports every kind of change
 * (not just created/pushed) and says "up to date" when a sync ran cleanly with
 * nothing to do — so "0 pulled, 0 pushed" never looks like a failure.
 */
export function formatSyncSummary(s: RunSyncSummary): string {
  const parts: string[] = [];
  if (s.created) parts.push(`${s.created} added`);
  if (s.updated) parts.push(`${s.updated} updated`);
  if (s.archived) parts.push(`${s.archived} removed`);
  if (s.pushed) parts.push(`${s.pushed} pushed`);
  return parts.length
    ? `Synced — ${parts.join(", ")}`
    : "Calendar is up to date";
}

/** Resolve one access token per OAuth provider in the set, deduplicated + parallel. */
async function mintTokens(
  userId: string,
  providers: string[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const oauth = [
    ...new Set(providers.filter((p) => OAUTH_PROVIDERS.includes(p))),
  ];
  await Promise.all(
    oauth.map(async (provider) => {
      result.set(provider, await getCachedToken(userId, provider));
    }),
  );
  return result;
}

/**
 * Full sync (pull + push) of every sync-enabled external calendar. OAuth
 * providers get a fresh access token; CalDAV falls through with no extra config.
 */
export async function runCalendarSync(options?: {
  manual?: boolean;
}): Promise<RunSyncSummary> {
  const dataAdapter = getDataAdapter();
  const allCalendars = await dataAdapter.calendar.listExternalCalendars();
  const list = allCalendars.filter((c) => {
    if (!c.sync_enabled) return false;
    if (
      !options?.manual &&
      c.connection_id &&
      isConnectionInCooldown(c.connection_id)
    ) {
      return false;
    }
    return true;
  });

  const summary: RunSyncSummary = {
    configured: list.length,
    created: 0,
    updated: 0,
    archived: 0,
    pushed: 0,
    errors: [],
  };
  if (!list.length) return summary;

  const userId = (await dataAdapter.auth.getUserId()) ?? "";
  const tokens = await mintTokens(
    userId,
    list.map((c) => c.provider),
  );
  const concurrency = getDeploymentPolicy().isSelfHosted ? 2 : 3;

  const results = await runWithConcurrency(list, concurrency, async (cal) => {
    try {
      if (cal.component_type === "vtodo") {
        const res = await reconcileBoundProject(cal, dataAdapter);
        return {
          created: res.created,
          updated: res.updated,
          archived: res.deleted,
          pushed: res.pushed,
          errors: [] as string[],
          newSyncToken: res.newSyncToken,
        };
      }

      const config: Partial<SyncAdapterConfig> = {};
      if (OAUTH_PROVIDERS.includes(cal.provider)) {
        const token = tokens.get(cal.provider);
        if (!token) throw new Error(`${cal.provider} needs reconnecting`);
        config.accessToken = token;
      }
      return await syncExternalCalendar(cal.id, config);
    } catch (err) {
      await handleCalDavSyncError(err, cal, dataAdapter);
      throw err;
    }
  });

  for (const r of results) {
    if (r.status === "fulfilled") {
      summary.created += r.value.created;
      summary.updated += r.value.updated;
      summary.archived += r.value.archived;
      summary.pushed += r.value.pushed;
      summary.errors.push(...r.value.errors);
    } else {
      summary.errors.push(
        r.reason instanceof Error ? r.reason.message : String(r.reason),
      );
    }
  }

  return summary;
}

/**
 * Push-only flush of locally-queued changes (sync_state IS NOT NULL) to every
 * bidirectional OAuth calendar. No pull — used by the debounced post-edit trigger
 * so a quick edit reaches the provider without paying for a full sync.
 */
export async function runCalendarPush(): Promise<RunSyncSummary> {
  const dataAdapter = getDataAdapter();
  const allCalendars = await dataAdapter.calendar.listExternalCalendars();
  const list = allCalendars.filter(
    (c) =>
      c.sync_enabled &&
      c.sync_direction === "bidirectional" &&
      !(c.connection_id && isConnectionInCooldown(c.connection_id)),
  );

  const summary: RunSyncSummary = {
    configured: list.length,
    created: 0,
    updated: 0,
    archived: 0,
    pushed: 0,
    errors: [],
  };
  if (!list.length) return summary;

  const userId = (await dataAdapter.auth.getUserId()) ?? "";
  const tokens = await mintTokens(
    userId,
    list.map((c) => c.provider),
  );
  const concurrency = getDeploymentPolicy().isSelfHosted ? 2 : 3;

  const results = await runWithConcurrency(list, concurrency, async (cal) => {
    try {
      if (cal.component_type === "vtodo") {
        const res = await reconcileBoundProject(cal, dataAdapter);
        return { pushed: res.pushed, errors: [] as string[] };
      }

      const config: SyncAdapterConfig = { externalCalendar: cal };
      if (OAUTH_PROVIDERS.includes(cal.provider)) {
        const token = tokens.get(cal.provider);
        if (!token) throw new Error(`${cal.provider} needs reconnecting`);
        config.accessToken = token;
      }
      const adapter = getAdapter(cal.provider);
      await adapter.initialize(config);
      return await withCollectionLock(cal.id, () =>
        pushPendingEvents(cal, adapter),
      );
    } catch (err) {
      await handleCalDavSyncError(err, cal, dataAdapter);
      throw err;
    }
  });

  for (const r of results) {
    if (r.status === "fulfilled") {
      summary.pushed += r.value.pushed;
      summary.errors.push(...r.value.errors);
    } else {
      summary.errors.push(
        r.reason instanceof Error ? r.reason.message : String(r.reason),
      );
    }
  }

  return summary;
}
