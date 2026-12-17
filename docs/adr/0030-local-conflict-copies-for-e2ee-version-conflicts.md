# Local-only conflict copies for E2EE version conflicts

When a guarded single-record update (`updateTask`, `toggleTask`, `updateHabit`,
`updateProject`, `archiveProject`, `updateCalendarEvent`) fails with a **Version
conflict** (`412 VersionConflictError`), the losing device preserves the
rejected edit locally as a **Conflict copy** in a dedicated IndexedDB store
instead of creating a duplicate row on the server. Multiple `412` rejections
targeting the same `(entityType, entityId)` coalesce into one Conflict copy. The
user resolves unresolved Conflict copies from a single review dialog (**Apply
mine**, **Copy text**, or **Discard**).

We make four coupled choices that a future reader would otherwise be tempted to
simplify:

1. **Local-only IndexedDB Conflict copies, not auto-cloned server rows.**
   Automatically inserting `"Item (conflict copy)"` rows on the server breaks
   down under E2EE and multi-entity productivity data: partial `PATCH` payloads
   (such as changing only a due date, priority, or completion toggle) cannot
   reconstruct a full record reliably after a reload, and cloning Habits,
   Projects, or Calendar Events on the server would fire duplicate push
   reminders and propagate duplicate `VEVENT`/`VTODO` items to connected
   Google/Microsoft/CalDAV calendars. Storing rejected edits locally avoids
   server schema migrations, works identically across Kagelin Cloud (E2EE) and
   Self-Hosted, and keeps the user's live lists clean.
2. **Separate IndexedDB store, unified `purgeDeviceContent()` lifecycle.**
   Conflict copies live in their own IndexedDB key (outside
   `REACT_QUERY_OFFLINE_CACHE`) so TanStack Query cache persistence and
   invalidation cannot overwrite them. Because Conflict copies contain decrypted
   user content, `purgeDeviceContent()` clears them alongside `keyStore` and the
   persisted query cache on Lock, Sign-out, Account switch, and Stale-device key
   retirement, with the same 7-day retention window.
3. **Coalesced per `(entityType, entityId)` with explicit resolution.**
   Back-to-back queued offline edits to the same record that both hit `412`
   merge their losing fields in replay order into one Conflict copy so the user
   resolves one consolidated diff per record. Conflict copies are never silently
   auto-dismissed by subsequent manual edits, ensuring the user can still
   recover losing text before discarding.
4. **Apply mine, Copy text, and Discard — no automatic server duplication.**
   **Apply mine** replays the losing patch against the latest server `version`
   (routing `toggleTask` through `taskMutations.toggle` so recurring tasks spawn
   their next occurrence, and disabled while offline). If the server record was
   deleted remotely (`404`), **Apply mine** is disabled while **Copy text** and
   **Discard** remain available.

## Considered options

- **Auto-create cloned server rows (`"Title (conflict copy)"`).** Rejected:
  cannot reconstruct full records from partial offline patches after reload,
  creates noisy duplicate Projects/Habits/Events, and triggers duplicate
  reminders and external calendar sync pushes.
- **Server-side conflict table (`record_conflicts`).** Rejected: requires new
  migrations, RLS policies, E2EE wrapping, and cleanup jobs across Postgres and
  SQLite without solving partial-patch merging, while adding cross-device
  complexity before local conflict recovery exists.
- **Interactive per-field merge editor in Slice 2A.** Rejected: higher UI
  complexity for a rare edge case; field-by-field diffing plus **Apply mine**,
  **Copy text**, and **Discard** recovers 100% of losing user work with a much
  smaller surface area.
- **Survive manual Lock in IndexedDB.** Rejected: violates the **Locked**
  privacy guarantee in `CONTEXT.md` by leaving decrypted content fields
  readable in browser storage while the device is locked.

## Consequences

- **Zero silent data loss on `412` without server-side diffing.** Rejected
  writes remain inspectable and recoverable even after a page reload, under both
  Cloud E2EE and Self-Hosted.
- **Device-local scope.** Unresolved Conflict copies exist only on the losing
  device and are cleared on Lock, Sign-out, or after 7 days; resolving them
  before locking or signing out is the user's responsibility.
- **No schema migrations required.** Slice 2A ships entirely on the client over
  the `version` / `If-Match` contract introduced in
  [ADR 0029](0029-plaintext-record-version-for-optimistic-concurrency.md).
