# Sync & Offline: Architecture, Limits, and Known Gaps

Kagelin is **offline-first** for single-device continuity and **zero-knowledge** for encrypted cloud content. This page documents how offline queueing, rollback, and encryption work today, along with the limits you should not rely past.

## At a Glance

| Area                            | Current Behavior                                                                                                              | Limit / Caveat                                                                                                                               |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Guest Mode**                  | Local-only in `localStorage` (`kanso_guest_data_v11`)                                                                         | No multi-device sync; export or WebDAV backup only                                                                                           |
| **Offline Reads & Queue**       | IndexedDB cache + persisted `MutationCache` + `RollbackDescriptor` (7-day retention)                                          | Scoped replay & deterministic post-reload rollback; passive expiry preserves a **Parked queue** (7-day TTL; wiped on Sign-out/Lock/Rotation) |
| **Cloud E2EE Writes**           | Client-side `libsodium` encryption + per-record `version` / `If-Match` guard                                                  | **Stale writes are rejected (`412`)** and preserved as local **Conflict copies** (7-day / lock purge)                                        |
| **Push Notification Actions**   | Direct API write from service worker ([ADR 0020](adr/0020-reminder-actions-write-through-api-route-without-offline-queue.md)) | **Not queued offline**; shows a failure notification instead                                                                                 |
| **CalDAV (`VEVENT` / `VTODO`)** | ETag (`If-Match`) + `412` detection                                                                                           | LWW reconciliation; plaintext at the CalDAV provider                                                                                         |
| **WebDAV**                      | Snapshot upload ([ADR 0015](adr/0015-webdav-is-backup-not-sync.md))                                                           | **Backup, not sync**; each upload replaces the previous file                                                                                 |

## How Offline & Sync Work

### Guest Mode (`networkMode: "always"`)

Runs without an account (`?start=guest`) directly against `localStorage` (`mockStore`), with batched reorder writes to keep drag-and-drop responsive. Nothing leaves the browser unless you export a backup or configure WebDAV.

### Offline Cache & Mutation Queue (`QueryProvider`)

Authenticated sessions use TanStack Query's `PersistQueryClientProvider` backed by IndexedDB (`idb-keyval` under `REACT_QUERY_OFFLINE_CACHE`, 7-day `maxAge` and `gcTime`) with debounced cache persistence:

