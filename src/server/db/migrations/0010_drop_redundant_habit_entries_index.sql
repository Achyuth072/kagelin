-- Covered by UNIQUE(habit_id, date) constraint index on habit_entries.
DROP INDEX IF EXISTS habit_entries_habit_id_date_idx;
