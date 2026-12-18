-- Focus timer Habit binding on focus_logs and user_timer_state (ADR 0032)
ALTER TABLE public.focus_logs
  ADD COLUMN IF NOT EXISTS habit_id UUID REFERENCES public.habits(id) ON DELETE SET NULL;

ALTER TABLE public.focus_logs
  DROP CONSTRAINT IF EXISTS focus_logs_task_or_habit_check;

ALTER TABLE public.focus_logs
  ADD CONSTRAINT focus_logs_task_or_habit_check CHECK (
    NOT (task_id IS NOT NULL AND habit_id IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS focus_logs_habit_id_idx
  ON public.focus_logs (habit_id)
  WHERE habit_id IS NOT NULL;

ALTER TABLE public.user_timer_state
  ADD COLUMN IF NOT EXISTS active_habit_id UUID REFERENCES public.habits(id) ON DELETE SET NULL;

ALTER TABLE public.user_timer_state
  DROP CONSTRAINT IF EXISTS user_timer_state_active_target_check;

ALTER TABLE public.user_timer_state
  ADD CONSTRAINT user_timer_state_active_target_check CHECK (
    NOT (active_task_id IS NOT NULL AND active_habit_id IS NOT NULL)
  );
