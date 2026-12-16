# Sync & Offline: Limits and Known Gaps

Kagelin is **offline-first** for single-device continuity and **zero-knowledge** for encrypted cloud content. This page documents candidly what is in place today, what not to rely on yet, and what is planned.

## At a Glance

| Area                            | Current Behavior                                                                                                              | Limit / Caveat                                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Guest Mode**                  | Local-only in `localStorage` (`kanso_guest_data_v11`)                                                                         | No multi-device sync; export or WebDAV backup only                                                    |
| **Offline Reads & Queue**       | IndexedDB cache + persisted `MutationCache` (7-day retention)                                                                 | Scoped replay on reconnect; **post-reload rollback is not deterministic**                             |
| **Cloud E2EE Writes**           | Client-side `libsodium` encryption + per-record `version` / `If-Match` guard                                                  | **Stale writes are rejected (`412`)** and preserved as local **Conflict copies** (7-day / lock purge) |
| **Push Notification Actions**   | Direct API write from service worker ([ADR 0020](adr/0020-reminder-actions-write-through-api-route-without-offline-queue.md)) | **Not queued offline**; shows a failure notification instead                                          |
| **CalDAV (`VEVENT` / `VTODO`)** | ETag (`If-Match`) + `412` detection                                                                                           | LWW reconciliation; plaintext at the CalDAV provider                                                  |
| **WebDAV**                      | Snapshot upload ([ADR 0015](adr/0015-webdav-is-backup-not-sync.md))                                                           | **Backup, not sync**; each upload replaces the previous file                                          |

## What Is in Place Today

- **Guest Mode (`networkMode: "always"`):** Runs without an account (`?start=guest`) directly against `localStorage` (`mockStore`). Nothing leaves the browser unless you export a backup or configure WebDAV.
- **Offline Cache & Persisted Mutation Queue (`QueryProvider`):** Authenticated sessions use TanStack Query's `PersistQueryClientProvider` backed by IndexedDB (`idb-keyval` under `REACT_QUERY_OFFLINE_CACHE`, 7-day `maxAge` and `gcTime`).
  - **Queries** use `networkMode: "offlineFirst"` (`staleTime: 5 min`, `retry: 2`), so cached tasks, habits, projects, and calendar events remain readable offline.
  - **Mutations** use `networkMode: "online"`, pausing in the `MutationCache` when offline and persisting to IndexedDB (`retry: 1`, skipping `CONTENT_KEY_UNAVAILABLE_CODE`, `VersionConflictError`, and `RecordNotFoundError`).
  - **7-day retention applies to both queries and queued mutations:** `PersistQueryClientProvider` uses a single 7-day `maxAge` for the persisted IndexedDB payload, so a persisted offline mutation queue older than 7 days is dropped at restore.
  - **Scoped Sequential Replay & Version Rebasing:** Mutations for `tasks`, `habits`, `projects`, and `calendar-events` are registered with per-entity `scope` IDs (`logFocusSession` is unscoped) so queued writes replay in order on reconnect via `resumePausedMutations()`. As each guarded update succeeds, `MutationCache.onSuccess` rebases `expectedVersion` on remaining queued edits for the same record to prevent self-conflicts.
  - **Optimistic Concurrency Guard (`version` / `If-Match`):** Single-record updates for tasks, habits, projects, and calendar events attach `expectedVersion` (via Supabase `.eq("version", ...)` and Self-Hosted REST `If-Match`). On `412 VersionConflictError` or `404 RecordNotFoundError`, `MutationCache.onError` refreshes the affected entity queries and emits a deduplicated warning toast (both in-session and post-reload).
  - **Visible Conflict Copies:** On `412 VersionConflictError` for guarded mutations (`updateTask`, `toggleTask`, `updateHabit`, `updateProject`, `archiveProject`, `updateCalendarEvent`), `MutationCache.onError` preserves the losing edits in a dedicated local-only IndexedDB store (`kanso_conflict_copies`, coalesced per record, 7-day retention) and adds a **Review** action to the warning toast alongside a quiet sidebar footer indicator. The **Conflict Review** dialog compares **Current (server)** vs. **Yours (rejected)** field-by-field and lets you **Apply mine**, **Copy text**, or **Discard**. Because Conflict copies store decrypted content, `purgeDeviceContent` wipes them on Lock, Sign-out, Account switch, and Stale-device key retirement ([ADR 0030](adr/0030-local-conflict-copies-for-e2ee-version-conflicts.md)).
  - **Idempotent Creates:** `createTask`, `createTasks`, `createHabit`, `createProject`, and `createCalendarEvent` stamp a client-generated `_clientId` UUID in `onMutate` and reuse it as the row `id`; both Postgres and SQLite treat a primary-key conflict on the same user's row as idempotent success.
  - **Pending Counter:** The sidebar displays `Offline · N queued`, counted from pending/paused entries in the `MutationCache`.
