-- Close focus_logs habit_id ownership gap, revoke direct notification_queue INSERT,
-- cap push_subscriptions per user, and add dedup constraints for briefings/habit reminders.

DROP POLICY IF EXISTS "Users can view own focus_logs" ON public.focus_logs;
CREATE POLICY "Users can view own focus_logs" ON public.focus_logs
  FOR SELECT USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert own focus_logs" ON public.focus_logs;
CREATE POLICY "Users can insert own focus_logs" ON public.focus_logs
  FOR INSERT WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      task_id IS NULL
      OR EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_id AND tasks.user_id = (select auth.uid()))
    )
    AND (
      habit_id IS NULL
      OR EXISTS (SELECT 1 FROM public.habits WHERE habits.id = habit_id AND habits.user_id = (select auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Users can update own focus_logs" ON public.focus_logs;
CREATE POLICY "Users can update own focus_logs" ON public.focus_logs
  FOR UPDATE USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      task_id IS NULL
      OR EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_id AND tasks.user_id = (select auth.uid()))
    )
    AND (
      habit_id IS NULL
      OR EXISTS (SELECT 1 FROM public.habits WHERE habits.id = habit_id AND habits.user_id = (select auth.uid()))
    )
  );

-- Authenticated clients never insert directly into notification_queue; limit UPDATE to reseal/cancel columns.
DROP POLICY IF EXISTS "Users can insert own notification_queue" ON public.notification_queue;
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

-- Cap push_subscriptions per user while allowing ON CONFLICT upsert refreshes of existing endpoints.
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

-- Prevent duplicate daily briefings and habit reminders on overlapping cron runs.
CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_briefing_daily_dedup_idx
  ON public.notification_queue (user_id, type, ((scheduled_at AT TIME ZONE 'UTC')::date))
  WHERE type IN ('briefing', 'evening') AND status IN ('pending', 'processing', 'sent');

CREATE UNIQUE INDEX IF NOT EXISTS notification_queue_habit_reminder_daily_dedup_idx
  ON public.notification_queue (user_id, reference_id, ((scheduled_at AT TIME ZONE 'UTC')::date))
  WHERE type = 'habit_reminder' AND reference_id IS NOT NULL AND status IN ('pending', 'processing', 'sent');

-- Batch-insert briefings with ON CONFLICT DO NOTHING so one duplicate cannot abort the whole cohort.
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

-- Update enqueue_due_habit_reminders so overlapping cron runs ignore dedup conflicts instead of rolling back the batch.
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
      CASE WHEN s.remind_at > s.local_now::time
        THEN s.local_now::date - 1
        ELSE s.local_now::date
      END + s.remind_at AS remind_ts
    FROM (
      SELECT
        public.at_timezone_or_null(now(), p.timezone) AS local_now,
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
