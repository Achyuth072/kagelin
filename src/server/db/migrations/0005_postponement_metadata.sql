-- Plaintext postponement metadata on tasks (ADR 0033)
ALTER TABLE tasks ADD COLUMN postpone_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN original_do_date TEXT;
