import { XMLParser } from "fast-xml-parser";

export type CalDavComponentType = "vevent" | "vtodo";

export interface DavMultiStatusResponse {
  href: string;
  status: number;
  displayName?: string;
  isCalendar: boolean;
  ctag?: string;
  syncToken?: string;
  etag?: string;
  color?: string;
  description?: string;
  currentUserPrincipal?: string;
  calendarHomeSet?: string;
  componentTypes: CalDavComponentType[];
  calendarData?: string;
}

const ARRAY_TAGS = new Set(["response", "propstat", "comp", "href"]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
  processEntities: {
    enabled: true,
    maxTotalExpansions: 1000,
    maxEntityCount: 50,
    maxExpandedLength: 100_000,
  },
  isArray: (tagName) => ARRAY_TAGS.has(tagName),
});

function safeParseXml(xmlText: string): unknown | null {
  if (!xmlText.trim()) return null;
  const withoutCdata = xmlText.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(withoutCdata)) return null;
  try {
    return parser.parse(xmlText);
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function extractText(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value) && value.length > 0) {
    return extractText(value[0]);
  }
  const rec = asRecord(value);
  if (rec && typeof rec["#text"] === "string") {
    const trimmed = rec["#text"].trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

function extractHref(value: unknown): string | undefined {
  const direct = extractText(value);
  if (direct) return direct;
  const rec = asRecord(value);
  if (rec && "href" in rec) {
    return extractText(rec.href);
  }
  return undefined;
}

function parseHttpStatus(statusLine: unknown): number {
  const text = extractText(statusLine);
  if (!text) return 200;
  const match = /\b(\d{3})\b/.exec(text);
  return match ? Number(match[1]) : 200;
}

function extractComponentTypes(
  prop: Record<string, unknown>,
): CalDavComponentType[] {
  const set = asRecord(prop["supported-calendar-component-set"]);
  if (!set) return [];
  const rawComps = Array.isArray(set.comp)
    ? set.comp
    : set.comp
      ? [set.comp]
      : [];
  const types: CalDavComponentType[] = [];
  for (const item of rawComps) {
    const rec = asRecord(item);
    const name =
      typeof rec?.["@_name"] === "string" ? rec["@_name"].toUpperCase() : "";
    if (name === "VEVENT" && !types.includes("vevent")) {
      types.push("vevent");
    } else if (name === "VTODO" && !types.includes("vtodo")) {
      types.push("vtodo");
    }
  }
  return types;
}

/**
 * Parses a WebDAV/CalDAV 207 Multi-Status XML response into normalized items.
 */
export function parseMultiStatus(xmlText: string): DavMultiStatusResponse[] {
  const parsed = safeParseXml(xmlText);
  if (parsed === null) return [];

  const root = asRecord(parsed);
  const multistatus = asRecord(root?.multistatus);
  if (!multistatus) return [];

  const rawResponses = Array.isArray(multistatus.response)
    ? multistatus.response
    : multistatus.response
      ? [multistatus.response]
      : [];

  const results: DavMultiStatusResponse[] = [];

  for (const rawItem of rawResponses) {
    const item = asRecord(rawItem);
    if (!item) continue;

    const href = extractText(item.href);
    if (!href) continue;

    let status = parseHttpStatus(item.status);
    let displayName: string | undefined;
    let isCalendar = false;
    let ctag: string | undefined;
    let syncToken: string | undefined;
    let etag: string | undefined;
    let color: string | undefined;
    let description: string | undefined;
    let currentUserPrincipal: string | undefined;
    let calendarHomeSet: string | undefined;
    const componentTypes: CalDavComponentType[] = [];
    let calendarData: string | undefined;

    const propstats = Array.isArray(item.propstat)
      ? item.propstat
      : item.propstat
        ? [item.propstat]
        : [];

    for (const rawPs of propstats) {
      const ps = asRecord(rawPs);
      if (!ps) continue;
      const psStatus = parseHttpStatus(ps.status);
      if (propstats.length === 1 && !item.status) {
        status = psStatus;
      }
      if (psStatus < 200 || psStatus >= 300) continue;

      const prop = asRecord(ps.prop);
      if (!prop) continue;

      displayName ??= extractText(prop.displayname);
      ctag ??= extractText(prop.getctag);
      syncToken ??= extractText(prop["sync-token"]);
      etag ??= extractText(prop.getetag);
      color ??= extractText(prop["calendar-color"]);
      description ??= extractText(prop["calendar-description"]);
      currentUserPrincipal ??= extractHref(prop["current-user-principal"]);
      calendarHomeSet ??= extractHref(prop["calendar-home-set"]);
      calendarData ??= extractText(prop["calendar-data"]);

      const resourceType = asRecord(prop.resourcetype);
      if (resourceType && "calendar" in resourceType) {
        isCalendar = true;
      }

      for (const ct of extractComponentTypes(prop)) {
        if (!componentTypes.includes(ct)) {
          componentTypes.push(ct);
        }
      }
    }

    results.push({
      href,
      status,
      displayName,
      isCalendar,
      ctag,
      syncToken,
      etag,
      color,
      description,
      currentUserPrincipal,
      calendarHomeSet,
      componentTypes,
      calendarData,
    });
  }

  return results;
}

/**
 * Extracts the first DAV:error condition element name from an error XML body.
 */
export function parseDavError(xmlText: string): string | null {
  const parsed = safeParseXml(xmlText);
  if (parsed === null) return null;
  const root = asRecord(parsed);
  const errorNode = asRecord(root?.error);
  if (!errorNode) return null;

  for (const key of Object.keys(errorNode)) {
    if (!key.startsWith("@_") && key !== "#text") {
      return key;
    }
  }
  return null;
}

/**
 * Resolves a DAV `<href>` against a base URL and normalizes duplicate slashes.
 */
export function normalizeDavHref(
  href: string,
  baseUrl = "https://dav.local/",
): string {
  const resolved = new URL(href, baseUrl);
  const collapsed = resolved.pathname.replace(/\/{2,}/g, "/");
  return collapsed || "/";
}

export function buildPropfindPrincipalXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:current-user-principal/>
  </d:prop>
</d:propfind>`;
}

export function buildPropfindCalendarHomeXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <c:calendar-home-set/>
  </d:prop>
</d:propfind>`;
}

