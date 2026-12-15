# Features

Full feature reference for [Kagelin](../README.md). For offline queue guarantees, E2EE conflict behavior, and known limits, see [Sync & Offline: Limits and Known Gaps](sync-and-offline.md).

## Tasks & Organization

- **Command menu & global search** (`Ctrl/Cmd+K`): Instant local search across tasks, habits, and events, plus verb-first quick capture (plain text creates a task; `>` for quick capture including multi-line paste; `h:` / `e:` filters; direct task actions).
- **Views & layout:** Board and List views with 2D keyboard navigation, desktop Split View (master-detail panel synced to `j`/`k` selection), and a docked Day Context Rail showing today's counts, schedule, and focus summary.
- **Vim & keyboard controls:** `gg`/`G` navigation, `yy` yank, `p` paste, and `u` undo. See [Shortcuts](shortcuts.md).
- **Batch triage:** Multi-select via `Ctrl/Cmd+Click`, `Shift+Click`, or mobile long-press to move tasks to Today, Tomorrow, Inbox, or a project, mark complete, or delete in one pass.
- **Day Cut:** Rollover dialog for lingering overdue tasks (Today, Tomorrow, or Someday), accessible from the command menu and daily brief.
- **OS Share Target & Markdown export:** PWA share target pre-fills tasks from shared OS links/text; **Copy as Markdown** exports today's focus, overdue, and completed tasks as a checklist.
- **Touch gestures:** Mobile swipeable task cards (complete, focus, reschedule, customizable left-swipe action) and `@dnd-kit` drag-and-drop reordering.
- **Priorities, dates & recurrence:** P1–P4 priorities, separate `do_date` and `due_date`, mobile thumb-zone temporal chips, per-task reminders, and **Strict** (due-date anchored) or **Flexible** (completion-anchored) recurrence.
- **Notes & steps (subtasks):** Markdown toolbar with live preview, multi-line checklist paste, drag-to-reorder steps, inline step progress badges, and per-recurring-task completion logs and focus time.
- **Projects, grouping & Logbook:** Multi-level projects with archiving, grouping/sorting by project, priority, or due date (with cross-group drag-and-drop), paginated completion Logbook, and optimistic UI updates with automatic rollback on in-session errors.

## Focus & Habits

- **Server-anchored Focus Timer:** Picture-in-Picture (PiP) Pomodoro engine synchronized across devices via `user_timer_state` (pausing on one device pauses all of them), with a persistent floating countdown, task step checklist, Pomodoro (25m) / Deep Work (50m) presets, configurable durations, auto-start options, and optional Wake Lock.
- **Push notifications & briefings:** Server-derived Web Push notifications for timer completions, task/event/habit reminders, and morning/evening briefings (desktop, Android, and iOS standalone PWA). Notification action buttons (**Done**, **Snooze**, **Skip**) appear where supported by the OS.
- **Self-hosted external push targets:** Dispatch notifications to `ntfy` topics or generic JSON webhooks over LAN/WAN with SSRF protections (no Home Screen PWA install required). See [Self-Hosting Guide](self-hosting/README.md).
- **Habit tracking & flexible frequencies:** Yes/No and Measurable habits (at-least / at-most targets with units), frequency-aware streaks (daily, N×/week, N×/month, every N days, or N times in D days), **Rest Seasons** (pause one or all habits up to 90 days without breaking cadence), skip/edit history, and an adaptive 7/14/21-day rolling ledger.
- **uhabits portability:** Client-side Loop Habit Tracker `.db` (SQLite via `sql.js` WASM) import and export with provenance-preserving round-trips, plus CSV and ZIP export.
- **Activity heatmap:** Visualize focus minutes and habit completions over time.

## Calendar

