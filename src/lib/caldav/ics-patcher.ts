import ICAL from "ical.js";
import { randomUuid } from "@/lib/utils/uuid";

export interface VEventPatch {
  uid?: string;
  title: string;
  description?: string | null;
  location?: string | null;
  startTime: string;
  endTime: string;
  allDay?: boolean;
  now?: Date;
}

export interface VTodoPatch {
  uid?: string;
  content: string;
  description?: string | null;
  priority?: 1 | 2 | 3 | 4;
  dueDate?: string | null;
  doDate?: string | null;
  isCompleted?: boolean;
  completedAt?: string | null;
  now?: Date;
}

function kagelinPriorityToRfc(priority: 1 | 2 | 3 | 4): number {
  switch (priority) {
    case 1:
      return 1;
    case 2:
      return 5;
    case 3:
      return 9;
    case 4:
      return 0;
  }
}

function buildTimezoneMap(root: ICAL.Component): Map<string, ICAL.Timezone> {
  const map = new Map<string, ICAL.Timezone>();
  for (const tzComp of root.getAllSubcomponents("vtimezone")) {
    const tzid = tzComp.getFirstPropertyValue("tzid");
    if (typeof tzid === "string" && tzid) {
      map.set(tzid, new ICAL.Timezone({ component: tzComp, tzid }));
    }
  }
  return map;
}

function createFreshCalendar(
  componentType: "vevent" | "vtodo",
  uid?: string,
): {
  root: ICAL.Component;
  item: ICAL.Component;
} {
  const root = new ICAL.Component(["vcalendar", [], []]);
  root.updatePropertyWithValue("version", "2.0");
  root.updatePropertyWithValue("prodid", "-//Kagelin//CalDAV//EN");

  const item = new ICAL.Component([componentType, [], []]);
  item.updatePropertyWithValue("uid", uid ?? randomUuid());
  root.addSubcomponent(item);
  return { root, item };
}

function parseOrCreateCalendar(
  baseIcs: string | null | undefined,
  componentType: "vevent" | "vtodo",
  uid?: string,
): { root: ICAL.Component; item: ICAL.Component } {
  if (!baseIcs || !baseIcs.trim()) {
    return createFreshCalendar(componentType, uid);
  }
  const jcal = ICAL.parse(baseIcs);
  const root = new ICAL.Component(jcal);
  const existing = root.getFirstSubcomponent(componentType);
  if (existing) {
    return { root, item: existing };
  }
  const item = new ICAL.Component([componentType, [], []]);
  item.updatePropertyWithValue("uid", uid ?? randomUuid());
  root.addSubcomponent(item);
  return { root, item };
}

function setOptionalTextProp(
  comp: ICAL.Component,
  propName: string,
  value: string | null | undefined,
): void {
  if (value === undefined) return;
  if (value === null || value === "") {
    comp.removeProperty(propName);
  } else {
    comp.updatePropertyWithValue(propName, value);
  }
}

function dateToZonedIcalTime(
  date: Date,
  tzid: string,
  tzMap: Map<string, ICAL.Timezone>,
): ICAL.Time {
  const knownZone = tzMap.get(tzid);
  if (knownZone) {
    const utcTime = ICAL.Time.fromJSDate(date, true);
    return utcTime.convertToZone(knownZone);
  }

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: tzid,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((p) => [p.type, p.value]),
  );
  return new ICAL.Time(
    {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: Number(parts.hour === "24" ? "0" : parts.hour),
      minute: Number(parts.minute),
      second: Number(parts.second),
      isDate: false,
    },
    ICAL.Timezone.localTimezone,
  );
}

function setDateOrDateTimeProp(
  comp: ICAL.Component,
  propName: string,
  isoOrDate: string,
  allDay: boolean,
  tzMap: Map<string, ICAL.Timezone>,
): void {
  const existingProp = comp.getFirstProperty(propName);
  const existingTzid = existingProp?.getParameter("tzid");
  const tzid =
    typeof existingTzid === "string" && existingTzid ? existingTzid : null;

  if (allDay) {
    const datePart = isoOrDate.slice(0, 10);
    const [y, m, d] = datePart.split("-").map(Number);
    const icalDate = new ICAL.Time(
      {
        year: y,
        month: m,
        day: d,
        isDate: true,
      },
      ICAL.Timezone.localTimezone,
    );
    const prop = comp.updatePropertyWithValue(propName, icalDate);
    prop.removeParameter("tzid");
    prop.removeParameter("value");
    return;
  }

  const parsedDate = new Date(isoOrDate);
  if (Number.isNaN(parsedDate.getTime())) return;

  if (tzid) {
    const zonedTime = dateToZonedIcalTime(parsedDate, tzid, tzMap);
    const prop = comp.updatePropertyWithValue(propName, zonedTime);
    prop.removeParameter("value");
    prop.setParameter("tzid", tzid);
    return;
  }

  const utcTime = ICAL.Time.fromJSDate(parsedDate, true);
  const prop = comp.updatePropertyWithValue(propName, utcTime);
  prop.removeParameter("value");
  prop.removeParameter("tzid");
}

