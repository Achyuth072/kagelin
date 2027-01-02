# Features

Full feature reference for [Kagelin](../README.md). For offline queue guarantees, E2EE conflict behavior, and known limits, see [Sync & Offline: Limits and Known Gaps](sync-and-offline.md). For how local-first Markdown Notes are stored across tiers, see [Notes & Local-First Vault](notes-and-vault.md).

## Tasks & Organization

- **Command menu & global search** (`Ctrl/Cmd+K`): Instant local search across tasks, habits, and events, plus verb-first quick capture (plain text creates a task; `>` for multi-line quick capture; `>e` and `>h` for event and habit NLP capture; `h:` / `e:` filters; direct task actions).
- **Natural-language quick-add & link chips:** Shared multi-token NLP parsing for tasks, events (duration and recurrence), and habits with 2-row inline preview chips, `Backspace` chip dismissal, automatic URL link chips, and one-click links on task rows.
- **Views & layout:** Board and List views with 2D keyboard navigation, desktop Split View (master-detail panel synced to `j`/`k` selection), and a docked Day Context Rail showing today's counts, schedule, and focus summary.
- **Vim & keyboard controls:** `gg`/`G` navigation, `yy` yank, `p` paste, and `u` undo. See [Shortcuts](shortcuts.md).
- **Batch triage:** Multi-select via `Ctrl/Cmd+Click`, `Shift+Click`, or mobile long-press to move tasks to Today, Tomorrow, Inbox, or a project, mark complete, or delete in one pass.
- **Calm daily workbench & Close the Day:** Optional **Day Parts** (`Morning` / `Afternoon` / `Evening`) with date-only **Defer to Evening**, a soft **Today Limit**, **Log a Win** quick capture, a deterministic Today Bar habits pill, quiet postponement tally with a gentle 3-strike prompt, and a 3-step keyboard **Close the Day** ritual that finishes on a calm full-canvas resting screen, settles the Today Bar into `Day closed` (or `Day closed · N new` if unfinished tasks appear afterward), and reopens to a compact closing receipt with deliberate re-entry (`Triage N new`, `Edit tomorrow's anchors`, `Re-run ritual`).
- **OS Share Target & Markdown export:** PWA share target pre-fills tasks from shared OS links/text; **Copy as Markdown** exports today's focus, overdue, and completed tasks as a checklist.
- **Touch gestures:** Mobile swipeable task cards (complete, focus, reschedule, customizable left-swipe action) and `@dnd-kit` drag-and-drop reordering.
- **Priorities, dates & recurrence:** P1–P4 priorities, separate `do_date` and `due_date`, mobile thumb-zone temporal chips, per-task reminders, and **Strict** (due-date anchored) or **Flexible** (completion-anchored) recurrence.
- **Notes & steps (subtasks):** Markdown toolbar with live preview, multi-line checklist paste, drag-to-reorder steps, inline step progress badges, and per-recurring-task completion logs and focus time.
- **Projects, grouping & Logbook:** Multi-level projects with archiving, grouping/sorting by project, priority, or due date (with cross-group drag-and-drop), paginated completion Logbook, and optimistic UI updates with automatic rollback on in-session errors.

## Focus & Habits

- **Server-anchored Focus Timer:** Picture-in-Picture (PiP) Pomodoro engine synchronized across devices via `user_timer_state` (pausing on one device pauses all of them), with a persistent floating countdown, task step checklist, habit binding with one-tap session closure, Pomodoro (25m) / Deep Work (50m) presets, configurable durations, auto-start options, and optional Wake Lock.
- **Push notifications & briefings:** Server-derived Web Push notifications for timer completions, task/event/habit reminders, and morning/evening briefings (desktop, Android, and iOS standalone PWA). Notification action buttons (**Done**, **Snooze**, **Skip**) appear where supported by the OS.
- **Self-hosted external push targets:** Dispatch notifications to `ntfy` topics or generic JSON webhooks over LAN/WAN with SSRF protections (no Home Screen PWA install required). See [Self-Hosting Guide](self-hosting/README.md).
- **Habit tracking & flexible frequencies:** Yes/No and Measurable habits (at-least / at-most targets with units), frequency-aware streaks (daily, N×/week, N×/month, every N days, or N times in D days), **Rest Seasons** (pause one or all habits up to 90 days without breaking cadence), virtual habit calendar blocks, opt-in focus-enabled habits (with duration controls, insights summary, and unit-aware closure), skip/edit history, and an adaptive 7/14/21-day rolling ledger.
- **uhabits portability:** Client-side Loop Habit Tracker `.db` (SQLite via `sql.js` WASM) import and export with provenance-preserving round-trips, plus CSV and ZIP export.
- **Activity heatmap:** Visualize focus minutes and habit completions over time.

## Calendar

- **Multi-scale views:** Year, Month, Week, desktop 4-Day, mobile 3-Day, Day, and Schedule (including ongoing and multi-day events for the next 30 days) with a proportional timeline, overlap columns (`+N` popovers for narrow overlapping events), pinned mobile all-day strip, edge-gated paging, and current-time indicator.
- **Event creation, timeblocking & capacity:** Natural-language duration and recurrence parsing (`>e`), collapsible calendar task rail with 15-minute-snapped drag-to-timeblock (with undo), `do_date` 30-minute timeblocks, virtual habit calendar blocks, a meeting-aware daily capacity readout, and a desktop dual-sheet inspector.
- **Multi-provider sync:**
  - **Google Calendar & Microsoft Outlook:** Per-calendar selection, primary write target, read-only secondary calendars, and independent per-provider reconnect/disconnect.
  - **CalDAV (`VEVENT` & `VTODO`):** Two-way sync via an authenticated, SSRF-guarded BFF proxy (`/api/caldav/*`) with 5 provider presets, 1-to-1 bound projects for `VTODO`, ETag (`If-Match`) conflict detection, and read-only quarantine for remote recurring `VTODO`s (`RRULE`). See [ADR 0028](adr/0028-caldav-bff-proxy-and-vtodo-sync.md).
