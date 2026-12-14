-- CalDAV two-way sync foundation: encrypted credential vault, bound projects,
-- task sync columns, and outbound VTODO delete tombstones.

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

CREATE INDEX IF NOT EXISTS caldav_credentials_user_id_idx
  ON public.caldav_credentials (user_id);

CREATE TRIGGER caldav_credentials_updated_at
  BEFORE UPDATE ON public.caldav_credentials
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.caldav_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.caldav_credentials FROM anon, authenticated;
GRANT ALL ON public.caldav_credentials TO service_role;

ALTER TABLE public.external_calendars
  ADD COLUMN IF NOT EXISTS connection_id UUID REFERENCES public.caldav_credentials(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS component_type TEXT NOT NULL DEFAULT 'vevent'
    CHECK (component_type IN ('vevent', 'vtodo')),
  ADD COLUMN IF NOT EXISTS linked_project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS external_calendars_connection_id_idx
  ON public.external_calendars (connection_id)
  WHERE connection_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS external_calendars_user_linked_project_key
  ON public.external_calendars (user_id, linked_project_id)
  WHERE linked_project_id IS NOT NULL;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS remote_calendar_id UUID REFERENCES public.external_calendars(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS remote_id TEXT,
  ADD COLUMN IF NOT EXISTS etag TEXT,
  ADD COLUMN IF NOT EXISTS ics_uid TEXT,
  ADD COLUMN IF NOT EXISTS sync_state TEXT
    CHECK (sync_state IN ('pending_create', 'pending_update', 'readonly_recurring'));

CREATE INDEX IF NOT EXISTS tasks_remote_calendar_id_idx
  ON public.tasks (remote_calendar_id)
  WHERE remote_calendar_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tasks_remote_id_idx
  ON public.tasks (remote_id)
  WHERE remote_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tasks_user_ics_uid_key
  ON public.tasks (user_id, ics_uid)
  WHERE ics_uid IS NOT NULL;

CREATE INDEX IF NOT EXISTS tasks_sync_state_idx
  ON public.tasks (sync_state)
  WHERE sync_state IS NOT NULL;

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
