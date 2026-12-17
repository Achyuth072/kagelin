# Plaintext scheduling metadata for Postponement and Day Parts

`tasks` carries three scheduling metadata columns — `postpone_count INTEGER NOT
NULL DEFAULT 0`, `original_do_date DATE` (`"yyyy-MM-dd"` `TEXT` in SQLite and
Backup), and `day_part TEXT CHECK (day_part IN ('morning', 'afternoon',
'evening'))` — as **plaintext structural metadata** outside E2EE `FIELD_MAP`
and ciphertext AAD, extending
[ADR 0016](0016-zero-knowledge-content-encryption.md) and
[ADR 0029](0029-plaintext-record-version-for-optimistic-concurrency.md).

We make three coupled choices:

1. **Plaintext structural metadata, zero new free-text prose columns.**
   `postpone_count`, `original_do_date`, and `day_part` are scheduling metadata
   of the same class as `do_date`, `due_date`, `is_evening`, and `priority`.
   Keeping them outside `FIELD_MAP` requires no ciphertext format bump, no
   key-rotation re-seal changes, and no `<ReadableText>` rendering changes.
   User-authored prose (such as breaking a postponed Task into a concrete
   first **Step**, or capturing **Log a Win**) reuses existing encrypted
   `tasks.content`. Free-text "postponement reason" or "shutdown journal"
   columns are deliberately excluded.
2. **Forward-only `postpone_count` semantics.**
   `postpone_count` increments only when an existing `do_date` moves forward to
   a later calendar day (including rolling an expired `do_date` forward during
   **Close the Day**), stamping `original_do_date` once on the first forward
   move. First-time scheduling, moving earlier, same-day time or **Day Part**
   changes, and toast undo do not increment the counter.
3. **Backward-compatible `day_part` migration alongside `is_evening`.**
   Existing `is_evening = true` rows backfill to `day_part = 'evening'`, and
   writes keep `is_evening` synchronized (`day_part === 'evening'`) so older
   Backups and clients remain compatible. **Defer → Evening** sets
   `day_part = 'evening'` on a date-only `do_date` instead of stamping a
   synthetic `18:00` time, separating list rhythm from calendar **Timeblocks**.

## Considered options

- **Add encrypted free-text "postpone reason" and "daily reflection" columns.**
  Rejected: expands scope into `FIELD_MAP`, row-bound ciphertext AAD,
  re-seal flows, and conflict-copy prose diffs for low incremental value when
  creating a first **Step** or logging a Win already captures actionable text
  under existing `tasks.content` encryption.
- **Drop `is_evening` immediately in favor of `day_part`.**
  Rejected: breaks round-trip import of existing v2 Backups and requires
  simultaneous rewrites across 22 files in one risky migration.
- **Store `postpone_count` only in local `uiStore` / IndexedDB.**
  Rejected: loses postponement memory across devices and browsers, making the
  3-Strike reflection unreliable for multi-device users.

## Consequences

- **Zero E2EE blast radius.** Cloud E2EE, Self-Hosted SQLite (plaintext or
  encrypted), and Guest stores share identical additive migrations and optional
  Backup fields with safe defaults (`0` / `null`).
- **Consistent server-side optimistic concurrency.** Updates to `day_part` and
  `postpone_count` flow through existing single-record versioned mutations
  ([ADR 0029](0029-plaintext-record-version-for-optimistic-concurrency.md)).
- **Deferred prose features remain cleanly additive later.** If free-text daily
  reflections are ever added, they can be designed as their own encrypted entity
  without migrating existing scheduling metadata.
