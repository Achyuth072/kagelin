import { describe, it, expect } from "vitest";
import { parseVTodo } from "@/lib/utils/ics-parser";
import { patchVEventIcs, patchVTodoIcs } from "@/lib/caldav/ics-patcher";

const ICLOUD_VEVENT_FIXTURE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Apple Inc.//iCloud//EN",
  "BEGIN:VTIMEZONE",
  "TZID:America/New_York",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "TZNAME:EDT",
  "DTSTART:19700308T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "TZNAME:EST",
  "DTSTART:19701101T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "UID:icloud-evt-1",
  "DTSTAMP:20260501T120000Z",
  "DTSTART;TZID=America/New_York:20260510T090000",
  "DTEND;TZID=America/New_York:20260510T100000",
  "SUMMARY:Team Standup",
  "DESCRIPTION:Daily sync",
  "LOCATION:Room 4B",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR",
  "ATTENDEE;CN=Alice:mailto:alice@example.com",
  "ATTACH;FMTTYPE=application/pdf:https://example.com/agenda.pdf",
  "X-APPLE-STRUCTURED-LOCATION;VALUE=URI:geo:40.7128,-74.0060",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "DESCRIPTION:Reminder",
  "TRIGGER:-PT15M",
  "END:VALARM",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const VTODO_FIXTURE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Radicale//NONSGML//EN",
  "BEGIN:VTODO",
  "UID:todo-1",
  "DTSTAMP:20260501T100000Z",
  "DTSTART;VALUE=DATE:20260510",
  "DUE;TZID=America/New_York:20260512T170000",
  "SUMMARY:File quarterly taxes",
  "DESCRIPTION:Gather receipts",
  "PRIORITY:1",
  "STATUS:NEEDS-ACTION",
  "RELATED-TO:parent-todo-0",
  "RRULE:FREQ=MONTHLY;INTERVAL=3",
  "X-CUSTOM-PROP:keep-me",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "TRIGGER:-PT1H",
  "END:VALARM",
  "END:VTODO",
  "END:VCALENDAR",
].join("\r\n");

describe("parseVTodo", () => {
  it("parses core VTODO fields, VALUE=DATE vs DATE-TIME+TZID, and RRULE detection", () => {
    const todos = parseVTodo(VTODO_FIXTURE);
    expect(todos).toHaveLength(1);
    const todo = todos[0]!;

    expect(todo.uid).toBe("todo-1");
    expect(todo.summary).toBe("File quarterly taxes");
    expect(todo.description).toBe("Gather receipts");
    expect(todo.priority).toBe(1);
    expect(todo.dtstartIsDate).toBe(true);
    expect(todo.dtstart).toBe("2026-05-10");
    expect(todo.dueIsDate).toBe(false);
    expect(todo.dueTzid).toBe("America/New_York");
    expect(todo.hasRrule).toBe(true);
    expect(todo.rrule).toContain("FREQ=MONTHLY");
    expect(todo.isCompleted).toBe(false);
    expect(todo.status).toBe("NEEDS-ACTION");
  });

  it("parses COMPLETED VTODOs with completedAt", () => {
    const completedIcs = VTODO_FIXTURE.replace(
      "STATUS:NEEDS-ACTION",
      "STATUS:COMPLETED\r\nCOMPLETED:20260511T153000Z",
    );
    const [todo] = parseVTodo(completedIcs);
    expect(todo?.isCompleted).toBe(true);
    expect(todo?.completedAt).toBe("2026-05-11T15:30:00.000Z");
  });
});

describe("patchVEventIcs", () => {
  it("updates mapped fields and timestamps while preserving VALARM, X-APPLE-*, RRULE, ATTENDEE, ATTACH, VTIMEZONE, and TZID", () => {
    const patched = patchVEventIcs(ICLOUD_VEVENT_FIXTURE, {
      title: "Updated Standup",
      description: "New agenda",
      location: "Zoom",
      startTime: "2026-05-10T14:00:00.000Z", // 10:00 EDT
      endTime: "2026-05-10T15:00:00.000Z", // 11:00 EDT
      allDay: false,
      now: new Date("2026-05-02T08:00:00.000Z"),
    });

    expect(patched).toContain("SUMMARY:Updated Standup");
    expect(patched).toContain("DESCRIPTION:New agenda");
    expect(patched).toContain("LOCATION:Zoom");
    expect(patched).toContain("DTSTAMP:20260502T080000Z");
    expect(patched).toContain("LAST-MODIFIED:20260502T080000Z");

    // Preserved TZID
    expect(patched).toContain("DTSTART;TZID=America/New_York:20260510T100000");
    expect(patched).toContain("DTEND;TZID=America/New_York:20260510T110000");

    // Preserved unmapped properties & subcomponents
    expect(patched).toContain("BEGIN:VTIMEZONE");
    expect(patched).toContain("BEGIN:VALARM");
    expect(patched).toContain("TRIGGER:-PT15M");
    expect(patched).toContain("X-APPLE-STRUCTURED-LOCATION");
    expect(patched).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(patched).toContain("ATTENDEE;CN=Alice:mailto:alice@example.com");
    expect(patched).toContain(
      "ATTACH;FMTTYPE=application/pdf:https://example.com/agenda.pdf",
    );
  });

  it("creates a valid VEVENT from scratch when baseIcs is null", () => {
    const created = patchVEventIcs(null, {
      uid: "new-evt-1",
      title: "All Day Offsite",
      startTime: "2026-06-01",
      endTime: "2026-06-02",
      allDay: true,
      now: new Date("2026-05-02T08:00:00.000Z"),
    });

    expect(created).toContain("BEGIN:VCALENDAR");
    expect(created).toContain("BEGIN:VEVENT");
    expect(created).toContain("UID:new-evt-1");
    expect(created).toContain("DTSTART;VALUE=DATE:20260601");
    expect(created).toContain("DTEND;VALUE=DATE:20260602");
  });
});

describe("patchVTodoIcs", () => {
  it("preserves STATUS:CANCELLED when isCompleted does not transition, and preserves RELATED-TO/VALARM/RRULE", () => {
    const cancelledIcs = VTODO_FIXTURE.replace(
      "STATUS:NEEDS-ACTION",
      "STATUS:CANCELLED",
    );

    const patched = patchVTodoIcs(cancelledIcs, {
      content: "Renamed cancelled task",
      isCompleted: false,
      now: new Date("2026-05-02T09:00:00.000Z"),
    });

    expect(patched).toContain("SUMMARY:Renamed cancelled task");
    expect(patched).toContain("STATUS:CANCELLED");
    expect(patched).toContain("RELATED-TO:parent-todo-0");
    expect(patched).toContain("X-CUSTOM-PROP:keep-me");
    expect(patched).toContain("BEGIN:VALARM");
    expect(patched).toContain("RRULE:FREQ=MONTHLY;INTERVAL=3");
  });

  it("transitions STATUS to COMPLETED and sets COMPLETED timestamp when isCompleted is true", () => {
    const patched = patchVTodoIcs(VTODO_FIXTURE, {
      content: "File quarterly taxes",
      isCompleted: true,
      completedAt: "2026-05-12T12:00:00.000Z",
      priority: 2,
      now: new Date("2026-05-12T12:00:00.000Z"),
    });

    expect(patched).toContain("STATUS:COMPLETED");
    expect(patched).toContain("COMPLETED:20260512T120000Z");
    expect(patched).toContain("PRIORITY:3");
  });
});
