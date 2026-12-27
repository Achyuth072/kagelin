import { describe, it, expect } from "vitest";
import {
  parseMultiStatus,
  parseDavError,
  parseSyncCollectionToken,
  normalizeDavHref,
  buildPropfindPrincipalXml,
  buildPropfindCalendarHomeXml,
  buildPropfindCollectionsXml,
} from "@/lib/caldav/xml";

describe("CalDAV XML parser & builders", () => {
  it("parses 207 Multi-Status with mixed namespace prefixes and single-element arrays", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/" xmlns:IC="http://apple.com/ns/ical/">
        <D:response>
          <D:href>/dav/calendars/user/work/</D:href>
          <D:propstat>
            <D:prop>
              <D:displayname>Work</D:displayname>
              <D:resourcetype>
                <D:collection/>
                <C:calendar/>
              </D:resourcetype>
              <C:supported-calendar-component-set>
                <C:comp name="VEVENT"/>
                <C:comp name="VTODO"/>
              </C:supported-calendar-component-set>
              <CS:getctag>ctag-123</CS:getctag>
              <D:sync-token>http://sabredav.org/ns/sync/42</D:sync-token>
              <IC:calendar-color>#4B6CB7FF</IC:calendar-color>
            </D:prop>
            <D:status>HTTP/1.1 200 OK</D:status>
          </D:propstat>
        </D:response>
        <D:response>
          <D:href>/dav/calendars/user/deleted.ics</D:href>
          <D:status>HTTP/1.1 404 Not Found</D:status>
        </D:response>
      </D:multistatus>`;

    const responses = parseMultiStatus(xml);
    expect(responses).toHaveLength(2);

    expect(responses[0]).toMatchObject({
      href: "/dav/calendars/user/work/",
      status: 200,
      displayName: "Work",
      isCalendar: true,
      ctag: "ctag-123",
      syncToken: "http://sabredav.org/ns/sync/42",
      color: "#4B6CB7FF",
      componentTypes: ["vevent", "vtodo"],
    });

    expect(responses[1]).toMatchObject({
      href: "/dav/calendars/user/deleted.ics",
      status: 404,
    });
  });

  it("extracts current-user-principal and calendar-home-set hrefs", () => {
    const principalXml = `<?xml version="1.0"?>
      <multistatus xmlns="DAV:">
        <response>
          <href>/</href>
          <propstat>
            <prop>
              <current-user-principal>
                <href>/principals/users/alice%40example.com/</href>
              </current-user-principal>
            </prop>
            <status>HTTP/1.1 200 OK</status>
          </propstat>
        </response>
      </multistatus>`;

    const [principalRes] = parseMultiStatus(principalXml);
    expect(principalRes?.currentUserPrincipal).toBe(
      "/principals/users/alice%40example.com/",
    );

    const homeXml = `<?xml version="1.0"?>
      <d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
        <d:response>
          <d:href>/principals/users/alice/</d:href>
          <d:propstat>
            <d:prop>
              <c:calendar-home-set>
                <d:href>https://p42-caldav.icloud.com/12345/calendars/</d:href>
              </c:calendar-home-set>
            </d:prop>
            <d:status>HTTP/1.1 200 OK</d:status>
          </d:propstat>
        </d:response>
      </d:multistatus>`;

    const [homeRes] = parseMultiStatus(homeXml);
    expect(homeRes?.calendarHomeSet).toBe(
      "https://p42-caldav.icloud.com/12345/calendars/",
    );
  });

  it("extracts DAV:error tags", () => {
    const errXml = `<?xml version="1.0" encoding="utf-8"?>
      <d:error xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns">
        <d:valid-sync-token/>
      </d:error>`;
    expect(parseDavError(errXml)).toBe("valid-sync-token");
    expect(parseDavError("not xml")).toBeNull();
  });

  it("normalizes relative and absolute DAV hrefs", () => {
    expect(
      normalizeDavHref(
        "https://cal.example.com/dav/cal//item.ics",
        "https://cal.example.com/dav/",
      ),
    ).toBe("/dav/cal/item.ics");

    expect(
      normalizeDavHref("../other/", "https://cal.example.com/dav/cal/"),
    ).toBe("/dav/other/");
  });

  it("builds valid PROPFIND discovery XML bodies", () => {
    expect(buildPropfindPrincipalXml()).toContain("current-user-principal");
    expect(buildPropfindCalendarHomeXml()).toContain("calendar-home-set");
    expect(buildPropfindCollectionsXml()).toContain(
      "supported-calendar-component-set",
    );
  });

  it("rejects DOCTYPE and ENTITY declarations before parsing across all XML parsers", () => {
    const xxe = `<?xml version="1.0"?>
      <!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
      <d:multistatus xmlns:d="DAV:">
        <d:response><d:href>&xxe;</d:href><d:status>HTTP/1.1 200 OK</d:status></d:response>
        <d:sync-token>&xxe;</d:sync-token>
      </d:multistatus>`;
    expect(parseMultiStatus(xxe)).toEqual([]);
    expect(parseSyncCollectionToken(xxe)).toBeUndefined();

    const errXxe = `<?xml version="1.0"?>
      <!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
      <d:error xmlns:d="DAV:"><d:valid-sync-token/></d:error>`;
    expect(parseDavError(errXxe)).toBeNull();
  });

  it("does not falsely reject DOCTYPE text inside CDATA calendar-data", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
        <d:response>
          <d:href>/dav/event.ics</d:href>
          <d:propstat>
            <d:prop>
              <c:calendar-data><![CDATA[BEGIN:VCALENDAR
DESCRIPTION:Example <!DOCTYPE html> snippet
END:VCALENDAR]]></c:calendar-data>
            </d:prop>
            <d:status>HTTP/1.1 200 OK</d:status>
          </d:propstat>
        </d:response>
      </d:multistatus>`;
    const responses = parseMultiStatus(xml);
    expect(responses).toHaveLength(1);
    expect(responses[0].calendarData).toContain("<!DOCTYPE html>");
  });
});