function setUtcTimestampProp(
  comp: ICAL.Component,
  propName: string,
  date: Date,
): void {
  const utcTime = ICAL.Time.fromJSDate(date, true);
  comp.updatePropertyWithValue(propName, utcTime);
}

/**
 * Patches mapped VEVENT fields onto a base ICS string (or creates a new VEVENT),
 * preserving unmapped properties such as VALARM, X-APPLE-*, RRULE, ATTENDEE, ATTACH, and VTIMEZONE.
 */
export function patchVEventIcs(
  baseIcs: string | null | undefined,
  patch: VEventPatch,
): string {
  const { root, item } = parseOrCreateCalendar(baseIcs, "vevent", patch.uid);
  const tzMap = buildTimezoneMap(root);
  const now = patch.now ?? new Date();

  item.updatePropertyWithValue("summary", patch.title);
  setOptionalTextProp(item, "description", patch.description);
  setOptionalTextProp(item, "location", patch.location);

  const allDay = patch.allDay ?? false;
  setDateOrDateTimeProp(item, "dtstart", patch.startTime, allDay, tzMap);
  setDateOrDateTimeProp(item, "dtend", patch.endTime, allDay, tzMap);

  setUtcTimestampProp(item, "dtstamp", now);
  setUtcTimestampProp(item, "last-modified", now);

  return root.toString();
}

/**
 * Patches mapped VTODO fields onto a base ICS string (or creates a new VTODO),
 * preserving unmapped properties (VALARM, RELATED-TO, RRULE, ATTACH, X-*) and STATUS:CANCELLED.
 */
export function patchVTodoIcs(
  baseIcs: string | null | undefined,
  patch: VTodoPatch,
): string {
  const { root, item } = parseOrCreateCalendar(baseIcs, "vtodo", patch.uid);
  const tzMap = buildTimezoneMap(root);
  const now = patch.now ?? new Date();

  item.updatePropertyWithValue("summary", patch.content);
  setOptionalTextProp(item, "description", patch.description);

  if (patch.priority !== undefined) {
    item.updatePropertyWithValue(
      "priority",
      kagelinPriorityToRfc(patch.priority),
    );
  }

  if (patch.dueDate !== undefined) {
    if (patch.dueDate === null) {
      item.removeProperty("due");
    } else {
      const existingDue = item.getFirstProperty("due")?.getFirstValue();
      const isDateOnly =
        /^\d{4}-\d{2}-\d{2}$/.test(patch.dueDate) ||
        (existingDue instanceof ICAL.Time && existingDue.isDate);
      setDateOrDateTimeProp(item, "due", patch.dueDate, isDateOnly, tzMap);
    }
  }

  if (patch.doDate !== undefined) {
    if (patch.doDate === null) {
      item.removeProperty("dtstart");
    } else {
      const existingStart = item.getFirstProperty("dtstart")?.getFirstValue();
      const isDateOnly =
        /^\d{4}-\d{2}-\d{2}$/.test(patch.doDate) ||
        (existingStart instanceof ICAL.Time && existingStart.isDate);
      setDateOrDateTimeProp(item, "dtstart", patch.doDate, isDateOnly, tzMap);
    }
  }

  if (patch.isCompleted !== undefined) {
    const rawStatus = item.getFirstPropertyValue("status");
    const existingStatus =
      typeof rawStatus === "string" ? rawStatus.toUpperCase() : null;

    if (patch.isCompleted) {
      item.updatePropertyWithValue("status", "COMPLETED");
      const completedDate = patch.completedAt
        ? new Date(patch.completedAt)
        : now;
      setUtcTimestampProp(
        item,
        "completed",
        Number.isNaN(completedDate.getTime()) ? now : completedDate,
      );
    } else {
      // Preserve STATUS:CANCELLED unless isCompleted transitions to true.
      if (existingStatus !== "CANCELLED") {
        item.updatePropertyWithValue("status", "NEEDS-ACTION");
      }
      item.removeProperty("completed");
    }
  }

  setUtcTimestampProp(item, "dtstamp", now);
  setUtcTimestampProp(item, "last-modified", now);

  return root.toString();
}
