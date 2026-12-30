-- Kanso Database Schema
-- Run this in Supabase SQL Editor

-- Enable Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_cron";
CREATE EXTENSION IF NOT EXISTS "pg_net";

-- Secure-by-default function privileges: new functions created by postgres get
-- no EXECUTE for PUBLIC, anon, or authenticated. User-facing RPCs grant it
-- explicitly. The PUBLIC revoke must be global, since a per-schema revoke
-- cannot remove the global default.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- =============================================================================
-- 1. PROFILES TABLE (Extends Supabase Auth)
-- =============================================================================
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  settings JSONB DEFAULT '{}',
  timezone TEXT DEFAULT 'UTC',
  is_premium BOOLEAN DEFAULT false NOT NULL,
  is_admin BOOLEAN DEFAULT false NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- =============================================================================
-- 2. PROJECTS TABLE (Lists)
-- =============================================================================
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT DEFAULT '#D0BCFF',
  view_style TEXT DEFAULT 'list' CHECK (view_style IN ('list', 'board')),
  is_inbox BOOLEAN DEFAULT false,
  is_archived BOOLEAN DEFAULT false,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- =============================================================================
-- 3. TASKS TABLE (The Core)
-- =============================================================================
CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  parent_id UUID REFERENCES tasks(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  description TEXT,
  priority INT DEFAULT 4 CHECK (priority BETWEEN 1 AND 4),
  due_date TIMESTAMPTZ,
  do_date TIMESTAMPTZ,
  postpone_count INTEGER NOT NULL DEFAULT 0,
  original_do_date DATE,
  is_evening BOOLEAN DEFAULT false,
  day_part TEXT CHECK (day_part IN ('morning', 'afternoon', 'evening')),
  is_completed BOOLEAN DEFAULT false,
  completed_at TIMESTAMPTZ,
  day_order INT DEFAULT 0,
  recurrence JSONB,
  recurrence_settings JSONB,
  recurring_series_id UUID,
  reminder_days INT NOT NULL DEFAULT 127,
  google_event_id TEXT,
  google_etag TEXT,
  remote_calendar_id UUID,
  remote_id TEXT,
  etag TEXT,
  ics_uid TEXT,
  sync_state TEXT CHECK (sync_state IN ('pending_create', 'pending_update', 'readonly_recurring')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS tasks_user_id_idx ON public.tasks (user_id);
CREATE INDEX IF NOT EXISTS tasks_remote_calendar_id_idx ON public.tasks (remote_calendar_id) WHERE remote_calendar_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_remote_id_idx ON public.tasks (remote_id) WHERE remote_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_user_ics_uid_key ON public.tasks (user_id, ics_uid) WHERE ics_uid IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_sync_state_idx ON public.tasks (sync_state) WHERE sync_state IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_recurring_series_id ON public.tasks (recurring_series_id) WHERE recurring_series_id IS NOT NULL;

-- =============================================================================
-- 4. LABELS TABLE (Tags)
-- =============================================================================
CREATE TABLE IF NOT EXISTS labels (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT DEFAULT '#D0BCFF',
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- =============================================================================
-- 5. TASK_LABELS TABLE (Join Table)
-- =============================================================================
CREATE TABLE IF NOT EXISTS task_labels (
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  label_id UUID NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  PRIMARY KEY (task_id, label_id)
);

-- =============================================================================
-- 6. FOCUS_LOGS TABLE (TimeNoder Data)
-- =============================================================================
CREATE TABLE IF NOT EXISTS focus_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  habit_id UUID REFERENCES habits(id) ON DELETE SET NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ,
  duration_seconds INT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT focus_logs_task_or_habit_check CHECK (
    NOT (task_id IS NOT NULL AND habit_id IS NOT NULL)
  )
);

-- Leftmost prefix also covers user_id-only lookups.
CREATE INDEX IF NOT EXISTS focus_logs_user_id_start_time_idx
  ON public.focus_logs (user_id, start_time);

CREATE INDEX IF NOT EXISTS focus_logs_habit_id_idx
  ON public.focus_logs (habit_id)
  WHERE habit_id IS NOT NULL;

-- =============================================================================
-- 7. PUSH_SUBSCRIPTIONS TABLE (Web Push)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- Index for faster lookups by user_id
-- Covered by push_subscriptions_user_endpoint_key (user_id, endpoint).
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_endpoint_key ON public.push_subscriptions (user_id, endpoint);

-- =============================================================================
-- 7.5. NOTIFICATION_QUEUE TABLE (Scheduled Alerts)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.notification_queue (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('timer_end', 'due_date', 'do_date', 'evening', 'briefing', 'habit_reminder', 'event_reminder')),
  payload JSONB NOT NULL DEFAULT '{}',
  -- 'processing' = claimed by a sender run, not yet resolved.
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  reference_id UUID,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  sent_at TIMESTAMPTZ,
  -- Scrubbed plaintext (ADR 0016); must not store raw error payloads.
  error_message TEXT,
  retry_count INT NOT NULL DEFAULT 0,
  claimed_at TIMESTAMPTZ,
  -- Backoff time for a retry; scheduled_at stays immutable as "when this was
  -- meant to fire".
  next_attempt_at TIMESTAMPTZ
);

-- Index for queue processing
CREATE INDEX IF NOT EXISTS notification_queue_claim_idx ON public.notification_queue (COALESCE(next_attempt_at, scheduled_at)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS notification_queue_user_id_idx ON public.notification_queue (user_id);
CREATE INDEX IF NOT EXISTS notification_queue_ref_type_created_idx ON public.notification_queue (reference_id, type, created_at DESC) WHERE reference_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notification_queue_processing_claimed_idx ON public.notification_queue (claimed_at) WHERE status = 'processing';
CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_briefing_daily_dedup_idx ON public.notification_queue (user_id, type, ((scheduled_at AT TIME ZONE 'UTC')::date)) WHERE type IN ('briefing', 'evening') AND status IN ('pending', 'processing', 'sent');
CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_habit_reminder_daily_dedup_idx ON public.notification_queue (user_id, reference_id, ((scheduled_at AT TIME ZONE 'UTC')::date)) WHERE type = 'habit_reminder' AND reference_id IS NOT NULL AND status IN ('pending', 'processing', 'sent');

-- =============================================================================
-- 8. TRIGGERS: Auto-update updated_at
-- =============================================================================
-- A Re-seal rewrites only the ciphertext of unchanged text, so it keeps updated_at: a bump
-- would make a stale pending calendar edit win last-write-wins over a newer remote one.
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NULLIF(current_setting('request.headers', true), '')::json->>'x-kagelin-reseal' = '1' THEN
    NEW.updated_at = OLD.updated_at;
  ELSE
    NEW.updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER projects_updated_at
  BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER tasks_updated_at
  BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Auto-increment plaintext record version on non-reseal updates (ADR 0029).
CREATE OR REPLACE FUNCTION public.increment_record_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NULLIF(current_setting('request.headers', true), '')::json->>'x-kagelin-reseal' = '1' THEN
    NEW.version := OLD.version;
  ELSE
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_record_version() TO authenticated, service_role;

CREATE TRIGGER projects_increment_version
  BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

CREATE TRIGGER tasks_increment_version
  BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

CREATE TRIGGER push_subscriptions_updated_at
  BEFORE UPDATE ON push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- =============================================================================
-- 9. TRIGGER: Create Profile and Inbox on User Signup
-- =============================================================================
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  -- Create profile (use ON CONFLICT to avoid duplicates)
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      NEW.raw_user_meta_data->>'user_name',
      NEW.email
    )
  )
  ON CONFLICT (id) DO NOTHING;

  -- Create default Inbox project (only if not exists)
  INSERT INTO public.projects (user_id, name, is_inbox)
  SELECT NEW.id, 'Inbox', true
  WHERE NOT EXISTS (
    SELECT 1 FROM public.projects WHERE user_id = NEW.id AND is_inbox = true
  );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- handle_new_user runs only as an AFTER INSERT trigger on auth.users; trigger
