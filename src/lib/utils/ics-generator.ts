import ICAL from "ical.js";
import type { CalendarEventUI } from "@/lib/types/calendar-event";

function toAllDayIcalTime(date: Date): ICAL.Time {
  return ICAL.Time.fromData({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    isDate: true,
  });
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function normalizeIcalText(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

function isValidDate(date: Date): boolean {
  return date instanceof Date && Number.isFinite(date.getTime());
}

/**
 * Generate RFC 5545 compliant ICS content from CalendarEventUI array
 */
export function generateICS(
  events: CalendarEventUI[],
  calendarName: string = "Kagelin Calendar",
): string {
  const calendar = new ICAL.Component(["vcalendar", [], []]);
  calendar.addPropertyWithValue("version", "2.0");
  calendar.addPropertyWithValue("prodid", "-//Kagelin//Calendar//EN");
  calendar.addPropertyWithValue(
    "x-wr-calname",
    sanitizeSingleLine(calendarName) || "Kagelin Calendar",
  );

  const stamp = ICAL.Time.fromJSDate(new Date(), true);

  for (const event of events) {
    if (event.isArchived) continue;
    if (!isValidDate(event.start) || !isValidDate(event.end)) continue;

    const vevent = new ICAL.Component("vevent");
    vevent.addPropertyWithValue("uid", sanitizeSingleLine(event.id));
    vevent.addPropertyWithValue("dtstamp", stamp);

    if (event.allDay) {
      const lastDay = new Date(
        Math.max(event.end.getTime() - 1, event.start.getTime()),
      );
      const endTime = toAllDayIcalTime(lastDay);
      endTime.adjust(1, 0, 0, 0);
      vevent.addPropertyWithValue("dtstart", toAllDayIcalTime(event.start));
      vevent.addPropertyWithValue("dtend", endTime);
    } else {
      const safeEnd =
        event.end.getTime() < event.start.getTime() ? event.start : event.end;
      vevent.addPropertyWithValue(
        "dtstart",
        ICAL.Time.fromJSDate(event.start, true),
      );
      vevent.addPropertyWithValue("dtend", ICAL.Time.fromJSDate(safeEnd, true));
    }

    if (event.title != null) {
      vevent.addPropertyWithValue("summary", normalizeIcalText(event.title));
    }
    if (event.description) {
      vevent.addPropertyWithValue(
        "description",
        normalizeIcalText(event.description),
      );
    }
    if (event.location) {
      vevent.addPropertyWithValue(
        "location",
        normalizeIcalText(event.location),
      );
    }
    if (event.category) {
      vevent.addPropertyWithValue(
        "categories",
        sanitizeSingleLine(event.category),
      );
    }

    calendar.addSubcomponent(vevent);
  }

  return calendar.toString();
}

/**
 * Generate ICS and trigger download in browser
 */
export function downloadICS(
  events: CalendarEventUI[],
  filename: string = "kanso-calendar.ics",
): void {
  const icsContent = generateICS(events);
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
