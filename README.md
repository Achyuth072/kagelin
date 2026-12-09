<p align="center">
  <a href="https://kagelin.app">
    <img src="public/kagelin-icon.png" width="80" alt="Kagelin" />
  </a>
</p>

<div align="center">

# Kagelin

### One quiet, offline-first workspace for tasks, habits, calendar, and focus.

Open-source (AGPL-3.0) alternative to **Todoist**, **TickTick**, **Microsoft To Do**, and **Loop Habit Tracker**. Works offline in your browser with no account, backs up to your own WebDAV server, or syncs with zero-knowledge encryption.

<p>
  <a href="https://app.kagelin.app/?start=guest"><strong>Try it now (no account)</strong></a> ·
  <a href="https://kagelin.app"><strong>Website</strong></a> ·
  <a href="docs/features.md"><strong>Features</strong></a> ·
  <a href="docs/shortcuts.md"><strong>Shortcuts</strong></a> ·
  <a href="https://www.reddit.com/r/Kagelin/"><strong>r/Kagelin</strong></a>
</p>

[![License: AGPL-3.0](https://img.shields.io/github/license/Achyuth072/kagelin?style=flat&labelColor=24292e)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/Achyuth072/kagelin/ci.yml?branch=main&style=flat&label=CI&logo=github&logoColor=white&labelColor=24292e)](../../actions/workflows/ci.yml)
[![Stable](https://img.shields.io/github/v/release/Achyuth072/kagelin?style=flat&label=Release&labelColor=06599d&color=043b69)](../../releases)
[![Sponsor](https://img.shields.io/github/sponsors/Achyuth072?style=flat&logo=githubsponsors&labelColor=24292e)](https://github.com/sponsors/Achyuth072)

</div>

## Use it

- **Kagelin Cloud (Free & Premium):** **[app.kagelin.app](https://app.kagelin.app/?start=guest)** — installable as a PWA, works fully offline in Guest Mode with no account required, or sign in for encrypted cloud storage with zero-knowledge encryption.
- **Self-Host (Single Container, 256 MB RAM):** Run Kagelin on your own server, NAS, or PikaPods with zero required environment variables:

```bash
docker run -d --name kagelin --restart unless-stopped \
  -p 3000:3000 -v kagelin-data:/data \
  ghcr.io/achyuth072/kagelin:stable
```

See the [Self-Hosting Guide](docs/self-hosting/README.md) (including [Docker Compose](docker-compose.selfhosted.yml), PikaPods 256 MB deployment, reverse proxy setup, and password recovery) or [![Run on PikaPods](https://www.pikapods.com/static/run-button.svg)](https://www.pikapods.com/pods?run=kagelin).

Switching from another app? Client-side migration is built in (**Settings → Import & Export**) for **Todoist** (CSV/ZIP + export), **TickTick** (CSV), **[Microsoft To Do](https://kagelin.app/switch/microsoft-to-do)** (OAuth / Graph JSON / Outlook CSV), **Google Tasks** (OAuth / Takeout), **Loop Habit Tracker** (`.db` round-trip), and **`.ics`** calendars.

## Screenshots

<p align="center">
  <img src="public/screenshots/board-view-desktop.webp" alt="Board view" width="47%" />
  &nbsp;
  <img src="public/screenshots/habit-grid-desktop.webp" alt="Habit grid" width="47%" />
</p>
<p align="center">
  <img src="public/screenshots/timer-with-task.webp" alt="Focus timer" width="47%" />
  &nbsp;
  <img src="public/screenshots/calendar-monthly.webp" alt="Calendar monthly view" width="47%" />
</p>
<p align="center">
  <img src="public/screenshots/command-pallete-desktop.webp" alt="Command palette" width="70%" /><br />
  <sub>Command palette (<code>Ctrl/Cmd+K</code>)</sub>
</p>

## Why Kagelin

Most productivity apps want your email before you've written a single task, and keep your data on their servers either way. Kagelin doesn't.

- **Nothing to sign up for.** Tasks, habits, focus, and calendar — all offline in guest mode. Account only if you want cloud sync.
- **Free forever core (AGPL-3.0).** Offline mode, zero-knowledge encryption (`libsodium`), WebDAV backup, all importers/exporters, and self-hosting stay free and open source.
- **Your data, your server.** Back up to Nextcloud, Synology, or any WebDAV server, or leave anytime with encrypted ZIPs, Todoist backups, Loop `.db` files, and standard `.ics` calendars.

## Features

- **Tasks & projects:** Folio list and Kanban board views, natural-language quick-add, subtasks, strict/flexible recurrence, batch triage, Day Cut, and Vim navigation.
- **Focus & habits:** Server-anchored Pomodoro timer with PiP, Yes/No and measurable habits, flexible frequencies, **Rest Seasons**, and Loop `.db` parity.
- **Calendar:** Year, Month, Week, 4-Day, Day, and Schedule views with drag-to-timeblock, Google & Outlook sync, and `.ics` import/export.
- **Capture & reminders:** `Ctrl/Cmd+K` command menu, OS share-to-task, Web Push notifications, and morning/evening briefings.
- **Data ownership:** Guest mode, client-side zero-knowledge encryption, WebDAV backup, 6-app migration, and full export.
- **Stats & insights:** 24-hour activity runway, adaptive trends, projections, per-item insights, and CSV/JSON export.

See the [full feature list](docs/features.md).

## Shortcuts

A few essentials — see the [full shortcut list](docs/shortcuts.md) for everything.

| Shortcut      | Action                                                             |
| ------------- | ------------------------------------------------------------------ |
| `1–6`         | Quick navigation (Tasks, Habits, Calendar, Stats, Focus, Settings) |
| `Ctrl/Cmd+K`  | Open search / command menu                                         |
| `n`           | Create a task                                                      |
| `j / k`       | Select next / previous task                                        |
| `Space / x`   | Toggle task completion                                             |
| `? / Shift+H` | View all shortcuts                                                 |

<details>
<summary><strong>Stack</strong></summary>

- **Next.js 16** (App Router) + **React 19** (React Compiler)
- **Supabase** (Postgres, Auth, Realtime)
- **TanStack Query v5** (IndexedDB persistence) + **Zustand v5**
- **Tailwind CSS v4** + **Shadcn UI** (Radix) + **Base UI**
- **Motion** (`LazyMotion`) + **@dnd-kit** (flat-DOM drag-and-drop)
- **Serwist** (typed service worker, offline-first PWA)
- **libsodium-wrappers-sumo** (zero-knowledge content encryption)
- **sql.js** (uhabits `.db` import/export) + **ical.js** (`.ics` import/export)

</details>

## Setup

For single-container Docker self-hosting, see [docs/self-hosting/README.md](docs/self-hosting/README.md).

For local development against Supabase:

**Prerequisites:** Node.js 24+ and a Supabase project initialized with `supabase/schema.sql` and `supabase/migrations`.

```bash
git clone https://github.com/Achyuth072/kagelin.git
cd kagelin
npm install
cp .env.example .env.local   # add all relevant keys
npm run dev
```

## Contributing & Feedback

Before opening a PR, read [CONTRIBUTING.md](CONTRIBUTING.md) — all PRs target `dev`, not `main`.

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
