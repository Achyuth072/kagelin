# Notes & Local-First Vault: Architecture, Limits, and Known Gaps

Kagelin's **Notes** (`/notes`) is a local-first, zero-AI Markdown **Vault** that brings **Daily Notes** (`DAY-YYYY-MM-DD`), **Periodic Notes** (`WEEK-YYYY-MM-DD`, `MONTH-YYYY-MM`), and standalone **Notes** (`NOTE-XXXX`) together with a read-only **Day Ledger** of your Tasks, Habits, Calendar Events, and Focus logs ([ADR 0035](adr/0035-local-first-markdown-vault-and-notes.md)).

> **Short answer: Do my notes stay on my device like Obsidian?**
>
> - **On the web (Guest & Registered Free):** Yes. They stay strictly on your device as real `.md` files, and nothing is uploaded to Kagelin Cloud. However, browsers store them inside a private sandbox (**OPFS**), so you cannot open the folder directly in Finder/Explorer or Obsidian yet; use **Export Vault (ZIP)** in Settings to get your `.md` files out at any time.
> - **On Self-Hosted:** Yes. Your notes are stored as plain `.md` files directly on your server's disk under `<KAGELIN_DATA_DIR>/vault/` and sync across your devices through your server.

This page documents how Notes are stored, backed up, and protected across account tiers today, along with the web-platform limits and deferred capabilities you should not rely past.

## At a Glance

| User Tier / Deployment  | Storage Backend                                               | Real `.md` on OS Disk?                         | Multi-Device Sync?                      | Key Limit / Caveat                                                                                                         |
| ----------------------- | ------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Guest**               | Browser **OPFS** (`vault/guest/`)                             | Sandboxed in browser (exportable as Vault ZIP) | No                                      | Not directly browsable in Finder/Obsidian; Safari/iOS ~7-day eviction risk; Safari `< 18.4` & Private Browsing unsupported |
| **Registered (Free)**   | Browser **OPFS** (`vault/accounts/<userId>/`)                 | Sandboxed in browser (exportable as Vault ZIP) | No (zero Cloud DB/egress)               | Same OPFS limits; **not** E2EE-sealed on disk (Lock hides UI without deleting; Sign-out prompts keep vs. delete)           |
| **Premium (Cloud)**     | Browser **OPFS** (same as Free today)                         | Sandboxed in browser                           | **Not yet** (deferred Cloud Vault Sync) | Gated on billing + object storage; currently behaves identically to Registered (Free)                                      |
| **Self-Hosted (Owner)** | Server disk (`<KAGELIN_DATA_DIR>/vault/`) via `/api/v1/notes` | **Yes** (plaintext `.md` directly on disk)     | **Yes** (via your server)               | **Online-only** in v1 (`app/sw.ts` marks `/api/*` as `NetworkOnly`); plaintext default until ADR 0027 E2EE lands           |

## How Notes & the Vault Work

### File Layout & `NoteVaultAdapter`

Every Vault uses the same portable Markdown folder structure behind a single `NoteVaultAdapter` interface (`src/lib/vault/types.ts`):

- `Journal/YYYY/YYYY-MM-DD.md`: **Daily Notes** (untouched days create zero files; clearing a Daily Note back to empty deletes the file)
- `Journal/Weekly/YYYY-MM-DD.md`: Weekly **Periodic Notes** (Sunday–Saturday)
- `Journal/Monthly/YYYY-MM.md`: Monthly **Periodic Notes**
- `Notes/<slug>.md`: Standalone **Notes** (minimal YAML frontmatter with an `id` UUID)

All paths pass through `src/lib/vault/paths.ts` (NFC normalization, traversal/control-char rejection) and stateful adapters enforce case-folded path uniqueness so `Notes/Foo.md` and `Notes/foo.md` cannot collide across filesystems.

### Web OPFS (Guest & Registered Free)

On Kagelin Cloud and Guest mode, `OpfsVaultAdapter` writes `.md` files into the browser's Origin Private File System, isolated per owner scope (`vault/guest/` or `vault/accounts/<userId>/`).

- **Zero Supabase Free usage:** Amending [ADR 0015](adr/0015-webdav-is-backup-not-sync.md) for Notes only, Free-tier prose never touches Supabase Postgres or Storage.
- **Zero boot-time OPFS scans:** Calendar ink dots read a lightweight `daily-dates-cache` in `idb-keyval`, updated incrementally on Daily Note writes and deletes. `["vault", ...]` queries are excluded from `REACT_QUERY_OFFLINE_CACHE`.
- **Multi-tab safety:** Per-path writes are serialized with `navigator.locks` (`withCollectionLock`), and `visibilitychange` / window focus checks detect external edits without silently overwriting unsaved text.

### Self-Hosted Disk Vault (`/data/vault/`)

