-- Notification sync triggers insert into public.notification_queue, which revoked INSERT
-- from authenticated in 20261229184800_rls_and_queue_abuse_hardening.sql. Run them as
-- SECURITY DEFINER with an empty search_path so authenticated timer/task/event writes
-- succeed while direct client INSERT into notification_queue remains blocked.

DROP POLICY IF EXISTS "Users can insert own notifications" ON public.notification_queue;
DROP POLICY IF EXISTS "Users can insert own notification_queue" ON public.notification_queue;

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
