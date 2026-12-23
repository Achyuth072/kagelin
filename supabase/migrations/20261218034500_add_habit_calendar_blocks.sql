-- Plaintext virtual calendar block scheduling metadata on habits (ADR 0032).
ALTER TABLE public.habits
  ADD COLUMN IF NOT EXISTS show_on_calendar BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_duration_minutes INT CHECK (default_duration_minutes IS NULL OR default_duration_minutes > 0);
