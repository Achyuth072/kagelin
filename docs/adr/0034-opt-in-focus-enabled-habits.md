# Opt-in Focus-enabled Habits and unit-aware session closure

A **Habit** stays strictly either a **Boolean Habit** or a **Measurable Habit**
(preserving Loop Habit Tracker round-trip parity and existing scoring math in
`CONTEXT.md`), while Focus timer suitability is modeled as an explicit,
plaintext opt-in capability (`allow_focus_timer BOOLEAN NOT NULL DEFAULT false`)
rather than inferred from `unit` or exposed uniformly on every Habit.

We pair this with three coupled rules building on [ADR 0032](0032-virtual-habit-calendar-blocks-and-focus-binding.md):

1. **Explicit opt-in capability decoupled from Calendar visibility.**
   `habits` adds `allow_focus_timer BOOLEAN NOT NULL DEFAULT false` alongside the
   existing nullable `default_duration_minutes`. `default_duration_minutes` is
   elevated out of reminder-only UI so any **Focus-enabled Habit** can set a
   session length without needing a `reminder_time` or `show_on_calendar` (and
   shares that single duration field with **Habit Blocks** when calendar
   visibility is enabled). Leaving `default_duration_minutes = null` means "use
   the global Focus timer default" (`settings.focusDuration`).
2. **Filtered Focus picker with an explicit escape hatch.**
   `FocusTaskPicker` shows only Habits with `allow_focus_timer = true` by
   default—keeping discrete/tally Habits like _"Drink Water"_ (`8 glasses`) or
   _"Sleep by 23:00"_ out of the primary Focus list—while offering a secondary
   _"Show all habits"_ toggle for ad-hoc exceptions. Selecting a Focus-enabled
   Habit pre-fills `timerStore` with `default_duration_minutes` (or
   `settings.focusDuration`) when idle or resetting on switch, and restores
   `settings.focusDuration` when switching back to a Task.
3. **Unit-aware `SessionClosureCard` logging.**
   Completing a Habit-bound Focus session always writes `focus_logs` (crediting
   `/stats` and per-habit Focus time in `HabitInsightsPanel`), while `habit_entries`
   confirmation adapts to the Habit's semantics: Boolean Habits offer
   `"Log habit done"`; `at_least` Measurable Habits with recognized time units
   (`min`/`hr` variants) offer elapsed-time increment; non-time `at_least`
   Measurable Habits (e.g., _"Read 20 pages"_) promote the Habit's own unit
   quantity input without adding minutes onto `pages`/`glasses`; and `at_most`
   Habits (e.g., _"≤ 1 coffee/day"_) suppress Entry auto-logging.

## Considered options

- **Add a third `habit_type = "timed"` alongside `"boolean"` and `"measurable"`.**
  Rejected: breaks `uhabits` `.db` import/export schema parity and forces
  rewriting Score, Streak, Heatmap, and Postgres `record_habit_entry` RPC logic
  for a distinction that is orthogonal to Entry evaluation.
- **Gate Focus timer strictly by time units (`minutes` / `hours` only).**
  Rejected: locks out Boolean session Habits (_"Exercise"_, _"Stretch"_,
  _"Meditate"_) and non-time session Habits (_"Read 20 pages"_).
- **Derive Focus eligibility from `default_duration_minutes IS NOT NULL`.**
  Rejected: prevents enabling a Habit for Focus using the user's global timer
  length (`null` duration) and couples Focus eligibility to Calendar Habit Block
  durations.

## Consequences

- **Symmetric plaintext backfill and creation defaults.** Existing Habits and
  `uhabits` imports set `allow_focus_timer = true` only when `show_on_calendar`
  is `true` or when `habit_type = 'measurable'`, `target_type != 'at_most'`, and
  `unit` is a recognized time unit; newly created Habits default to `false` and
  auto-toggle `true` when the user sets a time unit or `show_on_calendar`.
- **Zero E2EE churn.** `allow_focus_timer` is structural metadata outside
  `FIELD_MAP`, matching `show_on_calendar` and `default_duration_minutes`.
