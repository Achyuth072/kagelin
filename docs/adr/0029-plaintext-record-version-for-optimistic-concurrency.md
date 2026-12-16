# Plaintext monotonic record version for E2EE optimistic concurrency

User-editable **Tasks**, **Habits**, **Projects**, and **Calendar Events** carry
a plaintext, server-owned `version` integer (`INTEGER NOT NULL DEFAULT 1`) in
both Kagelin Cloud (Postgres) and Self-Hosted (SQLite). Single-record user
updates send the last observed version as an **Optimistic concurrency guard**
(`If-Match: "<version>"` on the REST API; `.eq("version", expectedVersion)` on
the Supabase adapter). The server increments `version` on every non-reseal
`UPDATE` and rejects stale writes with a typed `VersionConflictError` (`412
Precondition Failed`), distinct from a missing/deleted row (`404`).

We make five coupled choices that a future reader would otherwise be tempted to
simplify:

1. **Monotonic integer `version`, not existing `updated_at` timestamps.**
   Comparing timestamps across Postgres `timestamptz` (microseconds, `+00:00`),
   JavaScript `Date` (milliseconds, `Z`), and SQLite ISO text invites
   serialization drift and same-millisecond collisions. A server-owned integer
   eliminates clock/format ambiguity, maps cleanly to HTTP `If-Match`, and
   provides the monotonic counter anticipated by
   [ADR 0021](0021-key-rotation-and-row-bound-ciphertext.md) if rollback
   protection is ever bound into ciphertext AAD.
2. **Plaintext metadata outside E2EE AAD, skipped on `x-kagelin-reseal: 1`.**
   The server must evaluate the precondition without decrypting content fields
   ([ADR 0016](0016-zero-knowledge-content-encryption.md)). Keeping `version`
   outside AAD avoids re-encrypting every content column when only structural
   metadata changes, and skipping the increment on `x-kagelin-reseal: 1`
   prevents a key-rotation re-seal pass from triggering spurious version
   conflicts on active devices.
3. **Optional `expectedVersion` on the `DataAdapter` seam, required in user
   mutation hooks.** External calendar reconciliation (`orchestrator.ts`) uses
   its own provider ETag/LWW rules
   ([ADR 0028](0028-caldav-bff-proxy-and-vtodo-sync.md)), and bulk helpers
   update many rows at once. Keeping `expectedVersion` optional on the adapter
   lets external sync writers continue without breaking while still bumping
   `version` server-side so concurrent user edits fail cleanly. During rollout
   from v1.58.x, cached IndexedDB records with `version === undefined` also omit
   the guard until refetched.
4. **Centralized `MutationCache` conflict handling and same-entity version
   rebasing.** Handling `VersionConflictError` (skip retry, invalidate query,
   warn toast) and rebasing remaining paused mutations for the same `(entity,
id)` (`prevVersion → returned.version`) in `QueryProvider`'s `MutationCache`
   prevents a user's own sequential offline edits to the same item from
   self-conflicting on reconnect, and keeps post-reload resumed mutations
   covered even when the originating React hook is no longer mounted.
5. **Single-row sub-actions (`toggleTask`, `archiveProject`) guarded; deletes
   and bulk ops unconditional in Slice 1.** Guarding `toggleTask` and
   `archiveProject` prevents stale toggles or archives from clobbering newer
   edits, while keeping deletes, bulk reorders, `habit_entries`, `labels`, and
   `profiles` out of Slice 1 to keep the first slice bounded.

## Considered options

- **Reuse existing `updated_at` as the precondition token.** Rejected: avoids a
  schema migration, but Postgres/JS/SQLite timestamp precision and formatting
  differences cause false `412` rejections, and two updates in the same
  millisecond silently pass.
- **Bind `version` into E2EE ciphertext AAD immediately.** Rejected: requires
  re-encrypting every encrypted column on any structural-only update (such as
  toggling completion or changing a date), widening the E2EE write path and
  coupling Slice 1 to a new ciphertext format version.
- **Field-level CRDTs / encrypted operation logs.** Rejected: major storage,
  compaction, and sync-protocol rewrite; unnecessary to eliminate silent
  last-write-wins overwrites.
- **Require `If-Match` unconditionally on every server `PATCH` (including
  external sync and warm v1.58 caches).** Rejected: breaks external calendar
  reconciliation (`orchestrator.ts`) and rejects queued edits from pre-v1.59
  IndexedDB caches during upgrade.

## Consequences

- **No silent last-write-wins overwrites on core entities.** Concurrent edits to
  the same Task, Habit, Project, or Calendar Event from two devices now fail
  fast with `VersionConflictError` instead of silently clobbering the winning
  write.
- **Slice 1 still drops the losing edit on conflict.** Until Slice 2 preserves
  rejected writes as visible conflict copies, the losing device refreshes to
  show the winning server version and notifies the user via toast.
- **Two-query conflict disambiguation on Supabase.** Because PostgREST
  `.update(...).eq("version", expected).select().maybeSingle()` returns `null`
  for both stale versions and deleted rows, `SupabaseAdapter` issues one
  lightweight `select("id, version")` lookup only on the 0-row conflict/missing
  path (zero overhead on the happy path).
- **Additive migrations on both backends.** Both `supabase/schema.sql` (+
  Supabase migration) and `src/server/db/migrations/0004_*.sql` add `version
INTEGER NOT NULL DEFAULT 1` to `tasks`, `habits`, `projects`, and
  `calendar_events`, while `BackupData` v2 stays unchanged.
