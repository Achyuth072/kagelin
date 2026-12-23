-- Plaintext virtual calendar block scheduling metadata on habits (ADR 0032)
ALTER TABLE habits ADD COLUMN show_on_calendar INTEGER NOT NULL DEFAULT 0;
ALTER TABLE habits ADD COLUMN default_duration_minutes INTEGER CHECK (default_duration_minutes IS NULL OR default_duration_minutes > 0);
