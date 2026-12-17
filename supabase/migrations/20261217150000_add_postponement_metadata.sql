-- Plaintext postponement metadata on tasks (ADR 0033).
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS postpone_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS original_do_date DATE;
