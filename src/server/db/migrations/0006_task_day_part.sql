-- Plaintext Day Part scheduling metadata on tasks (ADR 0033)
ALTER TABLE tasks ADD COLUMN day_part TEXT CHECK (day_part IN ('morning', 'afternoon', 'evening'));
UPDATE tasks SET day_part = 'evening' WHERE is_evening = 1 AND day_part IS NULL;
