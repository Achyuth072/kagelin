-- 0003_caldav_sync.sql: CalDAV encrypted credential vault, bound projects,
-- task sync columns, and outbound VTODO delete tombstones.

CREATE TABLE IF NOT EXISTS caldav_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('caldav', 'icloud', 'fastmail', 'nextcloud')),
  canonical_origin TEXT NOT NULL,
  principal_url TEXT,
  calendar_home_url TEXT NOT NULL,
  username_ciphertext TEXT NOT NULL,
  username_iv TEXT NOT NULL,
  password_ciphertext TEXT NOT NULL,
  password_iv TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS caldav_credentials_user_id_idx
  ON caldav_credentials(user_id);

ALTER TABLE external_calendars
  ADD COLUMN connection_id TEXT REFERENCES caldav_credentials(id) ON DELETE SET NULL;

ALTER TABLE external_calendars
  ADD COLUMN component_type TEXT NOT NULL DEFAULT 'vevent'
    CHECK (component_type IN ('vevent', 'vtodo'));

ALTER TABLE external_calendars
  ADD COLUMN linked_project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS external_calendars_connection_id_idx
  ON external_calendars(connection_id)
  WHERE connection_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS external_calendars_user_linked_project_key
  ON external_calendars(user_id, linked_project_id)
  WHERE linked_project_id IS NOT NULL;

ALTER TABLE tasks
  ADD COLUMN remote_calendar_id TEXT REFERENCES external_calendars(id) ON DELETE SET NULL;

ALTER TABLE tasks
  ADD COLUMN remote_id TEXT;

ALTER TABLE tasks
  ADD COLUMN etag TEXT;

ALTER TABLE tasks
  ADD COLUMN ics_uid TEXT;

ALTER TABLE tasks
  ADD COLUMN sync_state TEXT
    CHECK (sync_state IN ('pending_create', 'pending_update', 'readonly_recurring'));

CREATE INDEX IF NOT EXISTS tasks_remote_calendar_id_idx
  ON tasks(remote_calendar_id)
  WHERE remote_calendar_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tasks_remote_id_idx
  ON tasks(remote_id)
  WHERE remote_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tasks_user_ics_uid_key
  ON tasks(user_id, ics_uid)
  WHERE ics_uid IS NOT NULL;

CREATE INDEX IF NOT EXISTS tasks_sync_state_idx
  ON tasks(sync_state)
  WHERE sync_state IS NOT NULL;

CREATE TABLE IF NOT EXISTS caldav_pending_deletes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remote_calendar_id TEXT NOT NULL REFERENCES external_calendars(id) ON DELETE CASCADE,
  remote_id TEXT NOT NULL,
  etag TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS caldav_pending_deletes_user_calendar_idx
  ON caldav_pending_deletes(user_id, remote_calendar_id);
