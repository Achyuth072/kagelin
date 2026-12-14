-- 0002_push_targets.sql: Self-hosted external push target (ntfy / generic webhook)

CREATE TABLE IF NOT EXISTS push_targets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  kind TEXT NOT NULL CHECK (kind IN ('ntfy', 'webhook')),
  url TEXT NOT NULL,
  auth_token TEXT,
  last_error TEXT,
  last_error_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_targets_enabled ON push_targets(enabled);