- **Zero-Knowledge E2EE Write Path (`wrapSupabaseClient`):** For E2EE-enabled cloud accounts, `libsodium` encrypts content fields (`tasks.content`/`description`, `habits.name`/`description`/`question`, `projects.name`, `labels.name`, `calendar_events.title`/`description`/`location`/`category`/`metadata`, `habit_entries.notes`, `external_calendars.name`/`username`, `habit_imports.raw`/`file_name`) on the client before any `.from(...)` write leaves the browser. Structural metadata (dates, priorities, completion state, IDs) stays readable for filtering, sorting, and server-scheduled reminders.
  - If the device is **Locked** or the content key is retired (`content_key_retired`), writes fail immediately (`retry` skips `CONTENT_KEY_UNAVAILABLE_CODE`) without sending plaintext or stale-key ciphertext.

## What Not to Rely On Today (Known Gaps)

### 1. Post-reload offline rollback behavior

Optimistic UI updates capture pre-edit cache snapshots inside each React hook's `onMutate` closure (`useTaskMutations`, `useHabitMutations`, `useCalendarEventMutations`, `useProjectMutations`) and pass them to `onError` via in-memory `context`.

- Those snapshots live **in memory only**, not inside the persisted IndexedDB mutation payload.
- If you edit items offline, **reload or close and reopen the app**, and a resumed mutation is then rejected by the server on reconnect (for example, a validation or auth error), there is no persisted pre-edit snapshot or inverse edit to deterministically revert the local cache.
- **Symptom:** After a reload, the rejected edit stays visible on screen with no error and no way to retry until a subsequent query refetch overwrites it.
- **Retry & idempotent-create behavior:** Mutations retry once (`failureCount < 1`, skipping `CONTENT_KEY_UNAVAILABLE_CODE`, `412`, and `404`). `createTask`, `createTasks`, `createHabit`, `createProject`, and `createCalendarEvent` all attach a client-generated `_clientId` UUID in `onMutate` and reuse it as the row `id`, with idempotent conflict handling on the server so a retried create never inserts a duplicate or rolls back a landed write.

### 2. Multi-device conflicts under E2EE (Local conflict copies only)

Standard single-record user updates enforce a plaintext per-record `version` / `If-Match` precondition ([ADR 0029](adr/0029-plaintext-record-version-for-optimistic-concurrency.md)), so stale writes are rejected (`412`) rather than silently overwriting newer edits.

- **Current behavior:** Rejected `412` writes are preserved locally as **Conflict copies** in IndexedDB (`kanso_conflict_copies`) and surfaced via the toast **Review** button and sidebar indicator for manual resolution (**Apply mine**, **Copy text**, **Discard**).
- **Local-only caveats:** Conflict copies are stored **on the losing device only** (not synced to the server), expire automatically after **7 days**, and are wiped by `purgeDeviceContent` on Lock, Sign-out, Account switch, or Stale-device key retirement. _(CalDAV sync also uses `If-Match` ETags and `412` recovery, though its conflict policy remains LWW.)_

### 3. Service worker notification actions are not queued

Tapping **Done** or **Skip** on a Habit push notification writes directly to an API route from the service worker without an offline queue ([ADR 0020](adr/0020-reminder-actions-write-through-api-route-without-offline-queue.md)). If the device is offline or the session is expired, the action is dropped and the service worker replaces the notification with a failure notice so you can redo it in-app.

### 4. Signed-out reloads purge the local cache

After IndexedDB hydration completes, if no active session (or Guest Mode flag) is present, `purgeDeviceContent` clears the persisted query and mutation cache so encrypted or user data is not retained on shared devices.

- **Interaction with offline queues (Gap 1):** If your session expires while writes are queued offline, the next reload sees no active session and purges the persisted `MutationCache` before `resumePausedMutations()` ever runs—so the queued writes are silently deleted rather than replayed or reported.

## What Is Planned

1. **Persisted queue rollback & session-expired protection:** Store inverse edits or pre-edit field values per queued mutation in IndexedDB so post-reload rollbacks are deterministic (Gap 1), protect persisted offline queues across session-expired reloads (Gap 4), and derive pending counts directly from the persisted queue.