- **Queries (`networkMode: "offlineFirst"`):** `staleTime: 5 min`, `retry: 2`, so cached tasks, habits, projects, and calendar events remain readable offline. Core synced entity queries refetch on window focus and always-refetch checks are scoped to core synced entities to reduce unnecessary background traffic.
- **Mutations (`networkMode: "online"`):** Pause in `MutationCache` when offline and persist to IndexedDB (`retry: 1`, skipping `CONTENT_KEY_UNAVAILABLE_CODE`, `VersionConflictError`, and `RecordNotFoundError`).
- **7-day retention:** `PersistQueryClientProvider` uses a single 7-day `maxAge` for `REACT_QUERY_OFFLINE_CACHE`, so a persisted offline queue older than 7 days is dropped at restore.
- **Idempotent creates:** `createTask`, `createTasks`, `createHabit`, `createProject`, and `createCalendarEvent` stamp a client-generated `_clientId` UUID in `onMutate` and reuse it as the row `id`. Direct `projectMutations.create` callers (the Google Tasks, Microsoft Tasks, TickTick, and Todoist archive importers via each new project plan's `clientId`, plus `useAddMeetKagelin` via a per-attempt ref cleared on success) also pass caller-scoped `_clientId` UUIDs so retries of the same preview or action reuse the same `id`. Postgres (`23505` lookup), SQLite (`ON CONFLICT(id) DO NOTHING`), and Guest mode (`mockStore.addProject`) all treat a same-user primary-key conflict as idempotent success.
- **Pending counter:** The sidebar displays `Offline · N queued` while offline and `Syncing · N queued` while draining online, derived from pending/paused entries in the hydrated `MutationCache` via `usePendingMutationCount()`. On mobile, the quieted `SyncIndicator` in the top header surfaces only actionable sync states with a compact status popover; the Ownership Inspector dialog also shows a **Sync Queue** status row when offline or draining.

### Replay, Concurrency & Deterministic Rollback

- **Scoped sequential replay & version rebasing:** Mutations for `tasks`, `habits`, `projects`, and `calendar-events` are registered with per-entity `scope` IDs (`logFocusSession` is unscoped) so queued writes replay in order on reconnect via `resumePausedMutations()`. As each guarded update succeeds, `MutationCache.onSuccess` rebases `expectedVersion` on remaining queued edits for the same record to prevent self-conflicts.
- **Optimistic concurrency (`version` / `If-Match`):** Single-record updates for tasks, habits, projects, and calendar events attach `expectedVersion` (via Supabase `.eq("version", ...)` and Self-Hosted REST `If-Match`). On `412 VersionConflictError` or `404 RecordNotFoundError`, `MutationCache.onError` refreshes affected entity queries and emits a deduplicated warning toast (in-session and post-reload).
- **Local Conflict copies ([ADR 0030](adr/0030-local-conflict-copies-for-e2ee-version-conflicts.md)):** On `412 VersionConflictError` for guarded mutations (`updateTask`, `toggleTask`, `updateHabit`, `updateProject`, `archiveProject`, `updateCalendarEvent`), `MutationCache.onError` saves the losing edits in a dedicated IndexedDB store (`kanso_conflict_copies`, coalesced per record, 7-day retention) and adds a **Review** action to the warning toast alongside a sidebar footer indicator and mobile header `SyncIndicator` button. The **Conflict Review** dialog compares **Current (server)** vs. **Yours (rejected)** field-by-field and lets you **Apply mine**, **Copy text**, or **Discard**. Because Conflict copies hold decrypted content, `purgeDeviceContent` wipes them on Lock, Sign-out, Account switch, and Stale-device key retirement.
- **Deterministic post-reload rollback ([ADR 0031](adr/0031-persisted-rollback-and-sealed-parked-queue.md)):** All 17 optimistic offline-resumable mutations store a compact, JSON-serializable `RollbackDescriptor` in `mutation.state.context` (persisted inside `REACT_QUERY_OFFLINE_CACHE`). Centralized `MutationCache.onError` executes deterministic field- and item-level rollback (including `useCalendarStore` parity, `unreadable` marker restoration, and rebasing overlapping `previousFields` on chained pending edits) and emits deduplicated error toasts both in-session and after reload.

### Session Expiry & Parked Queue ([ADR 0031](adr/0031-persisted-rollback-and-sealed-parked-queue.md))

- **Passive session expiry:** When a session expires without an explicit Sign-out or Lock, `parkAndPurgeOnExpiredSession` extracts paused mutations into an account-scoped IndexedDB **Parked queue** (`kanso_parked_mutations`, 7-day TTL) before `purgeDeviceContent` clears cached reads, conflict copies, and `keyStore`.
- **At-rest protection:** On Kagelin Cloud (E2EE), the parked payload is sealed with `libsodium` AEAD (`xchacha20poly1305-v2`) under the user's current content key; on Self-Hosted, it is tagged with `userId`.
- **Sign-in & offline recovery (`AuthPage`):** When a valid parked queue exists, `AuthPage` shows the pending change count with an explicit **Discard** action. If `getSession()` fails due to an offline network error, `AuthPage` shows an offline-recheck notice with **Try again** (`offlineSessionUnverified`) without purging cached data.
- **Automatic replay & explicit wipes:** Signing back in as the same account (and unlocking E2EE) unseals and replays the parked queue automatically. Explicit **Sign-out**, **Lock**, **Auto-lock**, **Stale device** key retirement, **Rotation** (mismatched `keyId`), **Discard**, or signing in as a **different Account** wipes `kanso_parked_mutations` and `kanso_last_user_id` immediately.

### Zero-Knowledge E2EE Write Path (`wrapSupabaseClient`)

For E2EE-enabled cloud accounts, `libsodium` encrypts content fields (`tasks.content`/`description`, `habits.name`/`description`/`question`, `projects.name`, `labels.name`, `calendar_events.title`/`description`/`location`/`category`/`metadata`, `habit_entries.notes`, `external_calendars.name`/`username`, `habit_imports.raw`/`file_name`) on the client before any `.from(...)` write leaves the browser. Structural metadata (dates, priorities, completion state, IDs) stays readable for filtering, sorting, and server-scheduled reminders.

If the device is **Locked** or the content key is retired (`content_key_retired`), writes fail immediately (`retry` skips `CONTENT_KEY_UNAVAILABLE_CODE`) without sending plaintext or stale-key ciphertext.

## Known Limits & Gaps

### Multi-Device E2EE Conflicts (Local-Only)

Standard single-record updates enforce a plaintext per-record `version` / `If-Match` precondition ([ADR 0029](adr/0029-plaintext-record-version-for-optimistic-concurrency.md)). Rejected `412` writes are preserved as **Conflict copies** on the losing device only (never synced to the server), expire after **7 days**, and are wiped by `purgeDeviceContent` on Lock, Sign-out, Account switch, or Stale-device key retirement ([ADR 0030](adr/0030-local-conflict-copies-for-e2ee-version-conflicts.md)). _(CalDAV sync also uses `If-Match` ETags and `412` recovery, though its conflict policy remains LWW.)_

### Service Worker Notification Actions Are Not Queued

Tapping **Done** or **Skip** on a Habit push notification writes directly to an API route from the service worker without an offline queue ([ADR 0020](adr/0020-reminder-actions-write-through-api-route-without-offline-queue.md)). If the device is offline or the session is expired, the action is dropped and the service worker replaces the notification with a failure notice so you can redo it in-app.

### Non-Resumable Mutations

Mutations outside `setMutationDefaults` (mutations without optimistic cache writes, such as `logFocusSession` or batch/archive helpers) do not carry a `RollbackDescriptor` and remain in-memory only.

## Resolved Gaps

- **Gap 1 — Post-reload offline rollback:** Resolved by `RollbackDescriptor` + centralized `MutationCache.onError` ([ADR 0031](adr/0031-persisted-rollback-and-sealed-parked-queue.md)).
- **Gap 4 — Session-expired reload wiping queued offline writes:** Resolved by the account-scoped, content-key-sealed **Parked queue** and offline `getSession()` protection ([ADR 0031](adr/0031-persisted-rollback-and-sealed-parked-queue.md)).
