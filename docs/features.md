# Features

Full feature list for [Kagelin](../README.md).

## Tasks & Organization

- **Search** (`Ctrl/Cmd+K`): instant search across tasks, habits, and events, plus navigation and actions.
- **Command menu & quick capture**: a verb-first menu — type plain text to create a task, use `>` for quick capture (including multi-line paste), filter with `h:` or `e:`, and act on the selected task (open, start focus, delete).
- **Batch triage**: `Ctrl/Cmd+Click` or `Shift+Click` (long-press on mobile) selects multiple tasks; move them to Today, Tomorrow, a project, or Inbox, mark them done, or delete them in one pass.
- **Day Cut**: a rollover dialog for lingering overdue tasks with today, tomorrow, or someday decisions, reachable from the command menu and the daily brief.
- **Share to task**: the PWA share target turns a link or text shared from your OS into a prefilled task.
- **Copy as Markdown**: copy today's focus, overdue, and completed tasks as a checklist from the command menu or Ownership Inspector.
- **Task views**: Board and List view with 2D keyboard navigation, plus a docked Day Context Rail on desktop showing today's counts, schedule, and focus summary.
- **Touch gestures**: swipeable task cards on mobile to complete, focus, or reschedule (with customizable left-swipe action), plus long-press drag-and-drop reordering.
- **Logbook**: completed tasks grouped and paginated by completion date.
- **Vim navigation & task controls**: `gg`/`G` navigation, `yy` yank, `p` paste, and `u` undo.
- **Split View**: Desktop List opens a master-detail panel automatically, staying in sync as you navigate with `j`/`k`.
- **Projects**: multi-level project structure with archiving and mobile drawers.
- **Group, filter & sort**: group by project, priority, or due date with drag-and-drop across groups, and sort by date or priority.
- **Priorities & dates**: P1–P4 priorities, separate do and due dates, mobile thumb-zone temporal preset chips, and per-task reminders.
- **Recurring tasks**: per-task Strict (anchors to due date) or Flexible (anchors to completion) recurrence.
- **Notes editor**: markdown formatting toolbar with live preview for task notes.
- **Steps (subtasks)**: add, edit, paste multi-line checklists, and drag-to-reorder steps in the edit sheet, with inline steps and progress badges on task cards.
- **Task insights**: per-recurring-task completion logs and focus time.
- **Todoist migration**: single-project CSV and multi-project ZIP backup import and export with 1:1 priority mapping, step attachment, section mapping, recurrence rules, and deduplication.
- **Instant updates**: tasks, events, and habits update on screen immediately and roll back if saving fails.
- **Calm empty states**: "All clear today" and "All clear for now" when nothing needs attention.

## Focus & Habits

- **Focus Timer**: PiP-enabled Pomodoro engine that hands off between your devices, so pausing on one pauses on all of them. Shows a step checklist for the task you're focusing on and a persistent floating countdown across other views.
- **Configurable timer**: focus, short break, and long break durations; sessions until a long break; auto-start breaks or focus; keep, pause, or reset behavior when switching tasks; and optional keep-screen-awake.
- **Session presets**: start a Pomodoro (25m) or Deep Work (50m) session from the command menu.
- **Focus task picking**: choose a task for the session, with tasks due today surfaced first, and check off its steps without leaving the timer.
- **Session closure**: a calm "session complete" card to mark the focused task done or start a short break.
- **Push notifications**: server-derived Web Push notifications for timer completions and task, event, and habit reminders (supporting desktop, Android, and iOS standalone PWA). Done, Snooze, and Skip buttons appear where the platform supports notification actions; iOS ignores them, so tapping the notification opens the app instead.
- **Daily briefings**: a morning brief (today's tasks, overdue items, events, pending habits) and an evening plan (what you finished, what's planned for tomorrow).
- **Habit tracking**: Yes/No and Measurable habits with frequency-aware streaks, targets, entry notes, and archive/restore.
- **Habit setup**: color, icon, description, question prompt, start date, and Boolean or Measurable type.
- **Measurable targets**: at-least or at-most targets with units and quick quantity logging.
- **Flexible frequencies**: every day, N times a week or month, every N days, or N times every D days, with last-done and next-due display.
- **Habit reminders**: follow your frequency window, with done and skip actions.
- **Rest seasons**: pause one or all habits for up to 90 days with Recovery, Travel, Exam week, or Family presets plus a note; rest days don't break cadence and can be cleared.
- **Skip and edit history**: mark a day as skipped from any habit screen, and open and edit any past day from habit insights.
- **Habit insights**: overview cards, score history, best streaks, frequency and month grids, a heatmap, and past-day editing.
- **Compact habit view**: adaptive 7/14/21-day rolling ledger with pending filter, mobile summary strip, drag-and-drop reordering, per-day logging, and a docked desktop context rail + dual-sheet habit inspector.
- **uhabits portability**: full-fidelity Loop Habit Tracker `.db` import and export, plus CSV and zip export, with provenance-preserving round-trips.
- **Activity heatmap**: visualize focus minutes and habit completions over time.