-- firing does not check EXECUTE, so drop the implicit PUBLIC and default role
-- grants that would otherwise expose it on /rest/v1/rpc/*.
REVOKE EXECUTE ON FUNCTION handle_new_user() FROM PUBLIC, anon, authenticated;

-- Grant necessary permissions to the function
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT ALL ON public.profiles TO supabase_auth_admin;
GRANT ALL ON public.projects TO supabase_auth_admin;

-- Create trigger (note: cannot use OR REPLACE with triggers in PostgreSQL)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- =============================================================================
-- 10. NOTIFICATION HELPERS & SYNC
-- =============================================================================

-- A. Morning Briefing Helper
CREATE OR REPLACE FUNCTION get_users_for_morning_briefing()
RETURNS TABLE (id UUID, timezone TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id, p.timezone
  FROM public.profiles p
  WHERE
    -- Is it 8 AM in their timezone? (invalid timezones return NULL and skip the row)
    (public.at_timezone_or_null(now(), p.timezone))::time >= '08:00:00'
    AND (public.at_timezone_or_null(now(), p.timezone))::time < '09:00:00'
    AND COALESCE((p.settings->'notifications'->>'morning_briefing')::boolean, true)
    -- Haven't received a briefing in the last 20 hours
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_queue n
      WHERE n.user_id = p.id
      AND n.type = 'briefing'
      AND n.created_at > now() - interval '20 hours'
    );
END;
$$;

-- B. Evening Plan Helper
CREATE OR REPLACE FUNCTION get_users_for_evening_plan()
RETURNS TABLE (id UUID, timezone TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id, p.timezone
  FROM public.profiles p
  WHERE
    -- Is it 6 PM in their timezone? (invalid timezones return NULL and skip the row)
    (public.at_timezone_or_null(now(), p.timezone))::time >= '18:00:00'
    AND (public.at_timezone_or_null(now(), p.timezone))::time < '19:00:00'
    AND COALESCE((p.settings->'notifications'->>'evening_plan')::boolean, true)
    -- Haven't received an evening plan in the last 20 hours
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_queue n
      WHERE n.user_id = p.id
      AND n.type = 'evening'
      AND n.created_at > now() - interval '20 hours'
    );
END;
$$;

-- Briefing helpers are called only by the daily-briefing edge function as
-- service_role; drop the implicit PUBLIC and default role grants so anon/authenticated
-- can't reach them over /rest/v1/rpc/*.
REVOKE EXECUTE ON FUNCTION get_users_for_morning_briefing() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_users_for_evening_plan()     FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION get_users_for_morning_briefing() TO service_role;
GRANT EXECUTE ON FUNCTION get_users_for_evening_plan()     TO service_role;

-- B2. Queue Claim Helper
-- SKIP LOCKED lets concurrent process-queue runs take disjoint batches instead
-- of racing for the same rows. Rows stuck in 'processing' (sender crashed
-- mid-flight) become claimable again after 30 seconds — kept under timer_end's
-- 60s TTL so a reclaimed row still has retry budget left.
CREATE OR REPLACE FUNCTION public.claim_due_notifications(p_limit INT DEFAULT 50)
RETURNS SETOF public.notification_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- A row reclaimed this many times is abandoned rather than reclaimed
  -- forever. 3 mirrors MAX_RETRIES in _shared/push-delivery.ts.
  UPDATE public.notification_queue
  SET status = 'failed',
      error_message = 'abandoned after repeated incomplete delivery attempts'
  WHERE status = 'processing'
    AND claimed_at < now() - interval '30 seconds'
    AND retry_count >= 3;

  RETURN QUERY
  WITH candidates AS (
    SELECT c.id, COALESCE(c.next_attempt_at, c.scheduled_at) AS due_at
    FROM public.notification_queue c
    WHERE c.status = 'pending'
      AND COALESCE(c.next_attempt_at, c.scheduled_at) <= now()
    UNION ALL
    SELECT c.id, c.claimed_at AS due_at
    FROM public.notification_queue c
    WHERE c.status = 'processing'
      AND c.claimed_at < now() - interval '30 seconds'
  ),
  locked AS (
    SELECT q.id
    FROM public.notification_queue q
    JOIN candidates c ON c.id = q.id
    WHERE (q.status = 'pending'
           AND COALESCE(q.next_attempt_at, q.scheduled_at) <= now())
       OR (q.status = 'processing'
           AND q.claimed_at < now() - interval '30 seconds')
    ORDER BY c.due_at
    FOR UPDATE OF q SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.notification_queue q
  SET status = 'processing',
      claimed_at = now(),
      retry_count = CASE
        WHEN q.status = 'processing' THEN q.retry_count + 1
        ELSE q.retry_count
      END
  FROM locked
  WHERE q.id = locked.id
  RETURNING q.*;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_due_notifications(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_notifications(INT) TO service_role;

CREATE OR REPLACE FUNCTION public.has_upcoming_notifications(p_window_seconds INT DEFAULT 60)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.notification_queue
    WHERE status = 'pending'
      AND COALESCE(next_attempt_at, scheduled_at) <= now() + make_interval(secs => p_window_seconds)
  ) OR EXISTS (
    SELECT 1 FROM public.notification_queue
    WHERE status = 'processing'
  );
$$;

REVOKE EXECUTE ON FUNCTION public.has_upcoming_notifications(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_upcoming_notifications(INT) TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_briefing_notifications(p_rows JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inserted INTEGER;
BEGIN
  INSERT INTO public.notification_queue (user_id, type, scheduled_at, payload)
  SELECT
    (r->>'user_id')::uuid,
    r->>'type',
    (r->>'scheduled_at')::timestamptz,
    r->'payload'
  FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) AS r
  ON CONFLICT DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_briefing_notifications(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_briefing_notifications(JSONB) TO service_role;

-- B3. Scheduler
-- Declared here rather than left to the dashboard, so the cron job is
-- reviewable and restorable from backup rather than failing silently.
--
-- Credentials come from Vault, never from this file. Set them once per project:
--     select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--     select vault.create_secret('<service-role-key>', 'service_role_key');

CREATE OR REPLACE FUNCTION public.invoke_edge_function(p_function TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url TEXT;
  v_key TEXT;
BEGIN
  IF p_function IS NULL OR p_function NOT IN ('process-queue', 'daily-briefing') THEN
    RAISE EXCEPTION 'invoke_edge_function: unauthorized function name "%"', p_function;
  END IF;

  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets WHERE name = 'project_url';

  SELECT decrypted_secret INTO v_key
  FROM vault.decrypted_secrets WHERE name = 'service_role_key';

  -- Raise rather than silently no-op: surfaces in cron.job_run_details.return_message.
  IF v_url IS NULL OR v_key IS NULL THEN
    RAISE EXCEPTION
      'invoke_edge_function(%): vault secrets project_url and/or service_role_key are not set',
      p_function;
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/' || p_function,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key,
      'apikey', v_key
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invoke_edge_function(TEXT) FROM PUBLIC, anon, authenticated;

-- Unschedule first so a re-run of this file doesn't error on a duplicate
-- jobname. Overlapping process-queue runs are safe: claim_due_notifications
-- takes rows with FOR UPDATE SKIP LOCKED.
SELECT cron.unschedule(jobname)
FROM cron.job
WHERE jobname IN ('process-notification-queue', 'system-daily-briefing');

SELECT cron.schedule(
  'process-notification-queue',
  '* * * * *',
  $$SELECT public.invoke_edge_function('process-queue')$$
);

SELECT cron.schedule(
  'system-daily-briefing',
  '0 * * * *',
  $$SELECT public.invoke_edge_function('daily-briefing')$$
);

-- pg_net logs every HTTP request/response into net._http_response and never
-- prunes it automatically. Prune daily at 03:00 UTC keeping responses from the last hour.
SELECT cron.unschedule(jobname)
FROM cron.job
WHERE jobname = 'prune-pgnet-responses';

SELECT cron.schedule(
  'prune-pgnet-responses',
  '0 3 * * *',
  $$DELETE FROM net._http_response WHERE created < now() - interval '1 hour'$$
);

-- Returns encrypted payload envelope for valid ciphertext, or NULL to omit via jsonb_strip_nulls.
-- Scheme literals below must match SCHEME and SCHEME_V2 in src/lib/crypto/envelope.ts.
CREATE OR REPLACE FUNCTION public.encrypted_notification_body(
  template TEXT,
  ciphertext TEXT
)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN ciphertext ~ '^xchacha20poly1305-v[12]:'
    THEN jsonb_build_object('template', template, 'ciphertext', ciphertext)
  END;
$$;

-- Called from SECURITY INVOKER notification triggers, which run as authenticated.
REVOKE EXECUTE ON FUNCTION public.encrypted_notification_body(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.encrypted_notification_body(TEXT, TEXT) TO authenticated;

-- An unrecognised profile timezone must skip that user, not abort the per-minute batch.
CREATE OR REPLACE FUNCTION public.at_timezone_or_null(ts TIMESTAMPTZ, tz TEXT)
RETURNS TIMESTAMP
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  RETURN ts AT TIME ZONE tz;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN NULL;
END;
$$;

-- Called from SECURITY INVOKER notification triggers, which run as authenticated.
REVOKE EXECUTE ON FUNCTION public.at_timezone_or_null(TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.at_timezone_or_null(TIMESTAMPTZ, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_due_habit_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.notification_queue (user_id, scheduled_at, type, payload, reference_id)
  SELECT
    h.user_id,
    now(),
    'habit_reminder',
    jsonb_strip_nulls(jsonb_build_object(
      'title', 'Habit reminder',
      'body', CASE WHEN NULLIF(h.question, '') IS NOT NULL THEN 'You have a habit scheduled now.' ELSE 'Time to check in.' END,
      'encryptedTitle', public.encrypted_notification_body('{}', h.name),
      'encrypted', CASE WHEN NULLIF(h.question, '') IS NOT NULL
                        THEN public.encrypted_notification_body('{}', h.question)
                        ELSE NULL
                   END,
      'data', jsonb_build_object(
        'url', '/habits',
        'habitId', h.id,
        'date', to_char(t.remind_ts::date, 'YYYY-MM-DD'),
        'habitKind', h.habit_type
      )
    )),
    h.id
  FROM public.habits h
  JOIN public.profiles p ON p.id = h.user_id
  CROSS JOIN LATERAL (
    SELECT
      s.local_now,
      -- Reminders due just before midnight belong to yesterday when evaluated past 00:00.
      CASE WHEN s.remind_at > s.local_now::time
        THEN s.local_now::date - 1
        ELSE s.local_now::date
      END + s.remind_at AS remind_ts
    FROM (
      SELECT
        public.at_timezone_or_null(now(), p.timezone) AS local_now,
        -- Guards against malformed text aborting the batch on cast.
        CASE WHEN h.reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          THEN h.reminder_time::time
        END AS remind_at
    ) s
  ) t
  WHERE h.archived_at IS NULL
    AND (h.reminder_days >> EXTRACT(DOW FROM t.remind_ts)::int) & 1 = 1
    AND t.local_now - t.remind_ts < interval '10 minutes'
    AND NOT EXISTS (
      SELECT 1 FROM public.habit_entries e
      WHERE e.habit_id = h.id AND e.date = t.remind_ts::date
    )
    AND public.habit_window_unsatisfied(h, t.remind_ts::date)
    AND (p.settings->'notifications'->>'habit_reminders')::boolean IS NOT FALSE
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_queue n
      WHERE n.reference_id = h.id
        AND n.type = 'habit_reminder'
        AND n.created_at > now() - interval '20 hours'
    )
  ON CONFLICT DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_due_habit_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_due_habit_reminders() TO service_role;

CREATE OR REPLACE FUNCTION public.get_briefing_counts(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tz TEXT;
  local_now TIMESTAMP;
  day_start TIMESTAMPTZ;
  day_end TIMESTAMPTZ;
  local_date DATE;
  tasks_today BIGINT;
  overdue BIGINT;
  due_today BIGINT;
BEGIN
  SELECT timezone INTO tz FROM public.profiles WHERE id = p_user_id;
  local_now := public.at_timezone_or_null(now(), tz);
  IF local_now IS NULL THEN
    RETURN NULL;
  END IF;

  local_date := local_now::date;
  day_start := local_date::timestamp AT TIME ZONE tz;
  day_end := (local_date + 1)::timestamp AT TIME ZONE tz;

  SELECT
    count(*) FILTER (WHERE t.do_date >= day_start AND t.do_date < day_end),
    count(*) FILTER (WHERE COALESCE(t.do_date, t.due_date) < day_start),
    count(*) FILTER (WHERE t.due_date >= day_start AND t.due_date < day_end)
  INTO tasks_today, overdue, due_today
  FROM public.tasks t
  WHERE t.user_id = p_user_id AND NOT t.is_completed;

  RETURN jsonb_build_object(
    'tasksToday', tasks_today,
    'overdue', overdue,
    'dueToday', due_today,
    'eventsToday', (
      SELECT count(*) FROM public.calendar_events ev
      WHERE ev.user_id = p_user_id AND NOT COALESCE(ev.is_archived, false)
        AND ev.start_time < day_end AND ev.end_time > day_start
    ),
    'habitsPending', (
      SELECT count(*) FROM public.habits h
      WHERE h.user_id = p_user_id AND h.archived_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.habit_entries e
          WHERE e.habit_id = h.id AND e.date = local_date
        )
        AND public.habit_window_unsatisfied(h, local_date)
    )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_briefing_counts(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_briefing_counts(UUID) TO service_role;
-- Names leave only as ciphertext so the server cannot read them (ADR 0016); unencrypted rows yield no name.
CREATE OR REPLACE FUNCTION public.get_briefing_facts(p_user_id UUID, p_kind TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tz TEXT;
  local_now TIMESTAMP;
  local_date DATE;
  today_start TIMESTAMPTZ;
  today_end TIMESTAMPTZ;
  target_start TIMESTAMPTZ;
  target_end TIMESTAMPTZ;
  counts JSONB;
  next_up JSONB;
BEGIN
  IF p_kind NOT IN ('morning', 'evening') THEN
    RAISE EXCEPTION 'unknown briefing kind: %', p_kind;
  END IF;

  SELECT timezone INTO tz FROM public.profiles WHERE id = p_user_id;
  local_now := public.at_timezone_or_null(now(), tz);
  IF local_now IS NULL THEN
    RETURN NULL;
  END IF;

  local_date := local_now::date;
  today_start := local_date::timestamp AT TIME ZONE tz;
  today_end := (local_date + 1)::timestamp AT TIME ZONE tz;

  IF p_kind = 'morning' THEN
    target_start := today_start;
    target_end := today_end;
    counts := public.get_briefing_counts(p_user_id);
  ELSE
    target_start := today_end;
    target_end := (local_date + 2)::timestamp AT TIME ZONE tz;
    counts := jsonb_build_object(
      'tasksFinished', (
        SELECT count(*) FROM public.tasks t
        WHERE t.user_id = p_user_id AND t.is_completed
          AND t.completed_at >= today_start AND t.completed_at < today_end
      ),
      -- Skipped habits are stored as -2.
      'habitsFinished', (
        SELECT count(*) FROM public.habit_entries e
        JOIN public.habits h ON h.id = e.habit_id
        WHERE h.user_id = p_user_id AND h.archived_at IS NULL
          AND e.date = local_date AND e.value > 0
      ),
      'tasksTomorrow', (
        SELECT count(*) FROM public.tasks t
        WHERE t.user_id = p_user_id AND NOT t.is_completed
          AND t.do_date >= target_start AND t.do_date < target_end
      ),
      'eventsTomorrow', (
        SELECT count(*) FROM public.calendar_events ev
        WHERE ev.user_id = p_user_id AND NOT COALESCE(ev.is_archived, false)
          AND ev.start_time < target_end AND ev.end_time > target_start
      )
    );
  END IF;

  -- All-day events have no start time to announce.
  SELECT jsonb_build_object(
    'ciphertext', (public.encrypted_notification_body('{}', ev.title))->>'ciphertext',
    'eventId', ev.id,
    'time', to_char(ev.start_time AT TIME ZONE tz, 'HH24:MI')
  )
  INTO next_up
  FROM public.calendar_events ev
  WHERE ev.user_id = p_user_id
    AND NOT COALESCE(ev.is_archived, false)
    AND NOT COALESCE(ev.all_day, false)
    AND ev.start_time >= GREATEST(now(), target_start)
    AND ev.start_time < target_end
  ORDER BY ev.start_time
  LIMIT 1;

  IF next_up IS NULL THEN
    SELECT jsonb_build_object(
      'ciphertext', (public.encrypted_notification_body('{}', t.content))->>'ciphertext',
      'taskId', t.id
    )
    INTO next_up
    FROM public.tasks t
    WHERE t.user_id = p_user_id AND NOT t.is_completed
      AND t.do_date >= target_start AND t.do_date < target_end
    ORDER BY t.priority, t.do_date, t.created_at
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object('counts', counts, 'nextUp', next_up);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_briefing_facts(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_briefing_facts(UUID, TEXT) TO service_role;

SELECT cron.unschedule(jobname)
FROM cron.job
WHERE jobname IS NOT NULL
  AND command ILIKE '%enqueue_due_habit_reminders%';

SELECT cron.schedule(
  'enqueue-habit-reminders',
  '* * * * *',
  $$SELECT public.enqueue_due_habit_reminders()$$
);

CREATE OR REPLACE FUNCTION handle_task_notification_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  user_settings JSONB;
  tz TEXT;
  due_dow INT;
  do_dow INT;
  local_due TIMESTAMP;
  local_do TIMESTAMP;
BEGIN
  -- Reorders and sync touches change nothing a reminder shows; leave pending ones, snoozes included.
  IF TG_OP = 'UPDATE'
     AND OLD.is_completed IS NOT DISTINCT FROM NEW.is_completed
     AND OLD.due_date IS NOT DISTINCT FROM NEW.due_date
     AND OLD.do_date IS NOT DISTINCT FROM NEW.do_date
     AND OLD.recurrence IS NOT DISTINCT FROM NEW.recurrence
     AND OLD.reminder_days IS NOT DISTINCT FROM NEW.reminder_days THEN
    -- Preserve pending reminders across text changes and re-seals by refreshing ciphertext.
    IF OLD.content IS DISTINCT FROM NEW.content AND NEW.content ~ '^xchacha20poly1305-v[12]:' THEN
      UPDATE public.notification_queue
      SET payload = jsonb_set(payload, '{encrypted,ciphertext}', to_jsonb(NEW.content))
      WHERE reference_id = NEW.id
        AND status = 'pending'
        AND type IN ('due_date', 'do_date')
        AND scheduled_at > now()
        AND payload ? 'encrypted';
    END IF;
    RETURN NEW;
  END IF;

  -- Cancel only task-owned due/do notifications; leave timer_end rows and past-due rows (#155) untouched.
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.notification_queue
    SET status = 'cancelled'
    WHERE reference_id = OLD.id
      AND status = 'pending'
      AND type IN ('due_date', 'do_date')
      AND scheduled_at > now();
  END IF;

  IF (TG_OP IN ('INSERT', 'UPDATE')) AND (NEW.is_completed = FALSE) THEN
    SELECT settings, timezone INTO user_settings, tz FROM public.profiles WHERE id = NEW.user_id;

    IF NEW.due_date IS NOT NULL THEN
      local_due := COALESCE(public.at_timezone_or_null(NEW.due_date, tz), NEW.due_date AT TIME ZONE 'UTC');
      due_dow := EXTRACT(DOW FROM local_due)::int;
    END IF;

    IF (user_settings->'notifications'->>'due_date_alerts')::boolean IS NOT FALSE 
       AND NEW.due_date IS NOT NULL AND NEW.due_date > now()
       AND ((COALESCE(NEW.reminder_days, 127) >> due_dow) & 1 = 1) THEN
      INSERT INTO public.notification_queue (user_id, scheduled_at, type, payload, reference_id)
      VALUES (NEW.user_id, NEW.due_date, 'due_date',
              jsonb_strip_nulls(jsonb_build_object(
                'title', 'Task Due Soon',
                'body', 'You have a task due now.',
                'encrypted', public.encrypted_notification_body(
                  'Your task "{}" is due now.', NEW.content),
                'data', jsonb_build_object('url', '/', 'taskId', NEW.id, 'reminderType', 'due_date', 'recurring', COALESCE(jsonb_typeof(NEW.recurrence), 'null') <> 'null')
              )),
              NEW.id)
      ON CONFLICT (user_id, type, scheduled_at, reference_id) WHERE status = 'pending' AND type IN ('due_date', 'do_date') DO NOTHING;
    END IF;

    IF NEW.do_date IS NOT NULL THEN
      local_do := COALESCE(public.at_timezone_or_null(NEW.do_date, tz), NEW.do_date AT TIME ZONE 'UTC');
      do_dow := EXTRACT(DOW FROM local_do)::int;
    END IF;

    IF (user_settings->'notifications'->>'do_date_alerts')::boolean IS NOT FALSE
       AND NEW.do_date IS NOT NULL AND NEW.do_date > now()
       AND ((COALESCE(NEW.reminder_days, 127) >> do_dow) & 1 = 1) THEN
      INSERT INTO public.notification_queue (user_id, scheduled_at, type, payload, reference_id)
      VALUES (NEW.user_id, NEW.do_date, 'do_date',
              jsonb_strip_nulls(jsonb_build_object(
                'title', 'Time to focus',
                'body', 'You have a task scheduled now.',
                'encrypted', public.encrypted_notification_body(
                  'Scheduled: {}', NEW.content),
                'data', jsonb_build_object('url', '/', 'taskId', NEW.id, 'reminderType', 'do_date', 'recurring', COALESCE(jsonb_typeof(NEW.recurrence), 'null') <> 'null')
              )),
              NEW.id)
      ON CONFLICT (user_id, type, scheduled_at, reference_id) WHERE status = 'pending' AND type IN ('due_date', 'do_date') DO NOTHING;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_task_notification_sync() FROM PUBLIC, anon, authenticated;

-- D. Sync Trigger on Tasks
DROP TRIGGER IF EXISTS sync_task_notifications ON public.tasks;
CREATE TRIGGER sync_task_notifications
AFTER INSERT OR UPDATE OR DELETE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION handle_task_notification_sync();

-- =============================================================================
-- 9. ROW LEVEL SECURITY (RLS)
-- =============================================================================

-- Enable RLS on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE focus_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_queue ENABLE ROW LEVEL SECURITY;

-- Profiles: Users can only access their own profile
CREATE POLICY "Users can view own profile" ON profiles
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON profiles
  FOR UPDATE USING (auth.uid() = id);
-- The policy above has no column restriction — without this, any
-- authenticated user could self-grant admin via
-- supabase.from('profiles').update({ is_admin: true }).
--
-- Column-level REVOKE cannot subtract from Supabase's default table-level
-- GRANT ALL; drop table-level UPDATE and re-grant only user-editable columns.
-- Any column added to profiles later is non-writable by default (fail closed).
REVOKE UPDATE ON profiles FROM anon, authenticated;
GRANT UPDATE (display_name, settings, timezone) ON profiles TO authenticated;

-- Projects: Users can only access their own projects
CREATE POLICY "Users can view own projects" ON projects
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own projects" ON projects
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own projects" ON projects
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own projects" ON projects
  FOR DELETE USING (auth.uid() = user_id);

-- Tasks: Users can only access their own tasks
CREATE POLICY "Users can view own tasks" ON tasks
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own tasks" ON tasks
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (
      project_id IS NULL 
      OR EXISTS (SELECT 1 FROM projects WHERE projects.id = project_id AND projects.user_id = auth.uid())
    )
  );
CREATE POLICY "Users can update own tasks" ON tasks
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (
      project_id IS NULL 
      OR EXISTS (SELECT 1 FROM projects WHERE projects.id = project_id AND projects.user_id = auth.uid())
    )
  );
CREATE POLICY "Users can delete own tasks" ON tasks
  FOR DELETE USING (auth.uid() = user_id);

-- Labels: Users can only access their own labels
CREATE POLICY "Users can view own labels" ON labels
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own labels" ON labels
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own labels" ON labels
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own labels" ON labels
  FOR DELETE USING (auth.uid() = user_id);

-- Task Labels: Access through task ownership AND label ownership
CREATE POLICY "Users can view own task_labels" ON task_labels
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_labels.task_id AND tasks.user_id = auth.uid())
  );
CREATE POLICY "Users can insert own task_labels" ON task_labels
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_labels.task_id AND tasks.user_id = auth.uid())
    AND
    EXISTS (SELECT 1 FROM labels WHERE labels.id = task_labels.label_id AND labels.user_id = auth.uid())
  );
CREATE POLICY "Users can delete own task_labels" ON task_labels
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_labels.task_id AND tasks.user_id = auth.uid())
  );

-- Focus Logs: Users can only access their own logs
CREATE POLICY "Users can view own focus_logs" ON focus_logs
  FOR SELECT USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can insert own focus_logs" ON focus_logs
  FOR INSERT WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      task_id IS NULL 
      OR EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id AND tasks.user_id = (select auth.uid()))
    )
    AND (
      habit_id IS NULL
      OR EXISTS (SELECT 1 FROM habits WHERE habits.id = habit_id AND habits.user_id = (select auth.uid()))
    )
  );
CREATE POLICY "Users can update own focus_logs" ON focus_logs
  FOR UPDATE USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      task_id IS NULL 
      OR EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id AND tasks.user_id = (select auth.uid()))
    )
    AND (
      habit_id IS NULL
      OR EXISTS (SELECT 1 FROM habits WHERE habits.id = habit_id AND habits.user_id = (select auth.uid()))
    )
  );

-- Push Subscriptions: Users can only access their own subscriptions (capped at 15 per user)
CREATE OR REPLACE FUNCTION public.enforce_push_subscription_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.push_subscriptions
    WHERE user_id = NEW.user_id AND endpoint = NEW.endpoint
  ) THEN
    RETURN NEW;
  END IF;
  IF (SELECT count(*) FROM public.push_subscriptions WHERE user_id = NEW.user_id) >= 15 THEN
    RAISE EXCEPTION 'push_subscriptions limit reached (max 15 per user)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
GRANT EXECUTE ON FUNCTION public.enforce_push_subscription_cap() TO authenticated;

DROP TRIGGER IF EXISTS push_subscriptions_cap_check ON public.push_subscriptions;
CREATE TRIGGER push_subscriptions_cap_check
  BEFORE INSERT ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_push_subscription_cap();

CREATE POLICY "Users can view own push_subscriptions" ON push_subscriptions
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own push_subscriptions" ON push_subscriptions
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own push_subscriptions" ON push_subscriptions
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own push_subscriptions" ON push_subscriptions
  FOR DELETE USING (auth.uid() = user_id);

-- Notification Queue: Users can view/reseal/cancel own rows, but cannot insert or reset delivery state
REVOKE INSERT, UPDATE ON public.notification_queue FROM authenticated;
GRANT UPDATE (payload, status, error_message) ON public.notification_queue TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_notification_queue_authenticated_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated'
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'authenticated users may only cancel notifications'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
GRANT EXECUTE ON FUNCTION public.guard_notification_queue_authenticated_update() TO authenticated;

DROP TRIGGER IF EXISTS notification_queue_guard_authenticated_update ON public.notification_queue;
CREATE TRIGGER notification_queue_guard_authenticated_update
  BEFORE UPDATE ON public.notification_queue
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_queue_authenticated_update();

CREATE POLICY "Users can view own notification_queue" ON notification_queue
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can update own notification_queue" ON notification_queue
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own notification_queue" ON notification_queue
  FOR DELETE USING (auth.uid() = user_id);

-- =============================================================================
-- 11. MIGRATION: 20260109_rls_hardening (Validation Constraints)
-- =============================================================================

-- Projects Table Constraints
ALTER TABLE public.projects
  ADD CONSTRAINT projects_color_check CHECK (color ~* '^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$');

-- =============================================================================
-- 12. HABITS & HABIT_ENTRIES
-- =============================================================================

-- A. Habits Table
CREATE TABLE IF NOT EXISTS public.habits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT DEFAULT '#4B6CB7',
  icon TEXT,
  start_date DATE,
  sort_order INT NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  archived_at TIMESTAMPTZ,
  -- Links to its raw record in habit_imports for round-trip export (ADR 0006).
  source_uuid TEXT,
  question TEXT,
  reminder_time TEXT,
  reminder_days INT NOT NULL DEFAULT 127,
  show_on_calendar BOOLEAN NOT NULL DEFAULT false,
  allow_focus_timer BOOLEAN NOT NULL DEFAULT false,
  default_duration_minutes INT CHECK (default_duration_minutes IS NULL OR default_duration_minutes > 0),
  habit_type TEXT NOT NULL DEFAULT 'boolean' CHECK (habit_type IN ('boolean', 'measurable')),
  frequency_count INTEGER,
  frequency_period TEXT DEFAULT 'day' CHECK (frequency_period IN ('day', 'week', 'month')),
  target_type TEXT DEFAULT 'at_least' CHECK (target_type IN ('at_least', 'at_most')),
  target_value REAL,
  unit TEXT,
  -- N-in-D window length; source of truth over frequency_period (ADR 0019).
  frequency_days INT CHECK (frequency_days BETWEEN 1 AND 365)
);

-- Index for faster user-scoped lookups
-- Covered by habits_user_sort_idx (user_id, sort_order).

-- Index for user-scoped ordered fetches (compact/grid views sort by sort_order)
CREATE INDEX IF NOT EXISTS habits_user_sort_idx ON public.habits (user_id, sort_order);

-- Updated At Trigger
CREATE TRIGGER habits_updated_at
  BEFORE UPDATE ON public.habits
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER habits_increment_version
  BEFORE UPDATE ON public.habits
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

-- Pre-ADR-0019 clients update only frequency_period; keep frequency_days in sync.
CREATE OR REPLACE FUNCTION public.sync_habit_frequency_days()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.frequency_period IS DISTINCT FROM OLD.frequency_period
     AND NEW.frequency_days IS NOT DISTINCT FROM OLD.frequency_days
     AND OLD.frequency_period IS NOT NULL
     AND NEW.frequency_period IS NOT NULL THEN
    NEW.frequency_days := CASE NEW.frequency_period
      WHEN 'week' THEN 7
      WHEN 'month' THEN 30
      ELSE 1
    END;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER habits_sync_frequency_days
  BEFORE UPDATE OF frequency_period ON public.habits
  FOR EACH ROW EXECUTE FUNCTION public.sync_habit_frequency_days();

-- Atomic reorder: one transactional UPDATE for all rows so a partial failure
-- can't leave a half-reordered set. SECURITY INVOKER keeps RLS scoping in force.
CREATE OR REPLACE FUNCTION public.reorder_habits(updates jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.habits AS h
  SET sort_order = (u.value ->> 'sort_order')::int
  FROM jsonb_array_elements(updates) AS u
  WHERE h.id = (u.value ->> 'id')::uuid;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reorder_habits(jsonb) TO authenticated;

-- B. Habit Entries Table
CREATE TABLE IF NOT EXISTS public.habit_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  habit_id UUID NOT NULL REFERENCES public.habits(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  value REAL DEFAULT 1,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  UNIQUE(habit_id, date)
);

-- Index for performance
-- Covered by UNIQUE(habit_id, date) constraint index.

-- Notes are sealed for the row id; upserts on (habit_id, date) must not change it.
CREATE OR REPLACE FUNCTION public.keep_habit_entry_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'habit_entries.id cannot change'
      USING ERRCODE = 'check_violation', HINT = 'habit_entry_id_changed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER habit_entries_keep_id
  BEFORE UPDATE ON public.habit_entries
  FOR EACH ROW EXECUTE FUNCTION public.keep_habit_entry_id();

CREATE OR REPLACE FUNCTION public.habit_window_unsatisfied(p_habit public.habits, p_date DATE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (
    SELECT count(*) FROM public.habit_entries e
    WHERE e.habit_id = p_habit.id
      AND e.date BETWEEN p_date - (
        COALESCE(
          p_habit.frequency_days,
          CASE p_habit.frequency_period WHEN 'week' THEN 7 WHEN 'month' THEN 30 ELSE 1 END
        ) - 1
      ) AND p_date
      AND e.value >= 0
      -- Mirrors dayValue() >= 1 in src/lib/utils/habit-score.ts.
      AND CASE
        WHEN p_habit.habit_type = 'measurable' AND p_habit.target_value > 0 THEN
          CASE p_habit.target_type
            WHEN 'at_least' THEN e.value >= p_habit.target_value
            WHEN 'at_most' THEN e.value <= p_habit.target_value
            ELSE e.value >= 1
          END
        WHEN p_habit.habit_type = 'measurable' AND p_habit.target_value IS NOT NULL
          AND p_habit.target_type = 'at_most' THEN e.value <= 0
        WHEN p_habit.habit_type = 'measurable' THEN e.value >= 1
        ELSE e.value = 1
      END
  ) < COALESCE(p_habit.frequency_count, 1);
$$;

REVOKE EXECUTE ON FUNCTION public.habit_window_unsatisfied(public.habits, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.habit_window_unsatisfied(public.habits, DATE) TO service_role;

-- C. ROW LEVEL SECURITY (RLS)
ALTER TABLE public.habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.habit_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own habits" ON public.habits
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own habits" ON public.habits
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own habits" ON public.habits
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own habits" ON public.habits
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "Users can view own habit_entries" ON public.habit_entries
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.habits WHERE public.habits.id = habit_entries.habit_id AND public.habits.user_id = auth.uid())
  );
CREATE POLICY "Users can insert own habit_entries" ON public.habit_entries
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.habits WHERE public.habits.id = habit_entries.habit_id AND public.habits.user_id = auth.uid())
  );
CREATE POLICY "Users can update own habit_entries" ON public.habit_entries
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.habits WHERE public.habits.id = habit_entries.habit_id AND public.habits.user_id = auth.uid())
  );
CREATE POLICY "Users can delete own habit_entries" ON public.habit_entries
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.habits WHERE public.habits.id = habit_entries.habit_id AND public.habits.user_id = auth.uid())
  );

CREATE OR REPLACE FUNCTION public.record_habit_entry(
  p_habit_id UUID,
  p_date DATE,
  p_state TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_habit_type TEXT;
BEGIN
  IF p_state NOT IN ('done', 'skipped') THEN
    RAISE EXCEPTION 'invalid state: %', p_state;
  END IF;

  SELECT habit_type INTO v_habit_type FROM public.habits WHERE id = p_habit_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF p_state = 'done' AND v_habit_type = 'measurable' THEN
    RETURN 'measurable';
  END IF;

  -- Preserves existing notes on conflict.
  INSERT INTO public.habit_entries (habit_id, date, value)
  VALUES (p_habit_id, p_date, CASE p_state WHEN 'done' THEN 1 ELSE -2 END)
  ON CONFLICT (habit_id, date) DO UPDATE SET value = EXCLUDED.value;

  RETURN 'ok';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_habit_entry(UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_habit_entry(UUID, DATE, TEXT) TO authenticated;

-- D. Habit Imports: raw provenance for round-trip export, write-once/immutable (ADR 0006)
CREATE TABLE IF NOT EXISTS public.habit_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_app TEXT NOT NULL DEFAULT 'uhabits',
  -- Client-encrypted (ADR 0016). raw holds JSON ciphertext; do not use JSONB operators.
  file_name TEXT,
  raw JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS habit_imports_user_id_idx ON public.habit_imports (user_id);

ALTER TABLE public.habit_imports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own habit_imports" ON public.habit_imports
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own habit_imports" ON public.habit_imports
  FOR INSERT WITH CHECK (auth.uid() = user_id);
-- Only the Re-seal updates a row, to rewrite its sealing; the content stays as imported.
CREATE POLICY "Users can update own habit_imports" ON public.habit_imports
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own habit_imports" ON public.habit_imports
  FOR DELETE USING (auth.uid() = user_id);


-- =============================================================================
-- 13. CALENDAR_EVENTS TABLE (Native & Synced Events)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  
  -- Core Event Fields (RFC 5545 compliant)
  title TEXT NOT NULL,
  description TEXT,
  location TEXT,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  all_day BOOLEAN DEFAULT false,
  reminder_minutes INTEGER,
  
  -- Categorization
  color TEXT DEFAULT '#4B6CB7',
  category TEXT,
  
  -- Recurrence (RRULE storage)
  recurrence_rule TEXT,
  
  -- Sync Metadata (for CalDAV/ICS sync)
  remote_id TEXT,
  remote_calendar_id UUID,
  etag TEXT,
  ics_uid TEXT,
  sync_state TEXT CHECK (sync_state IN ('pending_create', 'pending_update', 'pending_delete')),
  
  -- Soft Deletion (per D-48-06)
  is_archived BOOLEAN DEFAULT false,
  
  -- Flexible Metadata (per D-48-07 Hybrid Mapping)
  metadata JSONB DEFAULT '{}',
  
  -- Timestamps
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  
  CONSTRAINT calendar_events_end_after_start CHECK (end_time >= start_time)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS calendar_events_user_id_idx ON public.calendar_events (user_id);
CREATE INDEX IF NOT EXISTS calendar_events_start_time_idx ON public.calendar_events (start_time);
CREATE INDEX IF NOT EXISTS calendar_events_remote_id_idx ON public.calendar_events (remote_id) WHERE remote_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_user_ics_uid_key ON public.calendar_events (user_id, ics_uid) WHERE ics_uid IS NOT NULL;
CREATE INDEX IF NOT EXISTS calendar_events_sync_state_idx ON public.calendar_events (sync_state) WHERE sync_state IS NOT NULL;

-- Updated At Trigger
CREATE TRIGGER calendar_events_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER calendar_events_increment_version
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_event_pending_dedup_idx
  ON public.notification_queue (user_id, type, scheduled_at, reference_id)
  WHERE status = 'pending' AND type = 'event_reminder';

-- Recurring series are skipped: nothing parses RRULEs yet.
CREATE OR REPLACE FUNCTION public.handle_event_notification_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  user_settings JSONB;
  tz TEXT;
  utc_start TIMESTAMP;
  event_day DATE;
  remind_local TIMESTAMP;
  remind_at TIMESTAMPTZ;
  lead_template TEXT;
BEGIN
  -- Reorders and sync touches change nothing a reminder shows; leave pending ones, snoozes included.
  IF TG_OP = 'UPDATE'
     AND OLD.start_time IS NOT DISTINCT FROM NEW.start_time
     AND OLD.reminder_minutes IS NOT DISTINCT FROM NEW.reminder_minutes
     AND OLD.is_archived IS NOT DISTINCT FROM NEW.is_archived
     AND OLD.sync_state IS NOT DISTINCT FROM NEW.sync_state
     AND OLD.all_day IS NOT DISTINCT FROM NEW.all_day
     AND OLD.recurrence_rule IS NOT DISTINCT FROM NEW.recurrence_rule THEN
    -- Preserve pending reminders across text changes and re-seals by refreshing ciphertext.
    IF OLD.title IS DISTINCT FROM NEW.title AND NEW.title ~ '^xchacha20poly1305-v[12]:' THEN
      UPDATE public.notification_queue
      SET payload = jsonb_set(payload, '{encrypted,ciphertext}', to_jsonb(NEW.title))
      WHERE reference_id = NEW.id
        AND status = 'pending'
        AND type = 'event_reminder'
        AND scheduled_at > now()
        AND payload ? 'encrypted';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.notification_queue
    SET status = 'cancelled'
    WHERE reference_id = OLD.id
      AND status = 'pending'
      AND type = 'event_reminder'
      AND scheduled_at > now();
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE')
     AND NEW.reminder_minutes IS NOT NULL
     AND NOT COALESCE(NEW.is_archived, false)
     AND NEW.sync_state IS DISTINCT FROM 'pending_delete'
     AND COALESCE(NEW.recurrence_rule, '') = '' THEN
    SELECT settings, timezone INTO user_settings, tz FROM public.profiles WHERE id = NEW.user_id;

    IF (user_settings->'notifications'->>'event_reminders')::boolean IS NOT FALSE THEN
      IF NEW.all_day THEN
        IF public.at_timezone_or_null(now(), tz) IS NULL THEN
          RETURN NEW;
        END IF;
        -- Synced all-day events start at UTC midnight; native ones at local midnight.
        utc_start := NEW.start_time AT TIME ZONE 'UTC';
        IF utc_start::time = '00:00' THEN
          event_day := utc_start::date;
        ELSE
          event_day := (NEW.start_time AT TIME ZONE tz)::date;
        END IF;
        remind_local := (event_day - (NEW.reminder_minutes >= 1440)::int)::timestamp + TIME '09:00';
        remind_at := remind_local AT TIME ZONE tz;
        -- ADR 0018: a local time that does not exist that day is skipped.
        IF (remind_at AT TIME ZONE tz) <> remind_local THEN
          RETURN NEW;
        END IF;
        lead_template := CASE WHEN NEW.reminder_minutes >= 1440
          THEN '"{}" is tomorrow' ELSE '"{}" is today' END;
      ELSE
        remind_at := NEW.start_time - make_interval(mins => NEW.reminder_minutes);
        lead_template := CASE WHEN NEW.reminder_minutes = 0
          THEN '"{}" is starting now'
          WHEN NEW.reminder_minutes = 60 THEN '"{}" starts in 1 hour'
          WHEN NEW.reminder_minutes = 1440 THEN '"{}" starts in 1 day'
          ELSE '"{}" starts in ' || NEW.reminder_minutes || ' minutes' END;
      END IF;

      IF remind_at > now() THEN
        INSERT INTO public.notification_queue (user_id, scheduled_at, type, payload, reference_id)
        VALUES (NEW.user_id, remind_at, 'event_reminder',
                jsonb_strip_nulls(jsonb_build_object(
                  'title', 'Upcoming event',
                  'body', 'You have an event coming up.',
                  'encrypted', public.encrypted_notification_body(lead_template, NEW.title),
                  'data', jsonb_build_object('url', '/calendar', 'eventId', NEW.id, 'reminderType', 'event_reminder')
                )),
                NEW.id)
        ON CONFLICT (user_id, type, scheduled_at, reference_id) WHERE status = 'pending' AND type = 'event_reminder' DO NOTHING;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_event_notification_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_event_notifications ON public.calendar_events;
CREATE TRIGGER sync_event_notifications
AFTER INSERT OR UPDATE OR DELETE ON public.calendar_events
FOR EACH ROW EXECUTE FUNCTION public.handle_event_notification_sync();

-- Snooze: re-queue a sent task or event reminder 10 minutes out. The item's own
-- dates are untouched; a date or completion change later cancels the snooze like any
-- pending reminder (the sync triggers).
CREATE OR REPLACE FUNCTION public.snooze_reminder(p_type TEXT, p_reference_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  snooze_until TIMESTAMPTZ := now() + interval '10 minutes';
  sent_row public.notification_queue;
  event_row public.calendar_events;
  task_content TEXT;
  user_settings JSONB;
  tz TEXT;
  snooze_day DATE;
  reminded_day DATE;
  mins INTEGER;
  hours INTEGER;
BEGIN
  IF p_type NOT IN ('due_date', 'do_date', 'event_reminder') THEN
    RETURN 'not_found';
  END IF;

  SELECT * INTO sent_row
  FROM public.notification_queue
  WHERE user_id = auth.uid()
    AND type = p_type
    AND reference_id = p_reference_id
    AND status = 'sent'
  ORDER BY scheduled_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  SELECT settings, timezone INTO user_settings, tz FROM public.profiles WHERE id = auth.uid();
  IF (user_settings->'notifications'->>(CASE p_type
        WHEN 'due_date' THEN 'due_date_alerts'
        WHEN 'do_date' THEN 'do_date_alerts'
        ELSE 'event_reminders'
      END))::boolean IS FALSE THEN
    RETURN 'dropped';
  END IF;

  IF p_type = 'event_reminder' THEN
    -- An all-day event has begun by its 9:00 reminder, so it lasts to the end of
    -- that local day instead. An unknown timezone leaves no day to compare.
    snooze_day := public.at_timezone_or_null(snooze_until, tz)::date;
    reminded_day := public.at_timezone_or_null(sent_row.scheduled_at, tz)::date;

    SELECT * INTO event_row FROM public.calendar_events e
    WHERE e.id = p_reference_id
      AND e.user_id = auth.uid()
      AND NOT COALESCE(e.is_archived, false)
      AND e.sync_state IS DISTINCT FROM 'pending_delete'
      AND CASE WHEN e.all_day
            THEN COALESCE(snooze_day = reminded_day, false)
            ELSE e.start_time > snooze_until
          END;

    IF NOT FOUND THEN
      RETURN 'dropped';
    END IF;

    -- The sent body's lead time is stale by the time the snooze fires.
    IF NOT event_row.all_day THEN
      mins := ceil(extract(epoch FROM event_row.start_time - snooze_until) / 60);
      hours := round(mins / 60.0);
      sent_row.payload := jsonb_strip_nulls(sent_row.payload || jsonb_build_object(
        'encrypted', public.encrypted_notification_body(
          CASE WHEN mins = 1 THEN '"{}" starts in 1 minute'
               WHEN mins < 60 THEN '"{}" starts in ' || mins || ' minutes'
               WHEN hours = 1 THEN '"{}" starts in 1 hour'
               ELSE '"{}" starts in ' || hours || ' hours'
          END,
          event_row.title)));
    ELSE
      sent_row.payload := jsonb_strip_nulls(sent_row.payload || jsonb_build_object(
        'encrypted', public.encrypted_notification_body(
          CASE WHEN event_row.reminder_minutes >= 1440
            THEN '"{}" is tomorrow' ELSE '"{}" is today' END,
          event_row.title)));
    END IF;
  ELSE
    SELECT t.content INTO task_content FROM public.tasks t
    WHERE t.id = p_reference_id
      AND t.user_id = auth.uid()
      AND NOT t.is_completed;

    IF NOT FOUND THEN
      RETURN 'dropped';
    END IF;

    -- Re-seals strip delivered ciphertext; rebuild from the task.
    sent_row.payload := jsonb_strip_nulls(sent_row.payload || jsonb_build_object(
      'encrypted', public.encrypted_notification_body(
        CASE p_type WHEN 'due_date' THEN 'Your task "{}" is due now.' ELSE 'Scheduled: {}' END,
        task_content)));
  END IF;

  -- A double tap, or a second device, must not queue a second snooze.
  IF EXISTS (
    SELECT 1 FROM public.notification_queue
    WHERE user_id = auth.uid()
      AND type = p_type
      AND reference_id = p_reference_id
      AND status = 'pending'
      AND scheduled_at > now()
  ) THEN
    RETURN 'snoozed';
  END IF;

  INSERT INTO public.notification_queue (user_id, scheduled_at, type, payload, reference_id)
  VALUES (sent_row.user_id, snooze_until, sent_row.type, sent_row.payload, sent_row.reference_id)
  ON CONFLICT DO NOTHING;

  RETURN 'snoozed';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.snooze_reminder(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.snooze_reminder(TEXT, UUID) TO authenticated;

-- Runs as the caller, so row security limits it to their own tasks. A recurring
-- task is refused: its next Occurrence is created client-side, where the
-- content key is available.
CREATE OR REPLACE FUNCTION public.complete_task_from_notification(p_task_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  task_row public.tasks;
BEGIN
  SELECT * INTO task_row FROM public.tasks WHERE id = p_task_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF COALESCE(jsonb_typeof(task_row.recurrence), 'null') <> 'null' THEN
    RETURN 'recurring';
  END IF;
  IF task_row.is_completed THEN
    RETURN 'already_completed';
  END IF;

  UPDATE public.tasks
  SET is_completed = true,
      completed_at = now()
  WHERE id = p_task_id;

  RETURN 'completed';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_task_from_notification(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_task_from_notification(UUID) TO authenticated;

-- ROW LEVEL SECURITY
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own calendar_events" ON public.calendar_events
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own calendar_events" ON public.calendar_events
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own calendar_events" ON public.calendar_events
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own calendar_events" ON public.calendar_events
  FOR DELETE USING (auth.uid() = user_id);

-- =============================================================================
-- 13b. CALENDAR_OAUTH_TOKENS & CALDAV_CREDENTIALS (Server-Only Credential Vaults)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.calendar_oauth_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'outlook')),
  encrypted_refresh_token TEXT NOT NULL,
  token_iv TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,

  CONSTRAINT calendar_oauth_tokens_user_provider_unique UNIQUE (user_id, provider)
);

CREATE TRIGGER calendar_oauth_tokens_updated_at
  BEFORE UPDATE ON public.calendar_oauth_tokens
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.calendar_oauth_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.calendar_oauth_tokens FROM anon, authenticated;
GRANT ALL ON public.calendar_oauth_tokens TO service_role;

CREATE TABLE IF NOT EXISTS public.caldav_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('caldav', 'icloud', 'fastmail', 'nextcloud')),
  canonical_origin TEXT NOT NULL,
  principal_url TEXT,
  calendar_home_url TEXT NOT NULL,
  username_ciphertext TEXT NOT NULL,
  username_iv TEXT NOT NULL,
  password_ciphertext TEXT NOT NULL,
  password_iv TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS caldav_credentials_user_id_idx ON public.caldav_credentials (user_id);

CREATE TRIGGER caldav_credentials_updated_at
  BEFORE UPDATE ON public.caldav_credentials
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.caldav_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.caldav_credentials FROM anon, authenticated;
GRANT ALL ON public.caldav_credentials TO service_role;

-- =============================================================================
-- 14. EXTERNAL_CALENDARS TABLE (Multi-Provider Sync Metadata)
-- =============================================================================
-- Supports: CalDAV (iCloud, Fastmail, Nextcloud), Google Calendar, Microsoft Outlook
-- Per D-48-08: All providers built, but Google/Outlook feature-flagged as Premium

CREATE TABLE IF NOT EXISTS public.external_calendars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  
  -- Provider Info (supports all adapter strategies from RESEARCH.md 3.2)
  provider TEXT NOT NULL CHECK (provider IN ('caldav', 'google', 'outlook', 'icloud', 'fastmail', 'nextcloud')),
  name TEXT NOT NULL,
  color TEXT DEFAULT '#4B6CB7',
  
  -- Connection Details (varies by provider)
  connection_id UUID REFERENCES public.caldav_credentials(id) ON DELETE SET NULL,
  component_type TEXT NOT NULL DEFAULT 'vevent' CHECK (component_type IN ('vevent', 'vtodo')),
  linked_project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  server_url TEXT, -- CalDAV server URL (null for Google/Outlook)
  calendar_url TEXT, -- Discovered calendar collection URL
  principal_url TEXT, -- CalDAV principal (null for Google/Outlook)
  
  -- Auth (encrypted at rest by Supabase)
  username TEXT, -- CalDAV username (null for Google/Outlook which use OAuth)
  -- Note: For CalDAV, passwords stored in Supabase Vault or user-provided on each sync
  -- For Google/Outlook: OAuth tokens managed by Supabase Auth provider tokens
  
  -- OAuth Provider Specifics (for Google/Outlook)
  oauth_provider_token_id TEXT, -- Reference to supabase auth.identities for OAuth refresh
  remote_calendar_id TEXT, -- Google Calendar ID or Outlook folder ID
  
  -- Sync State
  sync_token TEXT, -- CTag for CalDAV, nextSyncToken for Google, deltaLink for MS Graph
  last_sync_at TIMESTAMPTZ,
  sync_status TEXT DEFAULT 'pending' CHECK (sync_status IN ('pending', 'syncing', 'success', 'error')),
  -- Scrubbed plaintext (ADR 0016); see notification_queue.error_message.
  sync_error TEXT,

  -- Settings
  sync_enabled BOOLEAN DEFAULT true,
  sync_direction TEXT DEFAULT 'bidirectional' CHECK (sync_direction IN ('bidirectional', 'pull', 'push')),
  
  -- Feature Gating (per D-48-08)
  is_premium_provider BOOLEAN DEFAULT false, -- true for google/outlook
  
  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- Indexes
CREATE INDEX IF NOT EXISTS external_calendars_user_id_idx ON public.external_calendars (user_id);
-- Low-cardinality provider column is always queried with user_id.
CREATE INDEX IF NOT EXISTS external_calendars_connection_id_idx ON public.external_calendars (connection_id) WHERE connection_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS external_calendars_user_linked_project_key ON public.external_calendars (user_id, linked_project_id) WHERE linked_project_id IS NOT NULL;

-- Updated At Trigger
CREATE TRIGGER external_calendars_updated_at
  BEFORE UPDATE ON public.external_calendars
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- RLS
ALTER TABLE public.external_calendars ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own external_calendars" ON public.external_calendars
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own external_calendars" ON public.external_calendars
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own external_calendars" ON public.external_calendars
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own external_calendars" ON public.external_calendars
  FOR DELETE USING (auth.uid() = user_id);

-- Add foreign key to calendar_events for remote_calendar_id
ALTER TABLE public.calendar_events
  ADD CONSTRAINT calendar_events_remote_calendar_fk
  FOREIGN KEY (remote_calendar_id) REFERENCES public.external_calendars(id) ON DELETE SET NULL;

-- Add foreign key to tasks for remote_calendar_id
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_remote_calendar_fk
  FOREIGN KEY (remote_calendar_id) REFERENCES public.external_calendars(id) ON DELETE SET NULL;

-- =============================================================================
-- 14b. CALDAV_PENDING_DELETES TABLE (Outbound VTODO Delete Tombstones)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.caldav_pending_deletes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  remote_calendar_id UUID NOT NULL REFERENCES public.external_calendars(id) ON DELETE CASCADE,
  remote_id TEXT NOT NULL,
  etag TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS caldav_pending_deletes_user_calendar_idx
  ON public.caldav_pending_deletes (user_id, remote_calendar_id);

ALTER TABLE public.caldav_pending_deletes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own caldav_pending_deletes" ON public.caldav_pending_deletes
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own caldav_pending_deletes" ON public.caldav_pending_deletes
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own caldav_pending_deletes" ON public.caldav_pending_deletes
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own caldav_pending_deletes" ON public.caldav_pending_deletes
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.caldav_pending_deletes TO authenticated;
GRANT ALL ON public.caldav_pending_deletes TO service_role;

-- =============================================================================
-- 15. USER_TIMER_STATE TABLE (Real-Time Focus Sync)
-- =============================================================================
-- One row per user. Upsert pattern (onConflict: user_id).
-- Sync fields: mode, remaining_seconds, is_running, active_task_id, updated_at.
-- No DELETE policy needed -- row persists for the user's lifetime.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.user_timer_state (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'focus' CHECK (mode IN ('focus', 'shortBreak', 'longBreak')),
  remaining_seconds INT NOT NULL DEFAULT 1500,
  is_running BOOLEAN NOT NULL DEFAULT false,
  active_task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  active_habit_id UUID REFERENCES habits(id) ON DELETE SET NULL,
  -- ends_at: server-epoch deadline while running (null when paused/idle).
  -- source_device_id: device that last explicitly wrote the running state
  -- (ownership/echo marker). completed_sessions: synced cycle counter.
  -- settings: per-account focus settings (duration, auto-start, sessions-
  -- before-long-break) so every device agrees on durations and progress.
  ends_at TIMESTAMPTZ,
  source_device_id TEXT,
  completed_sessions INT NOT NULL DEFAULT 0,
  settings JSONB,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT user_timer_state_active_target_check CHECK (
    NOT (active_task_id IS NOT NULL AND active_habit_id IS NOT NULL)
  )
);

-- Unique index for one-row-per-user upsert
CREATE UNIQUE INDEX IF NOT EXISTS user_timer_state_user_id_idx ON public.user_timer_state (user_id);

-- Updated At Trigger
CREATE TRIGGER user_timer_state_updated_at
  BEFORE UPDATE ON public.user_timer_state
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Full row in the WAL so Realtime (filtered on user_id, not the PK) and RLS
-- can evaluate the update for cross-device delivery. See ADR 0002.
ALTER TABLE public.user_timer_state REPLICA IDENTITY FULL;

-- ROW LEVEL SECURITY (enforce user_id = auth.uid())
ALTER TABLE public.user_timer_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own timer state" ON public.user_timer_state
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own timer state" ON public.user_timer_state
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own timer state" ON public.user_timer_state
  FOR UPDATE USING (auth.uid() = user_id);

-- Add to realtime publication (required for postgres_changes events)
ALTER PUBLICATION supabase_realtime ADD TABLE public.user_timer_state;

-- Server clock probe for timer synchronization (ADR 0002)
CREATE OR REPLACE FUNCTION public.server_now_ms()
RETURNS BIGINT
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT;
$$;

GRANT EXECUTE ON FUNCTION public.server_now_ms() TO authenticated;

-- =============================================================================
-- 16. TIMER NOTIFICATION CHAIN TRIGGER (server-derived timer_end scheduling)
-- =============================================================================
-- Notification *scheduling* is server-derived: this trigger projects the
-- chain of upcoming timer_end deadlines directly from user_timer_state's own
-- row, atomically re-projected on every write. Follows the same two-phase
-- (cleanup, then create) structure as handle_task_notification_sync.
-- Completion semantics (which device logs/advances a finished session, the
-- race-free WHERE ends_at = <deadline> claim) are unchanged — see ADR 0002.
-- =============================================================================

-- timer_end has one pending row per deadline; task reminders include
-- reference_id so distinct tasks due at the same instant do not collide.
CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_pending_dedup_idx
  ON public.notification_queue (user_id, type, scheduled_at)
  WHERE status = 'pending' AND type = 'timer_end';

CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_task_pending_dedup_idx
  ON public.notification_queue (user_id, type, scheduled_at, reference_id)
  WHERE status = 'pending' AND type IN ('due_date', 'do_date');

CREATE OR REPLACE FUNCTION handle_timer_notification_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  user_settings JSONB;
  timer_settings JSONB;
  session_threshold INT;
  auto_start_break BOOLEAN;
  auto_start_focus BOOLEAN;
  cur_mode TEXT := NEW.mode;
  cur_ends_at TIMESTAMPTZ := NEW.ends_at;
  cur_completed_sessions INT := NEW.completed_sessions;
  next_mode TEXT;
  next_running BOOLEAN;
  next_completed_sessions INT;
  next_duration_minutes NUMERIC;
  payload_title TEXT;
  payload_body TEXT;
  depth INT := 0;
  MAX_CHAIN_DEPTH CONSTANT INT := 5;
BEGIN
  -- Skip reconcile writes that don't affect the projected notification chain.
  IF TG_OP = 'UPDATE'
    AND NEW.is_running IS NOT DISTINCT FROM OLD.is_running
    AND NEW.ends_at IS NOT DISTINCT FROM OLD.ends_at
    AND NEW.mode IS NOT DISTINCT FROM OLD.mode
    AND NEW.completed_sessions IS NOT DISTINCT FROM OLD.completed_sessions
    AND NEW.active_task_id IS NOT DISTINCT FROM OLD.active_task_id
    AND NEW.settings IS NOT DISTINCT FROM OLD.settings
  THEN
    RETURN NEW;
  END IF;

  -- Only cancel future rows so a completion write doesn't cancel its own due alert (#139).
  UPDATE public.notification_queue
  SET status = 'cancelled'
  WHERE user_id = NEW.user_id
    AND status = 'pending'
    AND type = 'timer_end'
    AND scheduled_at > now();

  -- Phase 2 (create): only project a chain for a running timer with a known
  -- deadline, and only if the user has timer alerts enabled.
  IF NEW.is_running AND NEW.ends_at IS NOT NULL THEN
    SELECT settings INTO user_settings FROM public.profiles WHERE id = NEW.user_id;

    IF (user_settings->'notifications'->>'timer_alerts')::boolean IS NOT FALSE THEN
      timer_settings := NEW.settings;
      session_threshold := COALESCE((timer_settings->>'sessionsBeforeLongBreak')::int, 4);
      auto_start_break := COALESCE((timer_settings->>'autoStartBreak')::boolean, false);
      auto_start_focus := COALESCE((timer_settings->>'autoStartFocus')::boolean, false);

      -- Stop projecting once auto-start ends or MAX_CHAIN_DEPTH is reached.
      WHILE depth < MAX_CHAIN_DEPTH LOOP
        depth := depth + 1;

        payload_title := CASE WHEN cur_mode = 'focus' THEN 'Focus Complete' ELSE 'Break Complete' END;
        payload_body := CASE
          WHEN cur_mode = 'focus' THEN 'Your focus session is complete. Take a break!'
          ELSE 'Your break is over. Time to focus!'
        END;

        -- Keep reference_id NULL so task cleanup cannot cancel a running timer alert.
        INSERT INTO public.notification_queue (user_id, scheduled_at, type, payload, reference_id)
        VALUES (
          NEW.user_id,
          cur_ends_at,
          'timer_end',
          jsonb_build_object(
            'title', payload_title,
            'body', payload_body,
            'data', jsonb_build_object('url', '/focus', 'taskId', NEW.active_task_id)
          ),
          NULL
        );

        IF cur_mode = 'focus' THEN
          next_completed_sessions := cur_completed_sessions + 1;
          next_mode := CASE
            WHEN next_completed_sessions >= session_threshold THEN 'longBreak'
            ELSE 'shortBreak'
          END;
          next_running := auto_start_break;
        ELSE
          next_mode := 'focus';
          next_running := auto_start_focus;
          next_completed_sessions := CASE
            WHEN cur_mode = 'longBreak' THEN 0
            ELSE cur_completed_sessions
          END;
        END IF;

        EXIT WHEN NOT next_running;

        next_duration_minutes := CASE next_mode
          WHEN 'focus' THEN COALESCE((timer_settings->>'focusDuration')::numeric, 25)
          WHEN 'shortBreak' THEN COALESCE((timer_settings->>'shortBreakDuration')::numeric, 5)
          WHEN 'longBreak' THEN COALESCE((timer_settings->>'longBreakDuration')::numeric, 15)
        END;

        cur_ends_at := cur_ends_at + (next_duration_minutes * interval '1 minute');
        cur_mode := next_mode;
        cur_completed_sessions := next_completed_sessions;
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_timer_notification_sync() FROM PUBLIC, anon, authenticated;

-- No DELETE: unlike tasks, a user_timer_state row is never deleted (one row
-- per user for the account's lifetime — see its own table comment).
DROP TRIGGER IF EXISTS sync_timer_notifications ON public.user_timer_state;
CREATE TRIGGER sync_timer_notifications
AFTER INSERT OR UPDATE ON public.user_timer_state
FOR EACH ROW EXECUTE FUNCTION handle_timer_notification_sync();

-- =============================================================================
-- 17. WAITLIST_SIGNUPS TABLE (Founding-Tester Cohort)
-- =============================================================================
-- Moved here from kagelin-web's supabase/waitlist_signups.sql (deleted there
-- as of this change): it lives in this Postgres instance, so it belongs in
-- this migration stream. Written only via kagelin-web's server-side
-- /api/waitlist route (secret key, bypasses RLS) and read/updated by the
-- founding-grant tooling in kagelin-web (see CONTEXT.md "Founding cohort" /
-- "Invited" / "Founding grant").
CREATE TABLE IF NOT EXISTS public.waitlist_signups (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email               TEXT NOT NULL,
  cohort              TEXT NOT NULL DEFAULT 'founding'
                      CHECK (cohort IN ('founding', 'general')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Operator emailed this signup the offer. Confers no entitlement — see
  -- handle_email_confirmed() for the actual grant condition.
  invited_at          TIMESTAMPTZ,
  -- Stamped by handle_email_confirmed() when a founding-cohort signup
  -- confirms their app account email. Provenance only: it does not compute
  -- when the founding discount starts, which is a single operator-declared
  -- event (end of beta), not a per-user duration.
  premium_granted_at  TIMESTAMPTZ
);

-- The /api/waitlist route relies on 23505 (unique_violation) to detect
-- "already signed up".
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_signups_email_key
  ON public.waitlist_signups (email);

-- Deny-by-default: RLS on with no policies, and revoke API-role grants.
ALTER TABLE public.waitlist_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.waitlist_signups FROM anon, authenticated;
GRANT ALL ON public.waitlist_signups TO supabase_auth_admin;

-- =============================================================================
-- 18. TRIGGER: Grant Founding Premium on Email Confirmation
-- =============================================================================
-- Deliberately NOT part of handle_new_user() (AFTER INSERT ON auth.users).
-- This app's magic-link flow is PKCE: signInWithOtp() creates the auth.users
-- row — unconfirmed — before the email is ever proven owned; confirmation
-- happens later, as an UPDATE, when the emailed link is followed
-- (app/auth/callback exchanges the code). Keying the grant off INSERT would
-- let anyone request a magic link for a founding-cohort member's address and
-- stamp their grant without ever proving they own that inbox.
CREATE OR REPLACE FUNCTION handle_email_confirmed()
RETURNS TRIGGER AS $$
BEGIN
  -- Founding grant: membership in the founding cohort earns Premium the
  -- moment the person confirms they own the app account's email —
  -- independent of invite order. Stamp public.profiles first and only mark
  -- waitlist_signups.premium_granted_at once that UPDATE actually found a
  -- row: premium_granted_at is provenance, not just an idempotency flag, so
  -- it must not go non-NULL for a grant that didn't land (e.g. if the
  -- profiles row doesn't exist yet because on_auth_user_created hasn't run —
  -- see the trigger-ordering note below). The WHERE below is still what
  -- prevents re-granting on a second call.
  UPDATE public.profiles
  SET is_premium = true
  WHERE id = NEW.id
    AND EXISTS (
      SELECT 1 FROM public.waitlist_signups
      WHERE email = NEW.email
        AND cohort = 'founding'
        AND premium_granted_at IS NULL
    );

  IF FOUND THEN
    UPDATE public.waitlist_signups
    SET premium_granted_at = now()
    WHERE email = NEW.email
      AND cohort = 'founding'
      AND premium_granted_at IS NULL;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

REVOKE EXECUTE ON FUNCTION handle_email_confirmed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER UPDATE ON auth.users
  FOR EACH ROW
  WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION handle_email_confirmed();

-- The UPDATE trigger above only covers rows confirmed *after* creation. OAuth
-- providers vouch for the email themselves, so Supabase stamps
-- email_confirmed_at at INSERT and that transition never happens — without
-- this second trigger an OAuth signup would silently never be granted. Added
-- ahead of any OAuth provider existing, so the migration isn't revisited.
--
-- Name matters: triggers on the same event fire in alphabetical order, and
-- on_auth_user_created (which inserts the profiles row) must run first or the
-- is_premium UPDATE in handle_email_confirmed() above finds nothing.
--
-- This makes Supabase's "Confirm email" setting load-bearing: turn it off and
-- password signups also arrive confirmed, letting anyone claim a founding
-- member's grant by typing their address. Keep it on.
DROP TRIGGER IF EXISTS on_auth_user_email_confirmed_insert ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed_insert
  AFTER INSERT ON auth.users
  FOR EACH ROW
  WHEN (NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION handle_email_confirmed();

-- The one-time backfill for pre-existing confirmed accounts lives only in
-- the migration (20260811150000_founding_grant_waitlist.sql) — this file is
-- the declarative shape of the DB, not a place for one-shot DML that would
-- otherwise re-run on every rebuild.

-- =============================================================================
-- 19. RPC: has_password()
-- =============================================================================
-- identities has no signal for this: both password sign-up and magic-link/OTP
-- create an `email` identity, so client code can't tell the two apart by
-- checking for one. The password hash lives on auth.users and is never sent
-- to the client, so this reads it server-side and returns only a boolean for
-- the calling user.
CREATE OR REPLACE FUNCTION public.has_password()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT encrypted_password IS NOT NULL AND encrypted_password <> ''
  FROM auth.users
  WHERE id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.has_password() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_password() TO authenticated;

-- =============================================================================
-- 20. TELEMETRY: Events, Daily Aggregates, and Retention Pruning
-- =============================================================================

-- 1. Raw Telemetry Event Buffer (30-day TTL)
CREATE TABLE IF NOT EXISTS public.telemetry_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL,
  event_name TEXT NOT NULL,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index for fast time-window and event aggregations
CREATE INDEX IF NOT EXISTS idx_telemetry_events_created_at
  ON public.telemetry_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_events_name_created
  ON public.telemetry_events (event_name, created_at DESC);

-- Enable RLS: No public read access; insert only via service role (API route)
ALTER TABLE public.telemetry_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telemetry_events FROM anon, authenticated;

-- 2. Permanent Daily Aggregates
CREATE TABLE IF NOT EXISTS public.telemetry_daily_aggregates (
  date DATE PRIMARY KEY,
  active_devices INT NOT NULL DEFAULT 0,
  pwa_devices INT NOT NULL DEFAULT 0,
  browser_devices INT NOT NULL DEFAULT 0,
  pwa_installs INT NOT NULL DEFAULT 0,
  tasks_created INT NOT NULL DEFAULT 0,
  tasks_completed INT NOT NULL DEFAULT 0,
  timer_sessions_completed INT NOT NULL DEFAULT 0,
  timer_sessions_abandoned INT NOT NULL DEFAULT 0,
  focus_minutes_total INT NOT NULL DEFAULT 0,
  habits_logged INT NOT NULL DEFAULT 0,
  signups_completed INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.telemetry_daily_aggregates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telemetry_daily_aggregates FROM anon, authenticated;

-- 3. Automated Retention Cleanup Function (Purges raw events > 30 days)
CREATE OR REPLACE FUNCTION public.prune_stale_telemetry_events()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.telemetry_events
  WHERE created_at < NOW() - INTERVAL '30 days';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prune_stale_telemetry_events() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prune_stale_telemetry_events() FROM anon, authenticated;

-- 4. Nightly Rollup: writes yesterday's raw events into the permanent
-- daily_aggregates row the admin dashboard reads.
CREATE OR REPLACE FUNCTION public.aggregate_daily_telemetry(
  target_date DATE DEFAULT (CURRENT_DATE - INTERVAL '1 day')::DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  day_start TIMESTAMPTZ := (target_date::text || ' 00:00:00+00')::timestamptz;
  day_end TIMESTAMPTZ := day_start + INTERVAL '1 day';
BEGIN
  -- Bounds are explicit UTC timestamptz literals (not a `created_at::date`
  -- cast) so the query can use idx_telemetry_events_created_at as a range
  -- scan and stays correct regardless of the session timezone.
  INSERT INTO public.telemetry_daily_aggregates (
    date, active_devices, pwa_devices, browser_devices, pwa_installs,
    tasks_created, tasks_completed, timer_sessions_completed,
    timer_sessions_abandoned, focus_minutes_total, habits_logged,
    signups_completed, updated_at
  )
  SELECT
    target_date,
    COUNT(DISTINCT device_id),
    COUNT(DISTINCT device_id) FILTER (
      WHERE event_name = 'app_opened' AND properties->>'display_mode' = 'standalone'
    ),
    COUNT(DISTINCT device_id) FILTER (
      WHERE event_name = 'app_opened' AND properties->>'display_mode' = 'browser'
    ),
    COUNT(*) FILTER (WHERE event_name = 'pwa_installed'),
    COUNT(*) FILTER (WHERE event_name = 'task_action' AND properties->>'action' = 'created'),
    COUNT(*) FILTER (WHERE event_name = 'task_action' AND properties->>'action' = 'completed'),
    COUNT(*) FILTER (WHERE event_name = 'focus_session' AND properties->>'status' = 'completed'),
    COUNT(*) FILTER (WHERE event_name = 'focus_session' AND properties->>'status' = 'abandoned'),
    COALESCE(
      SUM((properties->>'duration_minutes')::numeric) FILTER (
        WHERE event_name = 'focus_session' AND properties->>'status' = 'completed'
      ),
      0
    )::int,
    COUNT(*) FILTER (WHERE event_name = 'habit_logged'),
    COUNT(*) FILTER (WHERE event_name = 'signup_completed'),
    now()
  FROM public.telemetry_events
  WHERE created_at >= day_start AND created_at < day_end
  ON CONFLICT (date) DO UPDATE SET
    active_devices = EXCLUDED.active_devices,
    pwa_devices = EXCLUDED.pwa_devices,
    browser_devices = EXCLUDED.browser_devices,
    pwa_installs = EXCLUDED.pwa_installs,
    tasks_created = EXCLUDED.tasks_created,
    tasks_completed = EXCLUDED.tasks_completed,
    timer_sessions_completed = EXCLUDED.timer_sessions_completed,
    timer_sessions_abandoned = EXCLUDED.timer_sessions_abandoned,
    focus_minutes_total = EXCLUDED.focus_minutes_total,
    habits_logged = EXCLUDED.habits_logged,
    signups_completed = EXCLUDED.signups_completed,
    updated_at = EXCLUDED.updated_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.aggregate_daily_telemetry(DATE) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.aggregate_daily_telemetry(DATE) FROM anon, authenticated;

-- Unschedule first so a re-run of this file doesn't error on a duplicate jobname.
SELECT cron.unschedule(jobname)
FROM cron.job
WHERE jobname IN ('telemetry-daily-rollup', 'telemetry-prune-stale-events');

-- 00:05 UTC: roll up yesterday's raw events into the permanent daily row.
SELECT cron.schedule(
  'telemetry-daily-rollup',
  '5 0 * * *',
  $$SELECT public.aggregate_daily_telemetry()$$
);

-- 00:15 UTC: prune raw events past the 30-day TTL, after the rollup has read them.
SELECT cron.schedule(
  'telemetry-prune-stale-events',
  '15 0 * * *',
  $$SELECT public.prune_stale_telemetry_events()$$
);

-- pg_cron logs every job run to cron.job_run_details and never prunes it
-- itself (see pg_cron's own docs) — schedule a daily cleanup so it doesn't
-- grow unbounded alongside the telemetry retention jobs above.
SELECT cron.unschedule(jobname)
FROM cron.job
WHERE jobname = 'cron-prune-job-run-details';

SELECT cron.schedule(
  'cron-prune-job-run-details',
  '30 0 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'$$
);

-- Prune terminal notifications to prevent indefinite payload retention (ADR 0016).
CREATE OR REPLACE FUNCTION public.prune_terminal_notification_queue()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.notification_queue
  WHERE status IN ('sent', 'failed', 'cancelled')
    AND scheduled_at < now() - interval '7 days';
$$;

REVOKE EXECUTE ON FUNCTION public.prune_terminal_notification_queue() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prune_terminal_notification_queue() FROM anon, authenticated;

SELECT cron.unschedule(jobname)
FROM cron.job
WHERE jobname = 'notification-queue-prune-terminal';

SELECT cron.schedule(
  'notification-queue-prune-terminal',
  '45 0 * * *',
  $$SELECT public.prune_terminal_notification_queue()$$
);

-- =============================================================================
-- 21. ENCRYPTION_KEYS TABLE (Content Encryption Master Key)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.encryption_keys (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  passphrase_salt TEXT NOT NULL,
  passphrase_kdf_params JSONB NOT NULL,
  wrapped_key_passphrase TEXT NOT NULL,
  recovery_salt TEXT NOT NULL,
  recovery_kdf_params JSONB NOT NULL,
  wrapped_key_recovery TEXT NOT NULL,
  migrated_at TIMESTAMPTZ,
  sealed_v2_at TIMESTAMPTZ,
  -- Advances on every rotation; retired_keys maps a retired key id to that key wrapped
  -- under the current content key, and is emptied when the Re-seal completes.
  current_key_id INTEGER NOT NULL DEFAULT 1,
  retired_keys JSONB NOT NULL DEFAULT '{}',
  passphrase_reset_required BOOLEAN NOT NULL DEFAULT false,
  -- SHA-256 proof required to rotate the content key.
  rotation_verifier TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.encryption_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own encryption_keys" ON public.encryption_keys
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own encryption_keys" ON public.encryption_keys
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own encryption_keys" ON public.encryption_keys
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TRIGGER encryption_keys_updated_at
  BEFORE UPDATE ON public.encryption_keys
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- The owner's UPDATE policy covers every column, so a session without the content key could
-- overwrite the wrappers, roll the key chain back or move a marker. Only the definer RPCs,
-- which demand proof of the key, change the row. A session may still backfill a missing
-- verifier, and flag a passphrase reset so the recovery-code unlock itself never needs the proof.
CREATE OR REPLACE FUNCTION public.guard_encryption_key_markers()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND (
       (to_jsonb(NEW) - 'rotation_verifier' - 'passphrase_reset_required' - 'updated_at')
         IS DISTINCT FROM (to_jsonb(OLD) - 'rotation_verifier' - 'passphrase_reset_required' - 'updated_at')
    OR (OLD.rotation_verifier IS NOT NULL AND NEW.rotation_verifier IS DISTINCT FROM OLD.rotation_verifier)
    OR (OLD.passphrase_reset_required AND NOT NEW.passphrase_reset_required)
  ) THEN
    RAISE EXCEPTION 'Only a device holding the content key can change the key row'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER encryption_keys_guard_markers
  BEFORE UPDATE ON public.encryption_keys
  FOR EACH ROW EXECUTE FUNCTION public.guard_encryption_key_markers();

-- =============================================================================
-- 22. SERVER-SIDE PLAINTEXT BACKSTOP (post-migration)
-- =============================================================================
-- Rejects plaintext writes once encryption backfill completes (migrated_at set)
-- to prevent stale clients from silently storing unencrypted content, and `-v1`
-- writes once the Re-seal completes (sealed_v2_at set).

CREATE OR REPLACE FUNCTION public.reject_unmigrated_plaintext()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  is_migrated BOOLEAN;
  is_sealed_v2 BOOLEAN;
  current_key TEXT;
  col TEXT;
  val TEXT;
BEGIN
  SELECT migrated_at IS NOT NULL, sealed_v2_at IS NOT NULL, current_key_id::text
  INTO is_migrated, is_sealed_v2, current_key
  FROM public.encryption_keys
  WHERE user_id = NEW.user_id;

  IF NOT COALESCE(is_migrated, FALSE) THEN
    RETURN NEW;
  END IF;

  FOREACH col IN ARRAY TG_ARGV LOOP
    val := (to_jsonb(NEW) -> col) #>> '{}';
    IF val IS NOT NULL AND val !~ '^xchacha20poly1305-v[12]:' THEN
      RAISE EXCEPTION 'Column %.% must be encrypted once a user has completed content-key setup', TG_TABLE_NAME, col
        USING ERRCODE = 'check_violation';
    END IF;
    -- An untouched legacy value must not block edits to the row's other columns.
    IF COALESCE(is_sealed_v2, FALSE)
       AND val ~ '^xchacha20poly1305-v1:'
       AND NOT (TG_OP = 'UPDATE' AND val IS NOT DISTINCT FROM (to_jsonb(OLD) -> col) #>> '{}') THEN
      RAISE EXCEPTION 'Column %.% must be sealed with the current scheme', TG_TABLE_NAME, col
        USING ERRCODE = 'check_violation', HINT = 'sealing_scheme_outdated';
    END IF;
    -- Same for a value still under a retired key while the Re-seal runs.
    IF val IS NOT NULL
       AND split_part(val, ':', 2) <> current_key
       AND NOT (TG_OP = 'UPDATE' AND val IS NOT DISTINCT FROM (to_jsonb(OLD) -> col) #>> '{}') THEN
      RAISE EXCEPTION 'Column %.% must be sealed with the current content key', TG_TABLE_NAME, col
        USING ERRCODE = 'check_violation', HINT = 'content_key_retired';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER tasks_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('content', 'description');

CREATE TRIGGER habits_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.habits
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('name', 'description', 'question');

CREATE TRIGGER projects_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('name');

CREATE TRIGGER labels_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.labels
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('name');

CREATE TRIGGER calendar_events_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('title', 'description', 'location', 'category', 'metadata');

CREATE TRIGGER external_calendars_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.external_calendars
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('name', 'username');

CREATE TRIGGER habit_imports_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.habit_imports
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext('raw', 'file_name');

-- habit_entries has no user_id column, so ownership resolves through the parent habit.
CREATE OR REPLACE FUNCTION public.reject_unmigrated_plaintext_habit_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  is_migrated BOOLEAN;
  is_sealed_v2 BOOLEAN;
  current_key TEXT;
BEGIN
  IF NEW.notes IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT k.migrated_at IS NOT NULL, k.sealed_v2_at IS NOT NULL, k.current_key_id::text
  INTO is_migrated, is_sealed_v2, current_key
  FROM public.habits h
  JOIN public.encryption_keys k ON k.user_id = h.user_id
  WHERE h.id = NEW.habit_id;

  IF NEW.notes !~ '^xchacha20poly1305-v[12]:' THEN
    IF COALESCE(is_migrated, FALSE) THEN
      RAISE EXCEPTION 'Column habit_entries.notes must be encrypted once a user has completed content-key setup'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF COALESCE(is_sealed_v2, FALSE)
        AND NEW.notes ~ '^xchacha20poly1305-v1:'
        AND NOT (TG_OP = 'UPDATE' AND NEW.notes IS NOT DISTINCT FROM OLD.notes) THEN
    RAISE EXCEPTION 'Column habit_entries.notes must be sealed with the current scheme'
      USING ERRCODE = 'check_violation', HINT = 'sealing_scheme_outdated';
  ELSIF split_part(NEW.notes, ':', 2) <> current_key
        AND NOT (TG_OP = 'UPDATE' AND NEW.notes IS NOT DISTINCT FROM OLD.notes) THEN
    RAISE EXCEPTION 'Column habit_entries.notes must be sealed with the current content key'
      USING ERRCODE = 'check_violation', HINT = 'content_key_retired';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER habit_entries_reject_unmigrated_plaintext
  BEFORE INSERT OR UPDATE ON public.habit_entries
  FOR EACH ROW EXECUTE FUNCTION public.reject_unmigrated_plaintext_habit_entry();

-- Commits every new wrapper, the retired-key chain and the key id advance in one statement, or
-- none of them. It leaves sealed_v2_at alone: the retired keys alone mark the Re-seal as due,
-- so the -v1 rejection stays on through a rotation.
CREATE OR REPLACE FUNCTION public.rotate_content_key(
  p_expected_key_id INTEGER,
  p_passphrase_salt TEXT,
  p_passphrase_kdf_params JSONB,
  p_wrapped_key_passphrase TEXT,
  p_recovery_salt TEXT,
  p_recovery_kdf_params JSONB,
  p_wrapped_key_recovery TEXT,
  p_retired_keys JSONB,
  p_rotation_token TEXT,
  p_rotation_verifier TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  stored_verifier TEXT;
  new_key_id INTEGER;
BEGIN
  SELECT rotation_verifier INTO stored_verifier
  FROM public.encryption_keys
  WHERE user_id = auth.uid();

  IF stored_verifier IS NULL
     OR stored_verifier IS DISTINCT FROM encode(sha256(decode(p_rotation_token, 'base64')), 'base64') THEN
    RAISE EXCEPTION 'Only a device holding the current content key can rotate it.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE public.encryption_keys
  SET passphrase_salt = p_passphrase_salt,
      passphrase_kdf_params = p_passphrase_kdf_params,
      wrapped_key_passphrase = p_wrapped_key_passphrase,
      recovery_salt = p_recovery_salt,
      recovery_kdf_params = p_recovery_kdf_params,
      wrapped_key_recovery = p_wrapped_key_recovery,
      retired_keys = p_retired_keys,
      rotation_verifier = p_rotation_verifier,
      current_key_id = current_key_id + 1,
      passphrase_reset_required = false
  WHERE user_id = auth.uid()
    AND current_key_id = p_expected_key_id
    AND rotation_verifier = stored_verifier
  RETURNING current_key_id INTO new_key_id;

  IF new_key_id IS NULL THEN
    RAISE EXCEPTION 'The content key changed on another device. Unlock again and retry.'
      USING ERRCODE = 'check_violation', HINT = 'content_key_retired';
  END IF;

  RETURN new_key_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rotate_content_key(INTEGER, TEXT, JSONB, TEXT, TEXT, JSONB, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rotate_content_key(INTEGER, TEXT, JSONB, TEXT, TEXT, JSONB, TEXT, JSONB, TEXT, TEXT) TO authenticated;

-- Returns no row when the key id moved on, so a stale device learns it must unlock again.
-- Retired keys can only be cleared here; only a rotation adds them.
CREATE OR REPLACE FUNCTION public.update_encryption_key_row(
  p_expected_key_id INTEGER,
  p_rotation_token TEXT,
  p_patch JSONB
)
RETURNS SETOF public.encryption_keys
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  stored_key_id INTEGER;
  stored_verifier TEXT;
  proof TEXT := encode(sha256(decode(p_rotation_token, 'base64')), 'base64');
BEGIN
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_patch) AS k
    WHERE k NOT IN (
      'passphrase_salt', 'passphrase_kdf_params', 'wrapped_key_passphrase',
      'recovery_salt', 'recovery_kdf_params', 'wrapped_key_recovery',
      'passphrase_reset_required', 'migrated_at', 'sealed_v2_at', 'retired_keys'
    )
  ) OR (p_patch ? 'retired_keys' AND p_patch -> 'retired_keys' <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'Only a rotation changes the content key chain'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT current_key_id, rotation_verifier INTO stored_key_id, stored_verifier
  FROM public.encryption_keys
  WHERE user_id = auth.uid()
  FOR UPDATE;

  IF stored_key_id IS DISTINCT FROM p_expected_key_id THEN
    RETURN;
  END IF;

  -- A missing verifier is backfilled by a direct UPDATE first, so trust on first use has one path.
  IF stored_verifier IS NULL OR stored_verifier IS DISTINCT FROM proof THEN
    RAISE EXCEPTION 'This device could not prove it holds your content key. Contact support.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- COALESCE keeps a marker that is absent or null in the patch, so neither can be cleared.
  RETURN QUERY
  UPDATE public.encryption_keys
  SET passphrase_salt = COALESCE(p_patch ->> 'passphrase_salt', passphrase_salt),
      passphrase_kdf_params = COALESCE(NULLIF(p_patch -> 'passphrase_kdf_params', 'null'::jsonb), passphrase_kdf_params),
      wrapped_key_passphrase = COALESCE(p_patch ->> 'wrapped_key_passphrase', wrapped_key_passphrase),
      recovery_salt = COALESCE(p_patch ->> 'recovery_salt', recovery_salt),
      recovery_kdf_params = COALESCE(NULLIF(p_patch -> 'recovery_kdf_params', 'null'::jsonb), recovery_kdf_params),
      wrapped_key_recovery = COALESCE(p_patch ->> 'wrapped_key_recovery', wrapped_key_recovery),
      passphrase_reset_required = COALESCE((p_patch ->> 'passphrase_reset_required')::BOOLEAN, passphrase_reset_required),
      migrated_at = COALESCE((p_patch ->> 'migrated_at')::TIMESTAMPTZ, migrated_at),
      sealed_v2_at = COALESCE((p_patch ->> 'sealed_v2_at')::TIMESTAMPTZ, sealed_v2_at),
      retired_keys = CASE WHEN p_patch ? 'retired_keys' THEN '{}'::jsonb ELSE retired_keys END
  WHERE user_id = auth.uid()
  RETURNING *;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_encryption_key_row(INTEGER, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_encryption_key_row(INTEGER, TEXT, JSONB) TO authenticated;
