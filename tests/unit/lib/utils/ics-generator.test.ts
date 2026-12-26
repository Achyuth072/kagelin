import { describe, it, expect } from "vitest";
import { generateICS } from "@/lib/utils/ics-generator";
import type { CalendarEventUI } from "@/lib/types/calendar-event";

describe("ICS Generator", () => {
  const mockEvents: CalendarEventUI[] = [
    {
      id: "1",
      title: "Test Event",
      start: new Date("2024-01-01T10:00:00Z"),
      end: new Date("2024-01-01T11:00:00Z"),
      allDay: false,
      color: "#ff0000",
      description: "Test Description",
      location: "Test Location",
      category: "Work",
    },
    {
      id: "2",
      title: "All Day Event",
      start: new Date("2024-01-02T00:00:00Z"),
      end: new Date("2024-01-03T00:00:00Z"),
      allDay: true,
      color: "#00ff00",
    },
  ];

  it("generates valid ICS content for multiple events", () => {
    const ics = generateICS(mockEvents);

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("PRODID:-//Kagelin//Calendar//EN");
    expect(ics).toContain("SUMMARY:Test Event");
    expect(ics).toContain("DESCRIPTION:Test Description");
    expect(ics).toContain("LOCATION:Test Location");
    expect(ics).toContain("CATEGORIES:Work");
    expect(ics).toContain("SUMMARY:All Day Event");
    expect(ics).toContain("END:VCALENDAR");
  });

  it("correctly formats all-day events", () => {
    const ics = generateICS([mockEvents[1]]);

    // All-day events in ICS should have DTSTART;VALUE=DATE
    expect(ics).toContain("DTSTART;VALUE=DATE:20240102");
    // RFC 5545 specifies DTEND as the non-inclusive end date
    expect(ics).toContain("DTEND;VALUE=DATE:20240103");
  });

  it("exports an inclusive multi-day span with an exclusive DTEND", () => {
    const ics = generateICS([
      {
        ...mockEvents[1],
        start: new Date("2024-01-02T00:00:00Z"),
        end: new Date("2024-01-04T23:59:59Z"),
      },
    ]);

    expect(ics).toContain("DTSTART;VALUE=DATE:20240102");
    expect(ics).toContain("DTEND;VALUE=DATE:20240105");
  });

  it("sanitizes CRLF injection in calendar name, uid, category, and text fields", () => {
    const ics = generateICS(
      [
        {
          ...mockEvents[0],
          id: "evt-1\r\nSUMMARY:Injected",
          title: "Line 1\r\nLine 2",
          description: "Desc 1\r\nDesc 2\rDesc 3",
          location: "Room A\r\nFloor 2",
          category: "Work\r\nX-EVIL:1",
        },
      ],
      "My Cal\r\nX-INJECTED:true",
    );

    expect(ics).toContain("X-WR-CALNAME:My Cal X-INJECTED:true");
    expect(ics).toContain("UID:evt-1 SUMMARY:Injected");
    expect(ics).toContain("CATEGORIES:Work X-EVIL:1");
    expect(ics).toContain("SUMMARY:Line 1\\nLine 2");
    expect(ics).toContain("DESCRIPTION:Desc 1\\nDesc 2\\nDesc 3");
    expect(ics).toContain("LOCATION:Room A\\nFloor 2");
    expect(ics).not.toContain("\nX-INJECTED:true");
    expect(ics).not.toContain("\nX-EVIL:1");
  });

  it("skips archived events", () => {
    const archivedEvent: CalendarEventUI = {
      ...mockEvents[0],
      isArchived: true,
    };
    const ics = generateICS([archivedEvent]);

    expect(ics).not.toContain("SUMMARY:Test Event");
  });
});
