-- 0001_initial.sql: Kagelin self-hosted SQLite schema (4 system + 14 product tables)

-- =============================================================================
-- SYSTEM TABLES (4)
-- =============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- =============================================================================
-- PRODUCT TABLES (14)
-- =============================================================================

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  is_premium INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#D0BCFF',
  view_style TEXT NOT NULL DEFAULT 'list' CHECK (view_style IN ('list', 'board')),
  is_inbox INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS projects_user_id_idx ON projects(user_id);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  parent_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  description TEXT,
  priority INTEGER NOT NULL DEFAULT 4 CHECK (priority BETWEEN 1 AND 4),
  due_date TEXT,
  do_date TEXT,
  is_evening INTEGER NOT NULL DEFAULT 0,
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  day_order INTEGER NOT NULL DEFAULT 0,
  recurrence TEXT,
  recurrence_settings TEXT,
  recurring_series_id TEXT,
  reminder_days INTEGER NOT NULL DEFAULT 127,
  google_event_id TEXT,
  google_etag TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS tasks_user_id_idx ON tasks(user_id);
CREATE INDEX IF NOT EXISTS tasks_user_completed_due_idx ON tasks(user_id, is_completed, due_date);
CREATE INDEX IF NOT EXISTS tasks_parent_id_idx ON tasks(parent_id);

CREATE TABLE IF NOT EXISTS labels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT DEFAULT '#D0BCFF',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS labels_user_id_idx ON labels(user_id);

CREATE TABLE IF NOT EXISTS task_labels (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, label_id)
);

CREATE TABLE IF NOT EXISTS focus_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  start_time TEXT NOT NULL,
  end_time TEXT,
  duration_seconds INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS focus_logs_user_id_start_time_idx ON focus_logs(user_id, start_time);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  subscription TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON push_subscriptions(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_endpoint_key ON push_subscriptions(user_id, endpoint);

CREATE TABLE IF NOT EXISTS notification_queue (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_at TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('timer_end', 'due_date', 'do_date', 'evening', 'briefing', 'habit_reminder', 'event_reminder')),
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  reference_id TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT,
  next_attempt_at TEXT
);

CREATE INDEX IF NOT EXISTS notification_queue_status_scheduled_idx ON notification_queue(status, scheduled_at);
CREATE INDEX IF NOT EXISTS notification_queue_user_id_idx ON notification_queue(user_id);

CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#4B6CB7',
  icon TEXT,
  start_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT,
  source_uuid TEXT,
  question TEXT,
  reminder_time TEXT,
  reminder_days INTEGER NOT NULL DEFAULT 127,
  habit_type TEXT NOT NULL DEFAULT 'boolean' CHECK (habit_type IN ('boolean', 'measurable')),
  frequency_count INTEGER DEFAULT 1,
  frequency_days INTEGER CHECK (frequency_days BETWEEN 1 AND 365),
  frequency_period TEXT CHECK (frequency_period IN ('day', 'week', 'month')),
  target_type TEXT CHECK (target_type IN ('at_least', 'at_most')),
  target_value REAL,
  unit TEXT
);

CREATE INDEX IF NOT EXISTS habits_user_id_idx ON habits(user_id);
CREATE INDEX IF NOT EXISTS habits_user_sort_idx ON habits(user_id, sort_order);

CREATE TABLE IF NOT EXISTS habit_entries (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  value REAL NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(habit_id, date)
);

CREATE INDEX IF NOT EXISTS habit_entries_habit_id_date_idx ON habit_entries(habit_id, date);

CREATE TABLE IF NOT EXISTS habit_imports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_app TEXT NOT NULL DEFAULT 'uhabits',
  file_name TEXT,
  raw TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS habit_imports_user_id_idx ON habit_imports(user_id);

CREATE TABLE IF NOT EXISTS external_calendars (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('caldav', 'google', 'outlook', 'icloud', 'fastmail', 'nextcloud')),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#4B6CB7',
  server_url TEXT,
  calendar_url TEXT,
  principal_url TEXT,
  username TEXT,
  oauth_provider_token_id TEXT,
  remote_calendar_id TEXT,
  sync_token TEXT,
  last_sync_at TEXT,
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'syncing', 'success', 'error')),
  sync_error TEXT,
  sync_enabled INTEGER NOT NULL DEFAULT 1,
  sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('bidirectional', 'pull', 'push')),
  is_premium_provider INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS external_calendars_user_id_idx ON external_calendars(user_id);

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  location TEXT,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  reminder_minutes INTEGER,
  color TEXT NOT NULL DEFAULT '#4B6CB7',
  category TEXT,
  recurrence_rule TEXT,
  remote_id TEXT,
  remote_calendar_id TEXT REFERENCES external_calendars(id) ON DELETE SET NULL,
  etag TEXT,
  ics_uid TEXT,
  sync_state TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0,
  metadata TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (end_time >= start_time)
);

CREATE INDEX IF NOT EXISTS calendar_events_user_id_idx ON calendar_events(user_id);
CREATE INDEX IF NOT EXISTS calendar_events_start_time_idx ON calendar_events(start_time);
CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_user_ics_uid_key ON calendar_events(user_id, ics_uid) WHERE ics_uid IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_timer_state (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'focus' CHECK (mode IN ('focus', 'shortBreak', 'longBreak')),
  remaining_seconds INTEGER NOT NULL DEFAULT 1500,
  is_running INTEGER NOT NULL DEFAULT 0,
  active_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  ends_at TEXT,
  source_device_id TEXT,
  completed_sessions INTEGER NOT NULL DEFAULT 0,
  settings TEXT,
  updated_at TEXT NOT NULL
);
