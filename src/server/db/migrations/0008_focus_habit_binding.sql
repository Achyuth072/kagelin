-- Focus timer Habit binding on focus_logs and user_timer_state (ADR 0032)
ALTER TABLE focus_logs ADD COLUMN habit_id TEXT REFERENCES habits(id) ON DELETE SET NULL CHECK (NOT (task_id IS NOT NULL AND habit_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS focus_logs_habit_id_idx ON focus_logs(habit_id) WHERE habit_id IS NOT NULL;

ALTER TABLE user_timer_state ADD COLUMN active_habit_id TEXT REFERENCES habits(id) ON DELETE SET NULL CHECK (NOT (active_task_id IS NOT NULL AND active_habit_id IS NOT NULL));
