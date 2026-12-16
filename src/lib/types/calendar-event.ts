import type { MaybeUnreadable } from "@/lib/crypto/unreadable";
export interface CalendarEvent extends MaybeUnreadable {
  id: string;
  user_id: string;
  title: string | null;
  description: string | null;
  location: string | null;
  start_time: string;
  end_time: string;
  all_day: boolean;
  color: string;
  category: string | null;
  recurrence_rule: string | null;
  remote_id: string | null;
  remote_calendar_id: string | null;
  etag: string | null;
  ics_uid: string | null;
  sync_state: "pending_create" | "pending_update" | "pending_delete" | null;
  is_archived: boolean;
  reminder_minutes?: number | null;
  metadata: Record<string, unknown> | null;
  version?: number;
  created_at: string;
  updated_at: string;
}

export interface CreateCalendarEventInput {
  title: string;
  description?: string;
  location?: string;
  start_time: string;
  end_time: string;
  all_day?: boolean;
  color?: string;
  category?: string;
  recurrence_rule?: string;
  ics_uid?: string | null;
  reminder_minutes?: number | null;
  metadata?: Record<string, unknown>;
}

export interface UpdateCalendarEventInput {
  id: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  start_time?: string;
  end_time?: string;
  all_day?: boolean;
  color?: string;
  category?: string | null;
  recurrence_rule?: string | null;
  is_archived?: boolean;
  reminder_minutes?: number | null;
  metadata?: Record<string, unknown>;
  expectedVersion?: number;
}

export interface CalendarEventUI extends MaybeUnreadable {
  id: string;
  title: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  color: string;
  description?: string | null;
  location?: string | null;
  category?: string | null;
  isArchived?: boolean;
  reminderMinutes?: number | null;
  metadata?: Record<string, unknown>;
}

export function toCalendarEventUI(event: CalendarEvent): CalendarEventUI {
  return {
    id: event.id,
    title: event.title,
    start: new Date(event.start_time),
    end: new Date(event.end_time),
    allDay: event.all_day,
    color: event.color,
    description: event.description,
    location: event.location,
    category: event.category,
    isArchived: event.is_archived,
    reminderMinutes: event.reminder_minutes,
    metadata: event.metadata ?? undefined,
    ...(event.unreadable && { unreadable: event.unreadable }),
  };
}

export function toPartialCalendarEventUI(
  fields: Partial<CalendarEvent>,
): Partial<CalendarEventUI> {
  const result: Partial<CalendarEventUI> = {};
  if (fields.title !== undefined) result.title = fields.title;
  if (fields.start_time !== undefined) {
    result.start = new Date(fields.start_time);
  }
  if (fields.end_time !== undefined) result.end = new Date(fields.end_time);
  if (fields.all_day !== undefined) result.allDay = fields.all_day;
  if (fields.color !== undefined) result.color = fields.color;
  if (fields.description !== undefined) result.description = fields.description;
  if (fields.location !== undefined) result.location = fields.location;
  if (fields.category !== undefined) result.category = fields.category;
  if (fields.is_archived !== undefined) result.isArchived = fields.is_archived;
  if (fields.reminder_minutes !== undefined) {
    result.reminderMinutes = fields.reminder_minutes;
  }
  if (fields.metadata !== undefined) {
    result.metadata = fields.metadata ?? undefined;
  }
  if ("unreadable" in fields) result.unreadable = fields.unreadable;
  return result;
}
