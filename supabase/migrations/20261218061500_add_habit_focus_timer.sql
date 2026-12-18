-- Plaintext opt-in Focus-enabled Habit capability (ADR 0034).
ALTER TABLE public.habits
  ADD COLUMN IF NOT EXISTS allow_focus_timer BOOLEAN NOT NULL DEFAULT false;

UPDATE public.habits
SET allow_focus_timer = true
WHERE show_on_calendar = true
   OR (
     habit_type = 'measurable'
     AND COALESCE(target_type, 'at_least') <> 'at_most'
     AND lower(trim(COALESCE(unit, ''))) IN (
       'min', 'mins', 'minute', 'minutes',
       'hr', 'hrs', 'hour', 'hours'
     )
   );
