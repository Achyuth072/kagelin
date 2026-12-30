<p align="center">
  <a href="https://kagelin.app">
    <img src="public/kagelin-icon.png" width="80" alt="Kagelin" />
  </a>
</p>

<div align="center">

# Kagelin

<p>Pronounced <strong>kah-geh-lin</strong>: <em>kage</em> (Japanese for &ldquo;shadow&rdquo;) + <em>lin</em> to soften it.</p>

### One quiet, offline-first workspace for tasks, habits, calendar, focus, and notes.

Open-source (AGPL-3.0) alternative to **Todoist**, **TickTick**, and **Microsoft To Do**. Works offline in your browser with no account, backs up to your own WebDAV server, or syncs with zero-knowledge encryption.

<p>
  <a href="https://app.kagelin.app/?start=guest"><strong>Try it now (no account)</strong></a> ·
  <a href="https://kagelin.app"><strong>Website</strong></a> ·
  <a href="docs/features.md"><strong>Features</strong></a> ·
  <a href="docs/sync-and-offline.md"><strong>Sync & Limits</strong></a> ·
  <a href="docs/notes-and-vault.md"><strong>Notes & Vault</strong></a> ·
  <a href="docs/shortcuts.md"><strong>Shortcuts</strong></a> ·
  <a href="https://www.reddit.com/r/Kagelin/"><strong>r/Kagelin</strong></a>
</p>

