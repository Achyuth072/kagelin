import ICAL from "ical.js";
import type { CreateCalendarEventInput } from "@/lib/types/calendar-event";

export interface ParsedICSResult {
  events: CreateCalendarEventInput[];
  errors: string[];
}

export function parseICS(icsContent: string): ParsedICSResult {
  const events: CreateCalendarEventInput[] = [];
  const errors: string[] = [];

  try {
    const jcalData = ICAL.parse(icsContent);
    const comp = new ICAL.Component(jcalData);
    const vevents = comp.getAllSubcomponents("vevent");

    vevents.forEach((veventComp, index) => {
      try {
        const event = new ICAL.Event(veventComp);

        const start = event.startDate;
        if (!start) {
          errors.push(`Event at index ${index} has no start date, skipping.`);
          return;
        }

        let end = event.endDate;
        if (!end) {
          const duration = new ICAL.Duration({ hours: 1 });
          end = start.clone();
          end.addDuration(duration);
        }

        const input: CreateCalendarEventInput = {
          title: event.summary || "Untitled Event",
          description: event.description || undefined,
          location: event.location || undefined,
          start_time: start.toJSDate().toISOString(),
          end_time: end.toJSDate().toISOString(),
          all_day: start.isDate,
          // Dedup key must stay queryable, so it goes in the ics_uid column —
          // metadata is encrypted at rest and unreadable server-side.
          ics_uid: event.uid || null,
          metadata: {
            imported_at: new Date().toISOString(),
          },
        };

        events.push(input);
      } catch (err) {
        errors.push(
          `Failed to parse event at index ${index}: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
      }
    });
  } catch (err) {
    errors.push(
      `Failed to parse ICS content: ${err instanceof Error ? err.message : "Unknown error"}`,
    );
  }

  return { events, errors };
}

export async function parseICSFile(file: File): Promise<ParsedICSResult> {
  const content = await file.text();
  return parseICS(content);
}

export interface ParsedVTodo {
  uid: string | null;
  summary: string;
  description: string | null;
  priority: 1 | 2 | 3 | 4;
  dueDate: string | null;
  dueIsDate: boolean;
  dueTzid: string | null;
  dtstart: string | null;
  dtstartIsDate: boolean;
  dtstartTzid: string | null;
  status: string | null;
  isCompleted: boolean;
  completedAt: string | null;
  hasRrule: boolean;
  rrule: string | null;
  lastModified: string | null;
}

export function rfcPriorityToKagelin(raw: unknown): 1 | 2 | 3 | 4 {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 4;
  if (n === 1) return 1;
  if (n <= 4) return 2;
  if (n === 5) return 3;
  return 4;
}

function readIcalDateProp(
  comp: ICAL.Component,
  propName: string,
): { value: string | null; isDate: boolean; tzid: string | null } {
  const prop = comp.getFirstProperty(propName);
  if (!prop) return { value: null, isDate: false, tzid: null };

  const rawTzid = prop.getParameter("tzid");
  const tzid = typeof rawTzid === "string" && rawTzid ? rawTzid : null;
  const val = prop.getFirstValue();
  if (!(val instanceof ICAL.Time)) {
    return { value: null, isDate: false, tzid };
  }

  if (val.isDate) {
    const y = String(val.year).padStart(4, "0");
    const m = String(val.month).padStart(2, "0");
    const d = String(val.day).padStart(2, "0");
    return { value: `${y}-${m}-${d}`, isDate: true, tzid: null };
  }

  return {
    value: val.toJSDate().toISOString(),
    isDate: false,
    tzid,
  };
}

function readStringProp(comp: ICAL.Component, name: string): string | null {
  const val = comp.getFirstPropertyValue(name);
  return typeof val === "string" && val.length > 0 ? val : null;
}

/**
 * Parses all VTODO components from an ICS payload, preserving date/TZID metadata and RRULE flags.
 */
export function parseVTodo(icsContent: string): ParsedVTodo[] {
  const results: ParsedVTodo[] = [];
  let comp: ICAL.Component;
  try {
    const jcalData = ICAL.parse(icsContent);
    comp = new ICAL.Component(jcalData);
  } catch {
    return results;
  }

  for (const vtodo of comp.getAllSubcomponents("vtodo")) {
    const uid = readStringProp(vtodo, "uid");
    const summary = readStringProp(vtodo, "summary") ?? "Untitled Task";
    const description = readStringProp(vtodo, "description");
    const priority = rfcPriorityToKagelin(
      vtodo.getFirstPropertyValue("priority"),
    );
    const due = readIcalDateProp(vtodo, "due");
    const dtstart = readIcalDateProp(vtodo, "dtstart");
    const rawStatus = readStringProp(vtodo, "status");
    const status = rawStatus ? rawStatus.toUpperCase() : null;
    const completed = readIcalDateProp(vtodo, "completed");
    const isCompleted = status === "COMPLETED" || completed.value !== null;

    const rruleProp = vtodo.getFirstProperty("rrule");
    const rruleVal = rruleProp ? rruleProp.getFirstValue() : null;
    const rrule = rruleVal ? String(rruleVal) : null;

    const lastModified = readIcalDateProp(vtodo, "last-modified").value;

    results.push({
      uid,
      summary,
      description,
      priority,
      dueDate: due.value,
      dueIsDate: due.isDate,
      dueTzid: due.tzid,
      dtstart: dtstart.value,
      dtstartIsDate: dtstart.isDate,
      dtstartTzid: dtstart.tzid,
      status,
      isCompleted,
      completedAt: completed.value,
      hasRrule: rruleProp !== null,
      rrule,
      lastModified,
    });
  }

  return results;
}
