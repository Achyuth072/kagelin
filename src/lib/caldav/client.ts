import type { DiscoveredCalendar } from "@/lib/types/external-calendar";
import {
  CalDavSyncError,
  normalizeRetryAfterMs,
  type CalDavErrorCode,
  type CalDavMethod,
  type CalDavPhase,
} from "./errors";
import { normalizeEtag } from "./raw-ics-cache";
import {
  buildCalendarMultigetXml,
  buildCalendarQueryXml,
  buildPropfindCollectionMetaXml,
  buildPropfindEtagsXml,
  buildSyncCollectionReportXml,
  normalizeDavHref,
  parseDavError,
  parseMultiStatus,
  parseSyncCollectionToken,
} from "./xml";

export interface CalDavTransportConfig {
  proxyBasePath?: string;
  connectionId: string;
  fetchFn?: typeof fetch;
  multigetChunkSize?: number;
}

export interface CollectionMeta {
  ctag?: string;
  syncToken?: string;
}

export interface CalDavObject {
  href: string;
  etag: string;
  ics: string;
  lastModified?: string;
}

export interface SyncCollectionResult {
  items: CalDavObject[];
  deletedHrefs: string[];
  syncToken?: string;
  fallbackUsed: boolean;
}

export interface QueryCollectionResult {
  items: CalDavObject[];
  syncToken?: string;
}

export interface PutObjectPrecondition {
  ifMatch?: string;
  ifNoneMatch?: "*";
}

export interface PutObjectResult {
  href: string;
  etag: string;
}

export interface CalDavTransport {
  fetchCollectionMeta(collectionPath: string): Promise<CollectionMeta>;
  syncCollection(
    collectionPath: string,
    syncToken: string,
  ): Promise<SyncCollectionResult>;
  queryCollection(
    collectionPath: string,
    componentType: "VEVENT" | "VTODO",
    timeRange?: { start: string; end: string },
  ): Promise<QueryCollectionResult>;
  getObject(href: string): Promise<CalDavObject>;
  putObject(
    href: string,
    ics: string,
    precondition?: PutObjectPrecondition,
  ): Promise<PutObjectResult>;
  deleteObject(href: string, ifMatch?: string): Promise<void>;
}

const DEFAULT_PROXY_BASE_PATH = "/api/caldav/proxy";
const DEFAULT_MULTIGET_CHUNK_SIZE = 40;
const MIN_MULTIGET_CHUNK_SIZE = 25;
const MAX_MULTIGET_CHUNK_SIZE = 50;

function clampChunkSize(size?: number): number {
  const raw = size ?? DEFAULT_MULTIGET_CHUNK_SIZE;
  return Math.max(
    MIN_MULTIGET_CHUNK_SIZE,
    Math.min(MAX_MULTIGET_CHUNK_SIZE, raw),
  );
}

function chunkHrefs(hrefs: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < hrefs.length; i += size) {
    chunks.push(hrefs.slice(i, i + size));
  }
  return chunks;
}

function buildProxyUrl(
  proxyBasePath: string,
  connectionId: string,
  targetHref: string,
): string {
  const base = proxyBasePath.replace(/\/+$/, "");
  const normalized = normalizeDavHref(targetHref);
  return `${base}/${encodeURIComponent(connectionId)}${normalized}`;
}

function formatIfMatchHeader(etag: string): string {
  if (etag.trim() === "*") return "*";
  return `"${normalizeEtag(etag)}"`;
}

function mapStatusToErrorCode(
  status: number,
  davErrorTag: string | null,
): CalDavErrorCode {
  if (davErrorTag === "valid-sync-token") return "SYNC_TOKEN_EXPIRED";
  switch (status) {
    case 401:
      return "AUTH_FAILED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 405:
    case 501:
      return "METHOD_NOT_SUPPORTED";
    case 412:
      return "PRECONDITION_FAILED";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return "HTTP_ERROR";
  }
}

async function buildHttpError(
  response: Response,
  method: CalDavMethod,
  phase: CalDavPhase,
  fallbackUsed?: boolean,
): Promise<CalDavSyncError> {
  const contentType = response.headers.get("content-type") ?? "";
  let davErrorTag: string | undefined;
  if (contentType.includes("xml")) {
    const body = await response.text().catch(() => "");
    davErrorTag = parseDavError(body) ?? undefined;
  }

  const retryAfterMs = normalizeRetryAfterMs(
    response.headers.get("retry-after"),
  );
  const correlationId =
    response.headers.get("x-correlation-id") ??
    response.headers.get("x-request-id") ??
    undefined;

  return new CalDavSyncError({
    code: mapStatusToErrorCode(response.status, davErrorTag ?? null),
    httpStatus: response.status,
    davErrorTag,
    method,
    phase,
    fallbackUsed,
    retryAfterMs,
    correlationId,
  });
}