[![License: AGPL-3.0](https://img.shields.io/github/license/Achyuth072/kagelin?style=flat&labelColor=24292e)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/Achyuth072/kagelin/ci.yml?branch=main&style=flat&label=CI&logo=github&logoColor=white&labelColor=24292e)](../../actions/workflows/ci.yml)
[![Stable](https://img.shields.io/github/v/release/Achyuth072/kagelin?style=flat&label=Release&labelColor=06599d&color=043b69)](../../releases)
[![Sponsor](https://img.shields.io/github/sponsors/Achyuth072?style=flat&logo=githubsponsors&labelColor=24292e)](https://github.com/sponsors/Achyuth072)

</div>

## Get Started

- **Kagelin Cloud (Free & Premium):** **[app.kagelin.app](https://app.kagelin.app/?start=guest)**. Installable as a PWA, works fully offline in Guest Mode with no account required, or sign in for zero-knowledge encrypted cloud storage.
- **Self-Host (Single Container, 256 MB RAM):** Run Kagelin on your own server or NAS with zero required environment variables:

  ```bash
  docker run -d --name kagelin --restart unless-stopped \
    -p 3000:3000 -v kagelin-data:/data \
    ghcr.io/achyuth072/kagelin:stable
  ```

  See the [Self-Hosting Guide](docs/self-hosting/README.md) or [Docker Compose](docker-compose.yml).

## Screenshots

<p align="center">
  <img src="public/screenshots/tasks-side-by-side.webp" alt="Tasks on desktop and mobile" width="80%" />
</p>
<p align="center">
  <img src="public/screenshots/habits-side-by-side.webp" alt="Habits on desktop and mobile" width="80%" />
</p>

See [all screenshots](docs/screenshots.md) (Kanban Board, Calendar, Focus Timer, Stats & Insights, Command Palette, and Settings).

## Why Kagelin

Most productivity apps want your email before you've written a single task, and keep your data on their servers either way. Kagelin doesn't.

- **Nothing to sign up for.** Tasks, habits, focus, calendar, and notes all work offline in guest mode. Account only if you want cloud sync.
- **Free forever core (AGPL-3.0).** Offline mode, zero-knowledge encryption (`libsodium`), local-first Markdown notes, WebDAV backup, all importers/exporters, and self-hosting stay free and open source.
- **Your data, your server.** Back up to Nextcloud, Synology, or any WebDAV server, or leave anytime with encrypted ZIPs, Markdown Vault ZIPs, Todoist backups, Loop `.db` files, and standard `.ics` calendars.

## Features

- **Tasks & projects:** Folio list and Kanban board views, multi-token natural-language quick-add (with link chips), subtasks, strict/flexible recurrence, optional **Day Parts**, soft **Today Limit**, **Log a Win**, quiet postponement tracking, batch triage, **3-step Close the Day** ritual, and Vim navigation.
- **Focus & habits:** Server-anchored Pomodoro timer with PiP and habit binding, Yes/No and measurable habits (with opt-in focus tracking), virtual habit calendar blocks, flexible frequencies, **Rest Seasons**, and Loop `.db` parity.
- **Calendar:** Year, Month, Week, 4-Day, Day, and Schedule views with proportional timeline, overlap columns (`+N` popovers), meeting-aware daily capacity, drag-to-timeblock, Google, Outlook & CalDAV (`VEVENT`/`VTODO`) sync, and `.ics` import/export.
- **Notes & journal:** Local-first Markdown Vault (`/notes`) with Daily Notes, Weekly/Monthly Periodic Notes, standalone Notes, a Markdown formatting toolbar with keyboard shortcuts, a deterministic read-only **Day Ledger** (tasks, habits, events, and focus), 1-tap entry from Home, Close the Day, and Calendar, and streaming Vault ZIP export/import ([details & limits](docs/notes-and-vault.md)).
- **Capture & reminders:** `Ctrl/Cmd+K` command menu with `>e` / `>h` natural-language capture, OS share-to-task, Web Push notifications, self-hosted `ntfy`/Webhook targets, and morning/evening briefings.
- **Data ownership:** Guest mode, client-side zero-knowledge encryption, versioned conflict review, WebDAV backup, 6-app migration with progress indicators, and full export.
- **Stats & insights:** 24-hour activity runway, adaptive trends, projections, per-item insights, click-through drill-down, and CSV/JSON export.

See the [full feature list](docs/features.md).

## Shortcuts

A few essentials. See the [full shortcut list](docs/shortcuts.md) for everything.

| Shortcut      | Action                                                                    |
| ------------- | ------------------------------------------------------------------------- |
| `1–7`         | Quick navigation (Tasks, Habits, Calendar, Notes, Stats, Focus, Settings) |
| `Ctrl/Cmd+K`  | Open search / command menu                                                |
| `n`           | Create a task                                                             |
| `j / k`       | Select next / previous task                                               |
| `Space / x`   | Toggle task completion                                                    |
| `? / Shift+H` | View all shortcuts                                                        |

## Development

**Prerequisites:** Node.js 24.7+ and a Supabase project initialized with `supabase/schema.sql` and `supabase/migrations`.

```bash
git clone https://github.com/Achyuth072/kagelin.git
cd kagelin
npm install
cp .env.example .env.local   # add all relevant keys
npm run dev
```

<details>
<summary><strong>Tech Stack</strong></summary>

- **Next.js 16** (App Router) + **React 19** (React Compiler)
- **Supabase** (Postgres, Auth, Realtime)
- **TanStack Query v5** (IndexedDB persistence) + **Zustand v5**
- **Tailwind CSS v4** + **Shadcn UI** (Radix) + **Base UI**
- **Motion** (`LazyMotion`) + **@dnd-kit** (flat-DOM drag-and-drop)
- **Serwist** (typed service worker, offline-first PWA)
- **libsodium-wrappers-sumo** (zero-knowledge content encryption)
- **sql.js** (uhabits `.db` import/export) + **ical.js** (`.ics` import/export)

</details>

## Contributing & Feedback

Before opening a PR, read [CONTRIBUTING.md](CONTRIBUTING.md). All PRs target `dev`, not `main`.

Bug reports and feature requests go in [GitHub Issues](../../issues); questions and feedback in [GitHub Discussions](../../discussions) or [r/Kagelin](https://www.reddit.com/r/Kagelin/).

## License

<pre>
Copyright © 2026 Achyuth S.

Licensed under the GNU Affero General Public License, Version 3.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    https://www.gnu.org/licenses/agpl-3.0.en.html

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
</pre>
