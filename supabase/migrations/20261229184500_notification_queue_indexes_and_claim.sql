-- Add targeted notification_queue partial indexes, fix claim ordering, and drop redundant indexes.
CREATE INDEX IF NOT EXISTS notification_queue_ref_type_created_idx
  ON public.notification_queue (reference_id, type, created_at DESC)
  WHERE reference_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notification_queue_processing_claimed_idx
  ON public.notification_queue (claimed_at)
  WHERE status = 'processing';

CREATE OR REPLACE FUNCTION public.claim_due_notifications(p_limit INT DEFAULT 50)
RETURNS SETOF public.notification_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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

-- Uses both partial indexes so idle process-queue runs exit without ignoring stale processing rows or retry backoff.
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

DROP INDEX IF EXISTS public.habits_user_id_idx;
DROP INDEX IF EXISTS public.push_subscriptions_user_id_idx;
DROP INDEX IF EXISTS public.habit_entries_habit_id_idx;
DROP INDEX IF EXISTS public.external_calendars_provider_idx;
