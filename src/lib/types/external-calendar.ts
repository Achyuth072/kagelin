import type { MaybeUnreadable } from "@/lib/crypto/unreadable";

export type SyncStatus = "pending" | "syncing" | "success" | "error";
export type SyncDirection = "bidirectional" | "pull" | "push";

/** CalDAV-based providers require an authenticated account (Cloud or Self-Hosted); google/outlook use browser OAuth. */
export type CalendarProvider =
  "caldav" | "google" | "outlook" | "icloud" | "fastmail" | "nextcloud";

/** Providers that use CalDAV protocol */
export const CALDAV_PROVIDERS: CalendarProvider[] = [
  "caldav",
  "icloud",
  "fastmail",
  "nextcloud",
];

/** Providers that use native OAuth (registered users only — needs auth.uid()) */
export const OAUTH_PROVIDERS: CalendarProvider[] = ["google", "outlook"];

export interface ExternalCalendar extends MaybeUnreadable {
  id: string;
  user_id: string;

  provider: CalendarProvider;
  name: string | null;
  color: string;

  server_url: string | null; // CalDAV only
  calendar_url: string | null;
  principal_url: string | null; // CalDAV only

  username: string | null; // CalDAV only

  oauth_provider_token_id: string | null;
  remote_calendar_id: string | null; // Google Calendar ID or Outlook folder ID
  connection_id?: string | null;
  component_type?: "vevent" | "vtodo";
  linked_project_id?: string | null;

  sync_token: string | null; // CTag (CalDAV), nextSyncToken (Google), deltaLink (MS Graph)
  last_sync_at: string | null;
  sync_status: SyncStatus;
  sync_error: string | null;

  sync_enabled: boolean;
  sync_direction: SyncDirection;

  is_premium_provider: boolean;

  created_at: string;
  updated_at: string;
}

export interface UpdateExternalCalendarInput {
  id: string;
  name?: string;
  color?: string;
  sync_enabled?: boolean;
  sync_direction?: SyncDirection;
  sync_token?: string;
  last_sync_at?: string;
  sync_status?: SyncStatus;
  sync_error?: string | null;
  calendar_url?: string;
  principal_url?: string;
  remote_calendar_id?: string;
  connection_id?: string | null;
  component_type?: "vevent" | "vtodo";
  linked_project_id?: string | null;
}

export interface DiscoveredCalendar {
  url: string;
  displayName: string;
  description?: string;
  color?: string;
  ctag?: string;
  componentTypes?: Array<"VEVENT" | "VTODO">;
}

export interface GoogleCalendarListItem {
  id: string;
  summary: string;
  description?: string;
  backgroundColor?: string;
  primary?: boolean;
}

export interface MicrosoftCalendarListItem {
  id: string;
  name: string;
  color?: string;
  isDefaultCalendar?: boolean;
}