function shouldFallbackFromSyncCollection(err: CalDavSyncError): boolean {
  if (err.davErrorTag === "valid-sync-token") return true;
  if (
    err.code === "SYNC_TOKEN_EXPIRED" ||
    err.code === "METHOD_NOT_SUPPORTED"
  ) {
    return true;
  }
  return (
    err.httpStatus === 403 || err.httpStatus === 405 || err.httpStatus === 501
  );
}

/**
 * Creates a typed browser-side CalDAV wire transport routed through the BFF proxy.
 */
export function createCalDavTransport(
  config: CalDavTransportConfig,
): CalDavTransport {
  const proxyBasePath = config.proxyBasePath ?? DEFAULT_PROXY_BASE_PATH;
  const fetchFn = config.fetchFn ?? fetch;
  const chunkSize = clampChunkSize(config.multigetChunkSize);

  async function sendRequest(
    targetHref: string,
    method: CalDavMethod,
    phase: CalDavPhase,
    init: {
      headers?: Record<string, string>;
      body?: string;
      fallbackUsed?: boolean;
    } = {},
  ): Promise<Response> {
    const url = buildProxyUrl(proxyBasePath, config.connectionId, targetHref);
    const headers = new Headers(init.headers);
    let httpMethod: string = method;

    if (method === "PROPFIND" || method === "REPORT") {
      httpMethod = "POST";
      headers.set("X-CalDAV-Method", method);
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/xml; charset=utf-8");
      }
    }

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: httpMethod,
        headers,
        body: init.body,
      });
    } catch {
      throw new CalDavSyncError({
        code: "NETWORK_ERROR",
        method,
        phase,
        fallbackUsed: init.fallbackUsed,
      });
    }

    if (!response.ok) {
      throw await buildHttpError(response, method, phase, init.fallbackUsed);
    }

    return response;
  }

  async function propfindObjectEtags(
    collectionPath: string,
    fallbackUsed?: boolean,
  ): Promise<{ hrefs: string[]; syncToken?: string }> {
    const res = await sendRequest(collectionPath, "PROPFIND", "propfind-etag", {
      headers: { Depth: "1" },
      body: buildPropfindEtagsXml(),
      fallbackUsed,
    });
    const xml = await res.text();
    const normalizedCollection = normalizeDavHref(collectionPath);
    const items = parseMultiStatus(xml);
    const hrefs: string[] = [];

    for (const item of items) {
      const normalizedItem = normalizeDavHref(item.href);
      if (normalizedItem === normalizedCollection) continue;
      if (item.isCalendar || item.status < 200 || item.status >= 300) continue;
      if (!item.etag && !normalizedItem.endsWith(".ics")) continue;
      hrefs.push(normalizedItem);
    }

    return {
      hrefs,
      syncToken: parseSyncCollectionToken(xml),
    };
  }

  async function multigetObjects(
    collectionPath: string,
    hrefs: string[],
    fallbackUsed?: boolean,
  ): Promise<CalDavObject[]> {
    if (hrefs.length === 0) return [];
    const results: CalDavObject[] = [];

    for (const chunk of chunkHrefs(hrefs, chunkSize)) {
      const res = await sendRequest(collectionPath, "REPORT", "multiget", {
        headers: { Depth: "1" },
        body: buildCalendarMultigetXml(chunk),
        fallbackUsed,
      });
      const xml = await res.text();
      for (const item of parseMultiStatus(xml)) {
        if (item.status >= 200 && item.status < 300 && item.calendarData) {
          results.push({
            href: normalizeDavHref(item.href),
            etag: normalizeEtag(item.etag ?? ""),
            ics: item.calendarData,
          });
        }
      }
    }

    return results;
  }

  async function getObject(href: string): Promise<CalDavObject> {
    const res = await sendRequest(href, "GET", "get");
    const ics = await res.text();
    return {
      href: normalizeDavHref(href),
      etag: normalizeEtag(res.headers.get("etag") ?? ""),
      ics,
      lastModified: res.headers.get("last-modified") ?? undefined,
    };
  }

  return {
    async fetchCollectionMeta(collectionPath: string): Promise<CollectionMeta> {
      const res = await sendRequest(collectionPath, "PROPFIND", "meta", {
        headers: { Depth: "0" },
        body: buildPropfindCollectionMetaXml(),
      });
      const xml = await res.text();
      const [first] = parseMultiStatus(xml);
      return {
        ctag: first?.ctag,
        syncToken: first?.syncToken ?? parseSyncCollectionToken(xml),
      };
    },

    async syncCollection(
      collectionPath: string,
      syncToken: string,
    ): Promise<SyncCollectionResult> {
      try {
        const res = await sendRequest(
          collectionPath,
          "REPORT",
          "sync-collection",
          {
            body: buildSyncCollectionReportXml(syncToken),
          },
        );
        const xml = await res.text();
        const responses = parseMultiStatus(xml);
        const items: CalDavObject[] = [];
        const deletedHrefs: string[] = [];

        for (const item of responses) {
          const normalized = normalizeDavHref(item.href);
          if (item.status === 404) {
            deletedHrefs.push(normalized);
          } else if (
            item.status >= 200 &&
            item.status < 300 &&
            item.calendarData
          ) {
            items.push({
              href: normalized,
              etag: normalizeEtag(item.etag ?? ""),
              ics: item.calendarData,
            });
          }
        }

        return {
          items,
          deletedHrefs,
          syncToken: parseSyncCollectionToken(xml) ?? syncToken,
          fallbackUsed: false,
        };
      } catch (err) {
        if (
          err instanceof CalDavSyncError &&
          shouldFallbackFromSyncCollection(err)
        ) {
          const { hrefs, syncToken: nextToken } = await propfindObjectEtags(
            collectionPath,
            true,
          );
          const items = await multigetObjects(collectionPath, hrefs, true);
          return {
            items,
            deletedHrefs: [],
            syncToken: nextToken,
            fallbackUsed: true,
          };
        }
        throw err;
      }
    },

    async queryCollection(
      collectionPath: string,
      componentType: "VEVENT" | "VTODO",
      timeRange?: { start: string; end: string },
    ): Promise<QueryCollectionResult> {
      if (timeRange && componentType === "VEVENT") {
        try {
          const res = await sendRequest(collectionPath, "REPORT", "query", {
            headers: { Depth: "1" },
            body: buildCalendarQueryXml(componentType, timeRange),
          });
          const xml = await res.text();
          const items = parseMultiStatus(xml)
            .filter(
              (item) =>
                item.status >= 200 && item.status < 300 && item.calendarData,
            )
            .map((item) => ({
              href: normalizeDavHref(item.href),
              etag: normalizeEtag(item.etag ?? ""),
              ics: item.calendarData ?? "",
            }));
          return {
            items,
            syncToken: parseSyncCollectionToken(xml),
          };
        } catch (err) {
          if (!(
            err instanceof CalDavSyncError &&
            (err.code === "METHOD_NOT_SUPPORTED" || err.code === "FORBIDDEN")
          )) {
            throw err;
          }
        }
      }

      const { hrefs, syncToken } = await propfindObjectEtags(collectionPath);
      const items = await multigetObjects(collectionPath, hrefs);
      return { items, syncToken };
    },

    getObject,

    async putObject(
      href: string,
      ics: string,
      precondition?: PutObjectPrecondition,
    ): Promise<PutObjectResult> {
      const headers: Record<string, string> = {
        "Content-Type": "text/calendar; charset=utf-8",
      };
      if (precondition?.ifMatch) {
        headers["If-Match"] = formatIfMatchHeader(precondition.ifMatch);
      } else if (precondition?.ifNoneMatch === "*") {
        headers["If-None-Match"] = "*";
      }

      const res = await sendRequest(href, "PUT", "put", { headers, body: ics });
      const normalizedHref = normalizeDavHref(href);
      let etag = normalizeEtag(res.headers.get("etag") ?? "");

      // iCloud often omits ETag on PUT 201/204; follow up with HEAD then GET.
      if (!etag) {
        try {
          const headRes = await sendRequest(href, "HEAD", "put");
          etag = normalizeEtag(headRes.headers.get("etag") ?? "");
        } catch {
          // Fall through to GET fallback below.
        }
      }

      if (!etag) {
        const fetched = await getObject(href);
        etag = fetched.etag;
      }

      return { href: normalizedHref, etag };
    },

    async deleteObject(href: string, ifMatch?: string): Promise<void> {
      const headers: Record<string, string> = {};
      if (ifMatch) {
        headers["If-Match"] = formatIfMatchHeader(ifMatch);
      }
      await sendRequest(href, "DELETE", "delete", { headers });
    },
  };
}

