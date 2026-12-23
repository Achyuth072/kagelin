-- Plaintext Day Part scheduling metadata on tasks (ADR 0033).
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS day_part TEXT CHECK (day_part IN ('morning', 'afternoon', 'evening'));

UPDATE public.tasks
  SET day_part = 'evening'
  WHERE is_evening = true AND day_part IS NULL;
