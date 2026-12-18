-- Plaintext opt-in Focus-enabled Habit capability (ADR 0034)
ALTER TABLE habits ADD COLUMN allow_focus_timer INTEGER NOT NULL DEFAULT 0;

UPDATE habits
SET allow_focus_timer = 1
WHERE show_on_calendar = 1
   OR (
     habit_type = 'measurable'
     AND COALESCE(target_type, 'at_least') <> 'at_most'
     AND lower(trim(COALESCE(unit, ''))) IN (
       'min', 'mins', 'minute', 'minutes',
       'hr', 'hrs', 'hour', 'hours'
     )
   );
