# Sync & Offline: Limits and Known Gaps

Kagelin is **offline-first** for single-device continuity and **zero-knowledge** for encrypted cloud content. This page documents candidly what is in place today, what not to rely on yet, and what is planned.

## At a Glance

| Area                            | Current Behavior                                                                                                              | Limit / Caveat                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Guest Mode**                  | Local-only in `localStorage` (`kanso_guest_data_v11`)                                                                         | No multi-device sync; export or WebDAV backup only                        |
| **Offline Reads & Queue**       | IndexedDB cache + persisted `MutationCache` (7-day retention)                                                                 | Scoped replay on reconnect; **post-reload rollback is not deterministic** |
| **Cloud E2EE Writes**           | Client-side `libsodium` encryption on content fields                                                                          | **Last-write-wins** on multi-device conflicts; no field-level merge       |
| **Push Notification Actions**   | Direct API write from service worker ([ADR 0020](adr/0020-reminder-actions-write-through-api-route-without-offline-queue.md)) | **Not queued offline**; shows a failure notification instead              |
| **CalDAV (`VEVENT` / `VTODO`)** | ETag (`If-Match`) + `412` detection                                                                                           | LWW reconciliation; plaintext at the CalDAV provider                      |
| **WebDAV**                      | Snapshot upload ([ADR 0015](adr/0015-webdav-is-backup-not-sync.md))                                                           | **Backup, not sync**; each upload replaces the previous file              |

## What Is in Place Today

- **Guest Mode (`networkMode: "always"`):** Runs without an account (`?start=guest`) directly against `localStorage` (`mockStore`). Nothing leaves the browser unless you export a backup or configure WebDAV.
- **Offline Cache & Persisted Mutation Queue (`QueryProvider`):** Authenticated sessions use TanStack Query's `PersistQueryClientProvider` backed by IndexedDB (`idb-keyval` under `REACT_QUERY_OFFLINE_CACHE`, 7-day `maxAge` and `gcTime`).
  - **Queries** use `networkMode: "offlineFirst"` (`staleTime: 5 min`, `retry: 2`), so cached tasks, habits, projects, and calendar events remain readable offline.
  - **Mutations** use `networkMode: "online"`, pausing in the `MutationCache` when offline and persisting to IndexedDB (`retry: 1`, skipping `CONTENT_KEY_UNAVAILABLE_CODE`).
  - **7-day retention applies to both queries and queued mutations:** `PersistQueryClientProvider` uses a single 7-day `maxAge` for the persisted IndexedDB payload, so a persisted offline mutation queue older than 7 days is dropped at restore.
  - **Scoped Sequential Replay:** Mutations for `tasks`, `habits`, and `calendar-events` are registered with per-entity `scope` IDs (`projects` and `logFocusSession` are unscoped) so queued writes replay in order on reconnect via `resumePausedMutations()`.
  - **Pending Counter:** The sidebar displays `Offline · N queued`, counted from pending/paused entries in the `MutationCache`.
- **Zero-Knowledge E2EE Write Path (`wrapSupabaseClient`):** For E2EE-enabled cloud accounts, `libsodium` encrypts content fields (`tasks.content`/`description`, `habits.name`/`description`/`question`, `projects.name`, `labels.name`, `calendar_events.title`/`description`/`location`/`category`/`metadata`, `habit_entries.notes`, `external_calendars.name`/`username`, `habit_imports.raw`/`file_name`) on the client before any `.from(...)` write leaves the browser. Structural metadata (dates, priorities, completion state, IDs) stays readable for filtering, sorting, and server-scheduled reminders.
  - If the device is **Locked** or the content key is retired (`content_key_retired`), writes fail immediately (`retry` skips `CONTENT_KEY_UNAVAILABLE_CODE`) without sending plaintext or stale-key ciphertext.

## What Not to Rely On Today (Known Gaps)

### 1. Post-reload offline rollback behavior

Optimistic UI updates capture pre-edit cache snapshots inside each React hook's `onMutate` closure (`useTaskMutations`, `useHabitMutations`, `useCalendarEventMutations`, `useProjectMutations`) and pass them to `onError` via in-memory `context`.

- Those snapshots live **in memory only**, not inside the persisted IndexedDB mutation payload.
- If you edit items offline, **reload or close and reopen the app**, and a resumed mutation is then rejected by the server on reconnect (for example, a validation or auth error), there is no persisted pre-edit snapshot or inverse edit to deterministically revert the local cache.
- **Symptom:** After a reload, the rejected edit stays visible on screen with no error and no way to retry until a subsequent query refetch overwrites it.
- **Retry & duplicate-create behavior:** Mutations retry once (`failureCount < 1`). `createTask`, `createTasks`, `createHabit`, and `createCalendarEvent` attach a client-generated `_clientId` UUID in `onMutate` and reuse it as the row `id`, so a retry cannot insert a duplicate if the first request landed and only the response was lost (Postgres rejects the primary-key conflict on `.insert(...)`, surfacing an error instead of inserting a second row). `createProject` is an exception: `projectMutations.create` generates `crypto.randomUUID()` inside `mutationFn`, so a retried project create can insert a duplicate.

### 2. Multi-device conflicts under E2EE (last-write-wins)

Standard user writes (`supabaseAdapter` `.update(...).eq("id", id)` and `restApiAdapter` `PATCH`) do not send a per-record `version` or `if-match` precondition. Because content fields are end-to-end encrypted per row on the client, the server cannot inspect or merge field-level diffs.

- If two devices edit the same task, habit, project, or event while offline or concurrently, **whichever write reaches the server last silently overwrites the other's row (last-write-wins)**.
- There is no conflict detection, merge UI, or conflict copy today. _(By contrast, CalDAV sync uses `If-Match` ETags and `412` recovery, though its conflict policy is also LWW.)_

### 3. Service worker notification actions are not queued

Tapping **Done** or **Skip** on a Habit push notification writes directly to an API route from the service worker without an offline queue ([ADR 0020](adr/0020-reminder-actions-write-through-api-route-without-offline-queue.md)). If the device is offline or the session is expired, the action is dropped and the service worker replaces the notification with a failure notice so you can redo it in-app.

### 4. Signed-out reloads purge the local cache

After IndexedDB hydration completes, if no active session (or Guest Mode flag) is present, `purgeDeviceContent` clears the persisted query and mutation cache so encrypted or user data is not retained on shared devices.

- **Interaction with offline queues (Gap 1):** If your session expires while writes are queued offline, the next reload sees no active session and purges the persisted `MutationCache` before `resumePausedMutations()` ever runs—so the queued writes are silently deleted rather than replayed or reported.

## What Is Planned

1. **Per-record `version` / `if-match` guard (first slice):** Add a plaintext `version` (or `updated_at`) precondition on updates so the server rejects stale writes without reading ciphertext, preventing silent last-write-wins overwrites.
2. **Conflict copies & persisted queue as source of truth:** Preserve rejected losing writes as visible conflict copies instead of dropping them, and store inverse edits or pre-edit field values per queued mutation in IndexedDB so post-reload rollbacks are deterministic and pending counts derive directly from the persisted queue.
