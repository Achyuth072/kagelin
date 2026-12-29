-- Close focus_logs habit_id ownership gap, revoke direct notification_queue INSERT,
-- cap push_subscriptions per user, and add dedup constraints for briefings/habit reminders.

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

-- Authenticated clients never insert directly into notification_queue (triggers and service_role do).
DROP POLICY IF EXISTS "Users can insert own notification_queue" ON public.notification_queue;
REVOKE INSERT ON public.notification_queue FROM authenticated;

-- Cap push_subscriptions per user to prevent outbound push relay abuse.
CREATE OR REPLACE FUNCTION public.enforce_push_subscription_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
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