On Self-Hosted deployments (`isSelfHostedMode()`), `RestVaultAdapter` talks to `/api/v1/notes/*`, which reads and writes standard `.md` files directly under `<KAGELIN_DATA_DIR>/vault/` with the filesystem as the sole source of truth:

- **Path & symlink containment:** Nearest-ancestor `fs.realpath()` containment check plus `lstat` / `O_NOFOLLOW` symlink rejection.
- **Atomic writes:** Temp files are staged inside `vault/.tmp/` (same mount to avoid `EXDEV`, excluded from `listFiles()`) and renamed into place.
- **Optimistic concurrency:** Stat-cached `(path, mtimeMs, sizeBytes) -> sha256` ETags with `If-Match` / `If-None-Match: *` returning `412` / `409` on conflicts.

### Lock, Sign-Out, Guest Migration & Backup

- **Lock / Auto-Lock:** Unmounts `<VaultProvider>` inside `<EncryptionGate>` and synchronously cancels pending autosave timers via `registerVaultPurgeListener`. Unsynced local OPFS files are **hidden, not deleted**, because OPFS is the user's only copy.
- **Sign-out / Sign out all devices:** When an unsynced OPFS vault has files, `SignOutConfirmation` explicitly asks whether to **Keep local vault in this browser** (`"memory-only"`) or **Delete local vault** (`"delete-opfs"`). OPFS is never deleted if sign-out fails.
- **Guest → Registered migration:** `useMigrationStrategy` inspects `vault/guest/` directly (even for notes-only Guests) and copies files idempotently into `vault/accounts/<userId>/` before deleting `vault/guest/`.
- **Dedicated Vault ZIP export/import:** Notes are kept out of JSON `BackupData` and WebDAV JSON snapshots. Settings → Backup & Sync provides streaming `fflate` **Export Vault (ZIP)** and **Import Vault (ZIP)** (Merge or write-before-prune Replace, with zip-bomb bounds) plus a backup reminder (`useVaultBackupReminder`) for unsynced OPFS vaults.

## Known Limits & Gaps

### OPFS Is Not a User-Browsable OS Folder

Web OPFS stores real `.md` files inside the browser's private sandbox, so external editors like Obsidian or your OS file manager cannot open the folder directly. Direct OS-folder access requires either planned native desktop/mobile apps (**Tauri** `tauri-plugin-fs` / **Capacitor** `@capacitor/filesystem`) or the deferred desktop Chromium `FsAccessVaultAdapter`.

### Safari / iOS 7-Day Storage Eviction & `< 18.4` / Private Browsing

- Non-installed Safari/iOS tabs can evict OPFS after ~7 days of inactivity even when `navigator.storage.persist()` is requested. Install Kagelin to the Home Screen and export Vault ZIPs periodically.
- Safari `< 18.4` (lacking main-thread `createWritable()`) and Safari/Firefox Private Browsing (`SecurityError`) cannot open OPFS; Kagelin degrades gracefully with a non-crashing `VaultUnavailableError` notice.

### Self-Hosted Notes Are Online-Only in v1

Because `app/sw.ts` routes `/api/*` as `NetworkOnly`, `RestVaultAdapter` requires connectivity to your Self-Hosted server. Offline caching and remote reconciliation for Self-Hosted and Cloud Vault Sync are deferred to `VaultSyncEngine`.

### Unsynced Local OPFS & Self-Hosted Vaults Are Plaintext

- **Registered (Free) OPFS** notes are account-namespaced but not sealed under the E2EE Content key in v1, avoiding permanent lockout of a user's only local copy during cross-device key rotation.
- **Self-Hosted `/data/vault/`** defaults to plaintext `.md` files (consistent with [ADR 0027](adr/0027-self-hosted-plaintext-default-encryption.md)).

### Deferred v2 Capabilities

The following features are intentionally out of scope for v1 and tracked in the roadmap:

- **Premium E2EE Cloud Vault Sync** (object storage + versioned conflict copies)
- **Native OS-folder adapters** (planned Tauri desktop and Capacitor mobile apps) and desktop Chromium **`FsAccessVaultAdapter`**
- **CodeMirror 6 live-preview editor** (v1 ships a zero-dependency Ink & Matte `<textarea>` + toggleable safe Markdown preview)
- **PKM `[[wikilinks]]`, `@` Mentions (`kagelin://`), and Inspector Backlinks**
- **Local `assets/` binary attachments** (v1 is 100% plain `.md` files; Self-Hosted asset CSP sandbox headers are already in place)
- **`MobileNav` `Stats` ↔ `Notes` bottom-bar swap** (v1 keeps `MobileNav` intact and exposes `/notes` in the mobile drawer, header menu, and 1-tap Daily Note triggers)