- **ICS portability & reminders:** RFC 5545 `.ics` import/export with large-file confirmation and re-import deduplication, plus per-event reminder lead times.

## Notes & Journal (`/notes`)

- **Local-first Markdown Vault:** Daily Notes (`DAY-YYYY-MM-DD`), Weekly/Monthly Periodic Notes, and standalone Notes stored as standard `.md` files in browser OPFS (Guest & Registered Free) or directly on disk under `<KAGELIN_DATA_DIR>/vault/` (Self-Hosted). Standalone notes are only created on disk once you start typing. See [Notes & Local-First Vault](notes-and-vault.md).
- **Markdown editor & toolbar:** Mobile-compatible formatting toolbar (heading cycling, bold, italic, strikethrough, inline code, links, bullet lists, checklists, blockquotes, and indent/outdent), keyboard shortcuts (`Ctrl/Cmd+B`/`I`/`K`, `Tab`/`Shift+Tab`, automatic list continuation), desktop editor auto-focus with a pane close button, and toggleable safe Markdown preview.
- **Deterministic Day Ledger:** Every Daily and Periodic Note renders a read-only summary of completed and postponed tasks, logged wins, habit entries, timed calendar events, and focus minutes, with zero duplicated rows and zero AI.
- **Triad entry points & Vault ZIP portability:** Open today's Daily Note in one tap from the Today Bar, Close the Day Step 1, or `/calendar` date headers, or tap the mobile bottom nav `+` button on `/notes` to start a new note. Unsynced browser vaults show a dismissible local-storage notice and periodic backup reminder directly in `/notes`, and you can export or import your entire Vault as a streaming `.zip` of `.md` files.

## Data Ownership, Encryption & Offline

- **Offline-first PWA:** Installable Serwist service worker with stale-while-revalidate asset caching, IndexedDB query/mutation persistence, and scoped sequential replay on reconnect. See [Sync & Offline: Limits and Known Gaps](sync-and-offline.md).
- **Guest Mode:** Full-featured local-only mode in `localStorage` (`?start=guest`) with an offline queue counter, a guided "Meet Kagelin" tutorial project, and a resettable "Start Here" card.
- **Self-Hosting:** Single-container Docker image (`linux/amd64`, `linux/arm64`) backed by SQLite in `/data`, with Web Push, `ntfy`/Webhook targets, WebDAV backup, headless password recovery, and zero unsolicited outbound requests. See [Self-Hosting Guide](self-hosting/README.md).
- **Zero-knowledge content encryption:** For cloud accounts, task, habit, project, label, and calendar content is encrypted on-device with `libsodium` (row-bound ciphertext envelopes) under a breach-checked passphrase Kagelin never sees, while structural metadata (dates, priorities, completion state) stays readable for sorting and server-scheduled reminders. Includes stepped unlock progress, recovery codes, inactivity/manual lock, and full key rotation with remote device sign-out. Unreadable values render in place as `"Can't be read"` without breaking the list.
- **Accounts & Auth:** Google, GitHub, or GitLab OAuth, breach-checked email/password, magic-link email, multi-provider identity linking, and single-device or all-device sign-out.
- **WebDAV backup:** Snapshot backups with stepped progress to any WebDAV server (Nextcloud, Synology, etc.) at every tier—backup only, where each upload replaces the last ([ADR 0015](adr/0015-webdav-is-backup-not-sync.md)).
- **Migration & Portability:** Import with itemized progress indicators from Todoist (CSV/ZIP with priority, step, section, and recurrence mapping), TickTick (CSV), Google Tasks, [Microsoft To Do](https://kagelin.app/switch/microsoft-to-do), Loop Habit Tracker (`.db`), and `.ics`; export to encrypted `.zip`, local JSON backup, Todoist, Loop `.db`, and `.ics`.
- **Ownership Inspector & Diagnostics:** View storage footprint, last backup, encryption status, and item counts; export a content-free diagnostic bundle for bug reports.
- **Privacy-first telemetry:** Off by default everywhere (including Guest Mode). Opt-in telemetry collects anonymous usage counts tied to a random device ID—never task titles, habit names, or account identity.

## Stats & Insights

- **Stats dashboard:** Period selector with click-through metric cards and bar-list drill-down (focus time, sessions, tasks, streak, completion rate, habits), period-over-period trend charts, project/priority breakdowns, quick-add action, and a 24-hour activity heatmap.
- **Projections & Goal tracking:** Month-to-date pace projections for tasks and focus, streaks at risk, habit card progress rings, and configurable daily/weekly focus-hour and task-completion targets.
- **Item insights & export:** Per-habit and per-recurring-task stats (score history, streaks, frequency, on-time rate, completion logs, focus time) plus CSV and JSON analytics export.

## Preferences

- **Appearance & layout:** Light, dark, or system theme; comfortable or compact density; quiet-chrome mode; Settings `Advanced` tiering with quick-search deep-link highlights; and system-wide 12h/24h time format toggle.
- **Notifications:** Granular toggles for Web Push, morning/evening briefings, due-date, timer, habit, and event alerts, default event lead time, and test notifications.
- **Accessibility & polish:** `Esc` modal dismissal, focus-trap and `aria-modal` compliance, contextual shortcut tips toggle, standardized mobile haptics, and optional keep-screen-awake during focus sessions.
