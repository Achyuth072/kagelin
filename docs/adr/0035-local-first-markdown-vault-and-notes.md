# Local-first Markdown Vault for Notes and Daily Notes

Kagelin adds journaling and note-taking as a unified, zero-AI, local-first
Markdown **Vault** at `/notes` — uniting **Daily Notes** (`DAY-YYYY-MM-DD`),
**Periodic Notes** (`WEEK-YYYY-MM-DD`, `MONTH-YYYY-MM`), and standalone
**Notes** (`NOTE-XXXX`) — rather than bolting on a disconnected cloud-only
journal table.

We make five coupled choices that bind the product model, storage boundaries,
and privacy invariants together:

1. **Unified `/notes` workspace paired with a read-only Day Ledger.**
   Every **Daily Note** and **Periodic Note** renders alongside a deterministic,
   read-only **Day Ledger** projected client-side from existing Tasks
   (completed, postponed, logged wins), Habits (done, skipped, entry notes),
   Calendar Events (meeting load), and Focus sessions — mirroring the virtual
   projection pattern of
   [ADR 0032](0032-virtual-habit-calendar-blocks-and-focus-binding.md) so zero
   rows are duplicated and untouched days write no file. Daily Notes open 1-tap
   from the Today Bar (`DailyBriefStrip`), **Close the Day** Step 1
   (`DayCutDialog`), `/calendar` date headers (desktop Dual-Sheet Inspector /
   mobile Drawer), and `/notes`. In v1, `MobileNav` keeps its existing 5 bottom
   slots intact (`Stats` remains in slot 4 to preserve mobile muscle memory);
   `/notes` is accessible from the mobile sidebar drawer and `Header` overflow
   menu, while Daily Notes have 1-tap entry points on Home, Close the Day, and
   Calendar. Swapping `Stats` ↔ `Notes` in `MobileNav` is deferred to v2.
2. **Obsidian-style local `.md` files via `NoteVaultAdapter`, not IndexedDB blobs.**
   Notes and local attachments (`assets/`) live behind a `NoteVaultAdapter`
   storing real Markdown files across shells: native user-chosen folders on
   Tauri (`tauri-plugin-fs`), native `Documents/` folders on Capacitor
   (`@capacitor/filesystem`), File System Access API folders on desktop
   Chromium, and Origin Private File System (OPFS) fallback on Firefox, Safari,
   and mobile web. The experience is Obsidian-_style_ (live-preview Markdown in
   `Lyon-Text` serif, `[[wikilinks]]`, triad mentions/backlinks, local
   client-side full-text search) without committing to strict external Obsidian
   vault compatibility.
3. **ADR 0015 carve-out: Vault-local on Guest & Registered (Free), E2EE Cloud Vault Sync on Premium.**
   Unlike Tasks, Habits, and Calendar Events, Notes have no server-side triggers
   or push reminders, while long-form prose and image attachments carry ongoing
   storage and egress costs that would quickly exhaust Supabase's Free-tier
   limits (500 MB database, 5 GB/month egress, 1 GB file storage). **Guest** and
   **Registered (free)** accounts therefore keep their **Vault** strictly local
   (zero Cloud DB/egress usage), amending
   [ADR 0015](0015-webdav-is-backup-not-sync.md) for Notes only. **Premium**
   adds E2EE **Cloud Vault Sync**: lightweight plaintext sync metadata (`id`,
   version, size, timestamps) in Postgres paired with encrypted `.md` and
   `assets/` blobs in object storage (never storing large prose or binary blobs
   in Postgres rows). **Self-Hosted** instances store `.md` and `assets/`
   directly on the owner's `/data` volume behind `/api/v1/notes`.
