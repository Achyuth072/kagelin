-- Plaintext monotonic record version for optimistic concurrency (ADR 0029).
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.habits
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.calendar_events
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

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

DROP TRIGGER IF EXISTS projects_increment_version ON public.projects;
CREATE TRIGGER projects_increment_version
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

DROP TRIGGER IF EXISTS tasks_increment_version ON public.tasks;
CREATE TRIGGER tasks_increment_version
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

DROP TRIGGER IF EXISTS habits_increment_version ON public.habits;
CREATE TRIGGER habits_increment_version
  BEFORE UPDATE ON public.habits
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();

DROP TRIGGER IF EXISTS calendar_events_increment_version ON public.calendar_events;
CREATE TRIGGER calendar_events_increment_version
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.increment_record_version();