- **Multi-scale views:** Year, Month, Week, desktop 4-Day, mobile 3-Day, Day, and Schedule (next 30 days) with edge-gated paging, current-time indicator, and overflow popovers.
- **Event creation & timeblocking:** Natural-language time parsing, collapsible calendar task rail with 15-minute-snapped drag-to-timeblock (with undo), `do_date` 30-minute timeblocks, and a desktop dual-sheet inspector.
- **Multi-provider sync:**
  - **Google Calendar & Microsoft Outlook:** Per-calendar selection, primary write target, read-only secondary calendars, and independent per-provider reconnect/disconnect.
  - **CalDAV (`VEVENT` & `VTODO`):** Two-way sync via an authenticated, SSRF-guarded BFF proxy (`/api/caldav/*`) with 5 provider presets, 1-to-1 bound projects for `VTODO`, ETag (`If-Match`) conflict detection, and read-only quarantine for remote recurring `VTODO`s (`RRULE`). See [ADR 0028](adr/0028-caldav-bff-proxy-and-vtodo-sync.md).
- **ICS portability & reminders:** RFC 5545 `.ics` import/export with large-file confirmation and re-import deduplication, plus per-event reminder lead times.

## Data Ownership, Encryption & Offline

- **Offline-first PWA:** Installable Serwist service worker with stale-while-revalidate asset caching, IndexedDB query/mutation persistence, and scoped sequential replay on reconnect. See [Sync & Offline: Limits and Known Gaps](sync-and-offline.md).
- **Guest Mode:** Full-featured local-only mode in `localStorage` (`?start=guest`) with an offline queue counter, a guided "Meet Kagelin" tutorial project, and a resettable "Start Here" card.
- **Self-Hosting:** Single-container Docker image (`linux/amd64`, `linux/arm64`) backed by SQLite in `/data`, with Web Push, `ntfy`/Webhook targets, WebDAV backup, headless password recovery, and zero unsolicited outbound requests. See [Self-Hosting Guide](self-hosting/README.md).
- **Zero-knowledge content encryption:** For cloud accounts, task, habit, project, label, and calendar content is encrypted on-device with `libsodium` (row-bound ciphertext envelopes) under a passphrase Kagelin never sees, while structural metadata (dates, priorities, completion state) stays readable for sorting and server-scheduled reminders. Includes recovery codes, inactivity/manual lock, and full key rotation with remote device sign-out. Unreadable values render in place as `"Can't be read"` without breaking the list.
- **Accounts & Auth:** Google, GitHub, or GitLab OAuth, breach-checked email/password, magic-link email, multi-provider identity linking, and single-device or all-device sign-out.
- **WebDAV backup:** Snapshot backups to any WebDAV server (Nextcloud, Synology, etc.) at every tier—backup only, where each upload replaces the last ([ADR 0015](adr/0015-webdav-is-backup-not-sync.md)).
- **Migration & Portability:** Import from Todoist (CSV/ZIP with priority, step, section, and recurrence mapping), TickTick (CSV), Google Tasks, [Microsoft To Do](https://kagelin.app/switch/microsoft-to-do), Loop Habit Tracker (`.db`), and `.ics`; export to encrypted `.zip`, local JSON backup, Todoist, Loop `.db`, and `.ics`.
- **Ownership Inspector & Diagnostics:** View storage footprint, last backup, encryption status, and item counts; export a content-free diagnostic bundle for bug reports.
- **Privacy-first telemetry:** Off by default everywhere (including Guest Mode). Opt-in telemetry collects anonymous usage counts tied to a random device ID—never task titles, habit names, or account identity.

## Stats & Insights

- **Stats dashboard:** Period selector with metric cards (focus time, sessions, tasks, streak, completion rate, habits), period-over-period trend charts, project/priority breakdowns, and a 24-hour activity heatmap.
- **Projections & Goal tracking:** Month-to-date pace projections for tasks and focus, streaks at risk, habit card progress rings, and configurable daily/weekly focus-hour and task-completion targets.
- **Item insights & export:** Per-habit and per-recurring-task stats (score history, streaks, frequency, on-time rate, completion logs, focus time) plus CSV and JSON analytics export.

## Preferences

- **Appearance & layout:** Light, dark, or system theme; comfortable or compact density; quiet-chrome mode; and system-wide 12h/24h time format toggle.
- **Notifications:** Granular toggles for Web Push, morning/evening briefings, due-date, timer, habit, and event alerts, default event lead time, and test notifications.
- **Accessibility & polish:** `Esc` modal dismissal, focus-trap and `aria-modal` compliance, contextual shortcut tips toggle, standardized mobile haptics, and optional keep-screen-awake during focus sessions.
