# Virtual Habit calendar blocks and Focus Habit binding

Habits can appear on `/calendar` as **Habit Blocks** and can be bound to the
Focus timer without spawning Calendar Events, Tasks, or hybrid rows.

We make three coupled choices to preserve the strict Task vs. Habit
orthogonality defined in `CONTEXT.md`:

1. **Virtual calendar projection from `habits` metadata.**
   `habits` gains two optional plaintext scheduling fields:
   `show_on_calendar BOOLEAN NOT NULL DEFAULT false` and
   `default_duration_minutes INTEGER` (nullable; defaults to `30` when
   projected). `useCalendarEvents` projects matching non-archived Habits
   client-side onto the calendar grid whenever `show_on_calendar = true` and
   `reminder_time` is set, on the Habit's `reminder_days` weekdays. No rows are
   written to `calendar_events`, and external calendar sync never touches Habit
   Blocks.
2. **Read-only grid placement for Habit Blocks.**
   Because a Habit carries a single `reminder_time` rather than per-date
   calendar overrides, Habit Blocks cannot be dragged to a different hour for a
   single day. Selecting a Habit Block opens the Habit in the Dual-Sheet
   Inspector (or mobile sheet) for inspection, quick Entry logging, or editing
   its recurring `reminder_time` and duration.
3. **Mutually exclusive `habit_id` on `focus_logs`, `user_timer_state`, and
   `timerStore` with explicit Entry confirmation.**
   `focus_logs` adds a nullable `habit_id UUID REFERENCES habits(id) ON DELETE
SET NULL` alongside `task_id`, `user_timer_state` adds a matching nullable
   `active_habit_id` alongside `active_task_id` so **Timer handoff** preserves
   Habit bindings across devices, and both tables enforce mutual exclusivity via
   database `CHECK` constraints. `timerStore` mirrors this with `activeHabitId`
   mutually exclusive with `activeTaskId`. Completing a Habit focus session
   writes a `focus_logs` row (crediting `/stats` focus time) and offers a 1-tap
   confirmation in `SessionClosureCard` to log today's `habit_entries` row
   (done for Boolean Habits, or `+{minutes}` / quick quantity for Measurable
   Habits) rather than mutating `habit_entries` silently.

## Considered options

- **Materialize Habit occurrences as recurring `calendar_events` rows.**
  Rejected: duplicates source-of-truth state across tables, risks leaking
  Habits into external Google/Microsoft/CalDAV calendar sync, and requires
  cleanup when a Habit is archived or its reminder changes.
- **Allow dragging a Habit Block to reschedule one day's occurrence.**
  Rejected: requires a new per-date override table for Habits, blurring them
  into recurring Tasks (`Series`) and complicating E2EE/Backup schemas.
- **Silently write `habit_entries` whenever a Habit focus timer finishes.**
  Rejected: if the user walked away mid-session or ran a partial block, silent
  logging corrupts Streak and Score; 1-tap confirmation matches `"Mark task
done"` in `SessionClosureCard`.

## Consequences

- **Zero hybrid rows and zero external calendar leakage.** Tasks, Habits, and
  Calendar Events remain cleanly separated across Postgres, SQLite, Guest
  storage, and Backups.
- **Offline and E2EE parity by default.** Virtual projection runs purely from
  already-cached `habits` and `habit_entries` queries with zero extra network
  round-trips or crypto changes.
- **Per-day Habit time overrides are intentionally unsupported.** Users who
  need one-off movable time slots for a specific day create a Calendar Event or
  Timeblock a Task instead.
