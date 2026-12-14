import { describe, it, expect, vi } from "vitest";
import { createCalDavTransport } from "@/lib/caldav/client";
import { CalDavSyncError } from "@/lib/caldav/errors";

function xmlResponse(
  body: string,
  status = 207,
  headers: Record<string, string> = {},
) {
  return new Response(body, {
    status,
    headers: { "content-type": "application/xml; charset=utf-8", ...headers },
  });
}

describe("createCalDavTransport", () => {
  it("fetchCollectionMeta tunnels Depth-0 PROPFIND via POST + X-CalDAV-Method", async () => {
    const fetchMock = vi.fn(async () =>
      xmlResponse(`<?xml version="1.0"?>
        <D:multistatus xmlns:D="DAV:" xmlns:CS="http://calendarserver.org/ns/">
          <D:response>
            <D:href>/dav/calendars/alice/work/</D:href>
            <D:propstat>
              <D:prop>
                <CS:getctag>ctag-99</CS:getctag>
                <D:sync-token>https://example.com/sync/10</D:sync-token>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
        </D:multistatus>`),
    );

    const transport = createCalDavTransport({
      connectionId: "conn-1",
      fetchFn: fetchMock,
    });

    const meta = await transport.fetchCollectionMeta(
      "/dav/calendars/alice/work/",
    );
    expect(meta).toEqual({
      ctag: "ctag-99",
      syncToken: "https://example.com/sync/10",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/caldav/proxy/conn-1/dav/calendars/alice/work/");
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("X-CalDAV-Method")).toBe("PROPFIND");
    expect(headers.get("Depth")).toBe("0");
  });

  it("syncCollection parses items, 404 deletions, and top-level sync-token", async () => {
    const fetchMock = vi.fn(async () =>
      xmlResponse(`<?xml version="1.0"?>
        <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
          <D:response>
            <D:href>/dav/calendars/alice/work/evt1.ics</D:href>
            <D:propstat>
              <D:prop>
                <D:getetag>"etag-1"</D:getetag>
                <C:calendar-data>BEGIN:VCALENDAR\r\nUID:evt1\r\nEND:VCALENDAR</C:calendar-data>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/calendars/alice/work/deleted.ics</D:href>
            <D:status>HTTP/1.1 404 Not Found</D:status>
          </D:response>
          <D:sync-token>https://example.com/sync/11</D:sync-token>
        </D:multistatus>`),
    );

    const transport = createCalDavTransport({
      connectionId: "conn-1",
      fetchFn: fetchMock,
    });

    const res = await transport.syncCollection(
      "/dav/calendars/alice/work/",
      "https://example.com/sync/10",
    );

    expect(res.fallbackUsed).toBe(false);
    expect(res.syncToken).toBe("https://example.com/sync/11");
    expect(res.deletedHrefs).toEqual(["/dav/calendars/alice/work/deleted.ics"]);
    expect(res.items).toEqual([
      {
        href: "/dav/calendars/alice/work/evt1.ics",
        etag: "etag-1",
        ics: "BEGIN:VCALENDAR\nUID:evt1\nEND:VCALENDAR",
      },
    ]);
  });

  it("queryCollection uses calendar-query with timeRange for VEVENT and falls back on 501", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Not Implemented", { status: 501 }))
      .mockResolvedValueOnce(
        xmlResponse(`<?xml version="1.0"?>
          <D:multistatus xmlns:D="DAV:">
            <D:response>
              <D:href>/dav/cal/t1.ics</D:href>
              <D:propstat>
                <D:prop><D:getetag>"et-1"</D:getetag></D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>
          </D:multistatus>`),
      )
      .mockResolvedValueOnce(
        xmlResponse(`<?xml version="1.0"?>
          <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
            <D:response>
              <D:href>/dav/cal/t1.ics</D:href>
              <D:propstat>
                <D:prop>
                  <D:getetag>"et-1"</D:getetag>
                  <C:calendar-data>BEGIN:VCALENDAR\nUID:t1\nEND:VCALENDAR</C:calendar-data>
                </D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>
          </D:multistatus>`),
      );

    const transport = createCalDavTransport({
      connectionId: "conn-1",
      fetchFn: fetchMock,
    });

    const result = await transport.queryCollection("/dav/cal/", "VEVENT", {
      start: "2026-01-01T00:00:00Z",
      end: "2026-12-31T23:59:59Z",
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.etag).toBe("et-1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("syncCollection falls back on DAV:valid-sync-token (403) to Depth-1 getetag + chunked multiget", async () => {
    const hrefs = Array.from({ length: 30 }, (_, i) => `/dav/cal/evt-${i}.ics`);
    const propfindItems = hrefs
      .map(
        (h, i) => `
          <D:response>
            <D:href>${h}</D:href>
            <D:propstat>
              <D:prop><D:getetag>W/"e-${i}"</D:getetag></D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>`,
      )
      .join("");

    let callIndex = 0;
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        callIndex++;
        if (callIndex === 1) {
          return xmlResponse(
            `<?xml version="1.0"?><D:error xmlns:D="DAV:"><D:valid-sync-token/></D:error>`,
            403,
          );
        }
        if (callIndex === 2) {
          return xmlResponse(`<?xml version="1.0"?>
          <D:multistatus xmlns:D="DAV:">
            <D:response>
              <D:href>/dav/cal/</D:href>
              <D:propstat>
                <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>
            ${propfindItems}
          </D:multistatus>`);
        }

        const bodyStr = String(init?.body ?? "");
        const matched = [...bodyStr.matchAll(/<d:href>([^<]+)<\/d:href>/g)].map(
          (m) => m[1],
        );
        const responses = matched
          .map(
            (h) => `
          <D:response>
            <D:href>${h}</D:href>
            <D:propstat>
              <D:prop>
                <D:getetag>"fresh"</D:getetag>
                <C:calendar-data>BEGIN:VCALENDAR\r\nUID:${h}\r\nEND:VCALENDAR</C:calendar-data>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>`,
          )
          .join("");

        return xmlResponse(
          `<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${responses}</D:multistatus>`,
        );
      },
    );

    const transport = createCalDavTransport({
      connectionId: "conn-1",
      fetchFn: fetchMock,
      multigetChunkSize: 25,
    });

    const res = await transport.syncCollection("/dav/cal/", "stale-token");
    expect(res.fallbackUsed).toBe(true);
    expect(res.items).toHaveLength(30);
    // 1 failed sync-collection + 1 Depth-1 PROPFIND + 2 multiget chunks (25 + 5)
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("putObject sends If-None-Match: * for creates and falls back to HEAD/GET when iCloud omits ETag", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(
        new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR", {
          status: 200,
          headers: { etag: 'W/"icloud-etag-42"' },
        }),
      );

    const transport = createCalDavTransport({
      connectionId: "conn-icloud",
      fetchFn: fetchMock,
    });

    const result = await transport.putObject(
      "/123/calendars/work/new-uid.ics",
      "BEGIN:VCALENDAR\r\nUID:new-uid\r\nEND:VCALENDAR",
      { ifNoneMatch: "*" },
    );

    expect(result).toEqual({
      href: "/123/calendars/work/new-uid.ics",
      etag: "icloud-etag-42",
    });

    const [, putInit] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(putInit.method).toBe("PUT");
    expect(new Headers(putInit.headers).get("If-None-Match")).toBe("*");
    expect(
      (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].method,
    ).toBe("HEAD");
    expect(
      (fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].method,
    ).toBe("GET");
  });

  it("maps 412 and 429 responses to CalDavSyncError without leaking body content", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("Conflict secret ICS", { status: 412 }),
      )
      .mockResolvedValueOnce(
        new Response("Too many requests", {
          status: 429,
          headers: { "Retry-After": "12", "x-correlation-id": "req-77" },
        }),
      );

    const transport = createCalDavTransport({
      connectionId: "conn-1",
      fetchFn: fetchMock,
    });

    await expect(
      transport.putObject("/dav/cal/a.ics", "ICS", { ifMatch: "old-etag" }),
    ).rejects.toMatchObject({
      name: "CalDavSyncError",
      code: "PRECONDITION_FAILED",
      httpStatus: 412,
      method: "PUT",
      phase: "put",
    });

    try {
      await transport.deleteObject("/dav/cal/a.ics", "old-etag");
      expect.unreachable("should throw");
    } catch (err) {
      expect(err).toBeInstanceOf(CalDavSyncError);
      const syncErr = err as CalDavSyncError;
      expect(syncErr.code).toBe("RATE_LIMITED");
      expect(syncErr.httpStatus).toBe(429);
      expect(syncErr.retryAfterMs).toBe(12_000);
      expect(syncErr.correlationId).toBe("req-77");
    }
  });
});
