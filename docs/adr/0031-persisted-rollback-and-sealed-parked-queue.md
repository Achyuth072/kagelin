# Persisted rollback descriptors and content-key-sealed parked queue

Offline mutations registered in `QueryProvider` persist a compact, serializable
`RollbackDescriptor` inside each mutation's `state.context` (dehydrated
atomically by TanStack Query into `REACT_QUERY_OFFLINE_CACHE`) and revert
failed writes centrally in `MutationCache.onError`, replacing whole-list
in-memory hook closures. Separately, when a reload discovers a passively
expired session (`getSession() === null` without explicit sign-out or lock)
while paused offline mutations exist, the device extracts those paused
mutations into an account-scoped **Parked queue** (`kanso_parked_mutations`,
7-day TTL) — sealed with the current **content key** on Kagelin Cloud before
`purgeDeviceContent()` clears `keyStore`, cached reads, conflict copies, and
notifications — and replays them once the same user signs back in and unlocks.

We make four coupled choices that a future reader would otherwise be tempted to
simplify:

1. **Compact `RollbackDescriptor` in `mutation.state.context`, not a separate
   IndexedDB store or whole-list snapshots.**
   TanStack Query's `dehydrateMutation()` already persists `mutation.state`
   (including `state.context`) atomically alongside each paused mutation.
   Replacing full-list cache snapshots with minimal inverse/pre-edit field
   descriptors (pre-edit fields for updates/toggles/archives, `_clientId` for
   creates, deleted row(s) for deletes, prior order pairs for reorders) keeps
   IndexedDB small, survives page reloads with zero secondary store
   synchronization, and eliminates the multi-mutation clobber bug where rolling
   back one failed edit overwrites a sibling mutation that already succeeded.
2. **Centralized rollback and error handling in `MutationCache.onError`.**
   React hook `onError` closures do not survive a page reload. Moving rollback
   execution (including `useCalendarStore` parity for calendar events) and
   `handleMutationError` into `MutationCache.onError` for all 17 optimistic
   resumable mutations guarantees identical deterministic behavior in-session
   and post-reload without duplicate error toasts.
3. **Content-key-sealed Parked queue on Kagelin Cloud, user-tagged Parked queue
   on Self-Hosted.**
   On passive session expiry offline, `keyStore` still holds the user's
   **content key** until `purgeDeviceContent()` runs. Sealing the paused
   mutations with `libsodium` AEAD (`xchacha20poly1305-v2` with domain-separated
   `userId` AAD binding) under that current key before purging `keyStore` and
   `REACT_QUERY_OFFLINE_CACHE` preserves the zero-plaintext-on-disk guarantee
   while signed out on Cloud E2EE, while still protecting offline work across
   expired-session reloads. On Self-Hosted (no E2EE content key), the parked
   queue is stored tagged with `userId` alongside an explicit Discard action on
   the sign-in screen.
4. **Strict privacy boundaries: explicit purge always wins, rotated keys discard.**
   `purgeDeviceContent(queryClient)` wipes `kanso_parked_mutations` by default
   so explicit Sign-out, Lock, Auto-lock, Stale-device key retirement, and
   account switches never leave parked edits behind. Only the single-flight
   passive-expiry path passes `{ preserveParkedQueue: true }`. On Cloud E2EE,
   restoring a parked queue waits for `EncryptionGate` to reach `"unlocked"` and
   requires `sealedKeyId === currentKeyId`; if a **Rotation** occurred while
   signed out, the parked queue is discarded with a warning toast in line with
   **Stale device** semantics.

## Considered options

- **Keep whole-list snapshots in React hook closures and add a separate
  `kanso_rollback_patches` IDB store for post-reload failures.** Rejected:
  creates two diverging rollback codepaths (in-session vs. post-reload), adds
  lifecycle/GC synchronization against `REACT_QUERY_OFFLINE_CACHE`, and retains
  the sibling-clobber bug on full-list snapshot restores.
- **Defer `purgeDeviceContent()` whenever paused mutations exist.** Rejected:
  leaves the full decrypted read cache and `keyStore` on disk while signed out,
  violating shared-device privacy guarantees.
- **Store the parked queue in plaintext IndexedDB on Cloud E2EE.** Rejected:
  leaks decrypted user edits on disk after session expiry on shared devices when
  the content key is already available to seal them before purge.
- **Allow unsealing a parked queue with a retired key after a Rotation.**
  Rejected: contradicts `CONTEXT.md` (**Rotation** / **Stale device** discards
  unsynced changes sealed under a retired key).

## Consequences

- **Deterministic post-reload rollback across all 17 resumable optimistic
  mutations.** Rejected writes revert only their own fields (and
  `useCalendarStore` for calendar events) and report errors even when the
  originating hook is unmounted.
- **Zero silent loss on passive session expiry without compromising Cloud E2EE
  privacy.** Cached reads, conflict copies, notifications, and `keyStore` are
  still purged immediately; only the sealed (Cloud) or user-tagged
  (Self-Hosted) parked queue awaits same-account re-authentication (or explicit
  Discard / 7-day expiry).
- **No server schema migrations required.** Both Gap 1 and Gap 4 close entirely
  on the client.