// Legacy compatibility stubs kept until Ticket 03 rewrites CalDAVAdapter.
export type DAVClient = CalDavTransport;

export interface CalDAVCredentials {
  serverUrl: string;
  username: string;
  password: string;
}

export async function createCalDAVClient(
  _credentials: CalDAVCredentials,
): Promise<DAVClient> {
  throw new Error(
    "Direct tsdav client removed; use the CalDAV BFF proxy and createCalDavTransport",
  );
}

export async function discoverCalendars(
  _credentials: CalDAVCredentials,
): Promise<DiscoveredCalendar[]> {
  throw new Error("Direct tsdav discovery removed; use /api/caldav/connect");
}

export async function fetchCalendarEvents(
  _client: DAVClient,
  _calendarUrl: string,
  _syncToken?: string,
  _timeRange?: { start: string; end: string },
): Promise<{
  events: Array<{ url: string; etag: string; data: string }>;
  syncToken: string;
  deleted: string[];
}> {
  throw new Error("Legacy wrapper removed; use createCalDavTransport");
}

export async function pushEventToServer(
  _client: DAVClient,
  _calendarUrl: string,
  _icsData: string,
  _eventUrl?: string,
): Promise<{ url: string; etag: string }> {
  throw new Error("Legacy wrapper removed; use createCalDavTransport");
}

export async function deleteEventFromServer(
  _client: DAVClient,
  _eventUrl: string,
): Promise<void> {
  throw new Error("Legacy wrapper removed; use createCalDavTransport");
}