export function buildPropfindCollectionsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:ic="http://apple.com/ns/ical/">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <c:supported-calendar-component-set/>
    <c:calendar-description/>
    <cs:getctag/>
    <d:sync-token/>
    <ic:calendar-color/>
  </d:prop>
</d:propfind>`;
}

/**
 * Extracts a top-level `<D:sync-token>` from a 207 Multi-Status sync-collection response.
 */
export function parseSyncCollectionToken(xmlText: string): string | undefined {
  const parsed = safeParseXml(xmlText);
  if (parsed === null) return undefined;
  const root = asRecord(parsed);
  const multistatus = asRecord(root?.multistatus);
  if (!multistatus) return undefined;
  return extractText(multistatus["sync-token"]);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatIcalUtcTimestamp(isoOrDate: string): string {
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    return isoOrDate;
  }
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

export function buildPropfindCollectionMetaXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/">
  <d:prop>
    <cs:getctag/>
    <d:sync-token/>
  </d:prop>
</d:propfind>`;
}

export function buildPropfindEtagsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:getetag/>
    <d:resourcetype/>
  </d:prop>
</d:propfind>`;
}

export function buildSyncCollectionReportXml(syncToken: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:sync-collection xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:sync-token>${escapeXml(syncToken)}</d:sync-token>
  <d:sync-level>1</d:sync-level>
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
</d:sync-collection>`;
}

export function buildCalendarMultigetXml(hrefs: string[]): string {
  const hrefNodes = hrefs
    .map((href) => `  <d:href>${escapeXml(href)}</d:href>`)
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
${hrefNodes}
</c:calendar-multiget>`;
}

export function buildCalendarQueryXml(
  componentType: "VEVENT" | "VTODO",
  timeRange?: { start: string; end: string },
): string {
  const rangeFilter =
    timeRange && componentType === "VEVENT"
      ? `\n        <c:time-range start="${escapeXml(formatIcalUtcTimestamp(timeRange.start))}" end="${escapeXml(formatIcalUtcTimestamp(timeRange.end))}"/>`
      : "";
  const compFilter = rangeFilter
    ? `<c:comp-filter name="${componentType}">${rangeFilter}\n      </c:comp-filter>`
    : `<c:comp-filter name="${componentType}"/>`;

  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      ${compFilter}
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
}