## Calendar

- **Flexible views**: Year, Month, Week, desktop 4-Day, mobile 3-Day, Day, and Schedule (the next 30 days), with edge-gated paging, a current-time indicator, and overflow popovers for busy days.
- **Event creation**: quick event creation with natural-language time parsing.
- **Timeblocking**: collapsible calendar task rail with drag-to-timeblock (15-minute snapping and undo), `do_date` 30-minute timeblock display, and a desktop dual-sheet inspector for events and tasks.
- **Multi-provider sync**: Google Calendar and Microsoft Outlook, with per-calendar selection, a primary write target, read-only secondary calendars, and independent reconnect or disconnect per provider.
- **Event reminders**: set per event, with a default lead time and controls in the event form and notification settings.
- **ICS portability**: universal `.ics` (RFC 5545) import and export, with a confirmation step for large files and no duplicates on re-import.

## Data Ownership

- **Guest Mode**: full-featured, zero-footprint experience in `localStorage` with offline-first mutations and a sidebar queue counter — no account needed (`?start=guest`). Includes a guided "Meet Kagelin" tutorial project and a dismissible "Start Here" card on Home (resettable at any time from Settings).
- **Self-Hosting**: single-container Docker image (`linux/amd64` and `linux/arm64`) backed by SQLite in `/data`, with Web Push notifications, WebDAV backup, headless password recovery, and zero unsolicited outbound requests. See the [Self-Hosting Guide](self-hosting/README.md).
- **Accounts & Auth**: Google, GitHub, or GitLab sign-in, breach-checked email/password (with confirmation resend cooldown), or magic-link email, with multi-provider identity linking, password reset and change, and sign out of just this device or all devices.
- **Zero-knowledge encryption**: tasks, habits, projects, labels, and calendar content are encrypted on your device under a passphrase Kagelin never sees. We can't read what you wrote — only that an item exists and when it's due. A recovery code is your backup, and you can lock your content manually or automatically after a configurable period of inactivity without signing out. If you think your key leaked, rotate it: everything is re-encrypted under a new key, other devices are signed out, and only a device that holds the current key can change your passphrase, reissue your recovery code, or rotate the key. Anything that can't be decrypted shows as "Can't be read" in place, instead of breaking the whole list.
- **Diagnostic export**: a content-free bundle you can review and attach to bug reports.
- **WebDAV backup**: keep a copy of everything on a server you own (Nextcloud, Synology). Available at every tier, account or not. It is a backup, not a sync: each upload replaces the last.
- **Backups & Portability**: encrypted `.zip` export/import, local backup export/import, guest backup reminders (skipped on the first visit), and instant cloud data wipe.
- **Migration (beta)**: bring data in from Todoist (CSV/ZIP), TickTick (CSV), Google Tasks, [Microsoft To Do](https://kagelin.app/switch/microsoft-to-do), Loop Habit Tracker (`.db`), and iCalendar via **Settings → Import & Export**; export back to Todoist, Loop, and `.ics`.
- **Ownership Inspector**: see storage footprint, last backup, encryption status, and item counts, then copy today as Markdown or export a calendar.
- **Offline-first PWA**: installable with in-app install hints, and full offline support via service worker with stale-while-revalidate caching.
- **Telemetry**: off by default for everyone, Guest Mode included. If you opt in, we collect anonymous product-usage counts (no task titles, habit names, or other content) tied to a random device ID, never your account. The prompt is deferred until after your first real action.

## Stats & Insights

- **Stats page**: period selector with metric cards for focus time, sessions, tasks, streak, completion rate, and habits, plus trend charts compared with the previous period, breakdowns by project and priority, and a 24-hour time-of-day heatmap.
- **Projections**: month-to-date pace projections for tasks and focus, plus streaks at risk.
- **Item insights**: per-habit and per-recurring-task stats — score history, streaks, frequency, on-time rate, completion logs, and focus time.
- **Goal tracking**: progress rings on habit cards, and configurable daily or weekly focus-hour and task-completion targets.
- **Export**: analytics CSV and JSON from stats and insights panels.

## Preferences

- **Appearance**: light, dark, or system theme; comfortable or compact interface density; and a quiet-chrome mode that hides peripheral UI.
- **Time format**: system-wide 12h/24h toggle across all time displays.
- **Notifications**: control push notifications, morning briefing and evening plan times, due-date, timer-completion, habit, and event alerts, a default event lead time, and test notifications.
- **Shortcut tips**: contextual keyboard shortcut suggestions when actions are triggered with the mouse, with an on/off toggle in Preferences.
- **Keyboard accessible**: Esc closes all modals, full focus-trap and `aria-modal` compliance.
- **Haptic feedback**: standardized haptic palette for precise mobile feedback.
- **Keep screen awake**: optionally keep the display awake during focus sessions, off by default.
