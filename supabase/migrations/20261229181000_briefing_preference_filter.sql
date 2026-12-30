-- Filter notification preferences in SQL to avoid per-user profile N+1 queries in daily-briefing.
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
    (public.at_timezone_or_null(now(), p.timezone))::time >= '08:00:00'
    AND (public.at_timezone_or_null(now(), p.timezone))::time < '09:00:00'
    AND COALESCE((p.settings->'notifications'->>'morning_briefing')::boolean, true)
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_queue n
      WHERE n.user_id = p.id
      AND n.type = 'briefing'
      AND n.created_at > now() - interval '20 hours'
    );
END;
$$;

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
    (public.at_timezone_or_null(now(), p.timezone))::time >= '18:00:00'
    AND (public.at_timezone_or_null(now(), p.timezone))::time < '19:00:00'
    AND COALESCE((p.settings->'notifications'->>'evening_plan')::boolean, true)
    AND NOT EXISTS (
      SELECT 1 FROM public.notification_queue n
      WHERE n.user_id = p.id
      AND n.type = 'evening'
      AND n.created_at > now() - interval '20 hours'
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION get_users_for_morning_briefing() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_users_for_evening_plan() FROM PUBLIC, anon, authenticated;