4. **Optimistic concurrency + visible conflict copies, and non-destructive local Lock/Sign-out.**
   **Cloud Vault Sync** resolves two-device edits via monotonic `version` /
   `If-Match` preconditions and visible conflict copies — extending
   [ADR 0029](0029-plaintext-record-version-for-optimistic-concurrency.md) and
   [ADR 0030](0030-local-conflict-copies-for-e2ee-version-conflicts.md) — rather
   than CRDTs, preserving plain `.md` files on disk. For privacy and data
   safety on **Lock** and **Sign out**:
   - User-owned disk folders (Tauri, Capacitor, Chromium folder) are **never**
     deleted on Lock or Sign out; Kagelin only closes the view and releases the
     in-memory handle.
   - Unsynced Web OPFS vaults (Guest and Registered Free, where OPFS is the
     user's only copy) are hidden on Lock without deletion, and Sign out
     explicitly prompts whether to keep or delete the local vault.
   - Cloud-synced Web OPFS caches (Premium) are purged on Lock and Sign out via
     `purgeDeviceContent()`, preserving the zero-decrypted-cache guarantee.
5. **Dedicated Vault ZIP portability and explicit scope boundaries.**
   Because a Vault can contain hundreds of Markdown files and multi-MB images,
   JSON `BackupData` (and WebDAV Backup) remains scoped to structured triad
   records; the Vault exports and imports natively as a `.zip` of `.md` files
   and `assets/` (plus optional WebDAV folder sync). Mood tracking,
   relationship logs, and AI summarization are explicitly excluded.

## Considered options

- **Postgres-backed `journal_entries` table for all Registered users (including Free).**
  Rejected: exposes Supabase's 500 MB database and 5 GB/month egress limits to
  unbounded prose and attachments, forces every free note through `reseal.ts`
  and Postgres TOAST storage, and removes a natural, cost-aligned Premium
  capability.
- **IndexedDB as the primary local store for Guest and Free notes.**
  Rejected: opaque browser database that users cannot inspect as Markdown files,
  poorly aligned with upcoming Tauri and Capacitor native shells, and vulnerable
  to browser storage eviction on Safari without a real file-based export/sync
  path.
- **Add a 6th slot to `MobileNav`, or swap `Stats` ↔ `Notes` in v1.**
  Rejected for v1: a 6-slot bottom bar crowds mobile touch targets, while
  evicting `Stats` before Notes proves adoption disrupts mobile muscle memory
  and diverges from desktop keeping `Stats` at shortcut `4`. v1 preserves
  `MobileNav` and surfaces `/notes` in the mobile drawer and `Header` menu
  alongside 1-tap Daily Note triggers on Home, Close the Day, and Calendar.
- **Encrypted CRDT (Yjs/Automerge) sync for Premium Cloud Vault Sync.**
  Rejected: breaks plain `.md` files on disk (requiring opaque binary state logs
  or a fragile bidirectional Markdown bridge) and adds substantial storage and
  merge complexity compared to versioned conflict copies.
- **Embed Markdown notes and base64 images inside JSON `BackupData`.**
  Rejected: bloats the single JSON backup artifact with multi-MB binary
  attachments and degrades restore performance for structured triad data.
- **Add mood tracking and relationship CRM alongside journaling (Lunatask model).**
  Rejected: introduces non-orthogonal tracking axes outside Kagelin's
  Tasks/Habits/Events triad and bloats `/stats` and daily chrome.

## Consequences

- **Zero Supabase Free blast radius.** Free-tier users get full local-first
  Daily Notes, Periodic Notes, standalone Notes, search, and attachments at zero
  marginal database or egress cost to Kagelin Cloud.
- **Explicit split in `CONTEXT.md` tier rules.** Scheduled triad data remains
  cloud-persisted on Registered (free) so server-side reminders keep working;
  Notes are local-first until **Premium** **Cloud Vault Sync** (or
  **Self-Hosted** `/data`).
- **Safari/Firefox browser eviction caveat remains for unsynced Web OPFS.**
  Web users without File System Access API or Cloud Vault Sync should be
  nudged to install Kagelin to the Home Screen and export Vault ZIPs
  periodically until native Tauri/Capacitor shells ship.
- **No spec or code yet.** This ADR locks domain vocabulary and architectural
  boundaries ahead of any implementation spec for `/notes`, `NoteVaultAdapter`,
  or Premium object-storage sync.
