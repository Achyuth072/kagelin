# Registered content is encrypted so Kagelin cannot read it; its metadata is not

A Registered user's **content** — task and habit names, notes, event titles,
locations, project and label names — is encrypted on the device before it
reaches Supabase, under a key Kagelin never holds. The **shape** of that content
is deliberately left readable: dates, priorities, durations, completion state,
recurrence. Kagelin can therefore tell you have four things due Tuesday
afternoon, and cannot tell what any of them are.

This closes the five threats that actually end a product — a stolen database
dump or R2 backup, a leaked service-role key, a mistaken RLS policy, a breach at
Supabase, and legal compulsion — by making all of them return ciphertext. It
does not close XSS, and is not intended to: see
`0017-libsodium-wrapped-master-key.md` for where that boundary sits.

## This is not the "registered but local-only" mode rejected in ADR 0015

The distinction is easy to lose and worth stating plainly. ADR 0015 rejected an
account whose content **never leaves the device**, partly because "with no rows
in Postgres nothing is ever scheduled" — reminders are a database trigger on
`tasks` feeding `notification_queue`, so a local-only account would have a
Reminders UI that does nothing.

Encryption is the opposite arrangement. The rows **are** in Postgres. Only the
text is opaque; `due_date` and `do_date` are ordinary readable columns, so the
trigger fires exactly as it always did. What changes is that the trigger stores
the encrypted title instead of interpolating the plaintext one, and the service
worker decrypts it before display. ADR 0015's rejection stands untouched.

## Considered options

- **Encrypted at rest with Kagelin-held keys** (what Todoist, TickTick, Notion
  and every mainstream competitor do). Rejected: it defends against a stolen
  backup and nothing else, and specifically does not stop the operator reading
  everything — which was the actual motivating complaint. Shipping it under the
  banner "user data encryption" would claim a property we hadn't built.
- **Break-glass — encrypted, with a logged, deliberate operator decryption
  path.** Rejected as the same cryptography with process on top: the guarantee
  that can honestly be advertised is identical to the option above.
- **Encrypting metadata too.** Rejected: it destroys every filter and sort the
  app has, all of which run on dates, priority, project and completion, and it
  turns a shippable feature into a research project. Lunatask — the closest
  comparable product, E2EE tasks _and_ habits — draws the line in exactly the
  same place.
- **Opt-in rather than universal.** Rejected: opt-in privacy features see
  single-digit adoption, so a breach still exposes nearly everyone and the claim
  cannot honestly be made. Universal for new accounts; the existing invite
  cohort is migrated in a forced client-side pass while it is still small.

## Consequences

- **Server-side features that need the words are permanently foreclosed** —
  search, semantic dedupe, summarisation, auto-tagging, anything Kagelin-operated
  reading task text. Structural server logic is unaffected, and _client-side_ AI
  (in-browser models, local Ollama, bring-your-own-key) remains entirely
  possible. This was accepted deliberately, not overlooked.
- **Reminders keep working, but render on the device.** Both notification
  triggers — the one on `tasks` and the one on `user_timer_state` — and the
  briefing job compose payloads they cannot read; the service worker decrypts
  before display. Where the key is unavailable — a fresh device, or a **Locked**
  app — notifications degrade to naming a count rather than an item. A PWA cannot
  schedule notifications locally (the Notification Triggers API was cancelled),
  so server push is not optional here.
- **Forgetting both the passphrase and the recovery code destroys the data**,
  and Kagelin cannot help. This is what the guarantee means.
- **Support becomes consensual.** Users can still hand over data, logs or an
  export; Kagelin can no longer take it. Scrubbed error reporting keeps stack
  traces and loses content, which historically would still have caught our real
  bugs.
- **Identity is never covered.** `auth.users` is Supabase-managed, so Kagelin
  always knows who its users are and how often they appear. Any copy claiming
  otherwise is false.
- **Anything holding content is in scope, including the non-obvious.** The raw
  uhabits import blob, the calendar `metadata` JSONB, and free-text error columns
  each defeat the scheme on their own if missed.
- **Google-, Outlook-, and CalDAV-synced items remain plaintext at the
  provider.** For CalDAV on Kagelin Cloud, items also traverse Kagelin's BFF
  proxy in plaintext during on-demand sync (see the amendment below and ADR
  0028). The zero-knowledge guarantee covers Kagelin's stored rows, and the
  wording must say so.

## Amended — how "scrubbed, not encrypted" is enforced

`external_calendars.sync_error` and `notification_queue.error_message` stay
readable so an operator can triage a failed sync or a failed push. They are
therefore only ever written with a hardcoded literal, or with the output of
`describeError()` (`src/lib/errors/describeError.ts`, mirrored for Deno in
`supabase/functions/_shared/errors.ts`).

`describeError()` builds its result from a fixed vocabulary — error class name,
an opaque SQLSTATE or provider code, an HTTP status — and **discards
`.message`**. Filtering the message was rejected: Postgres constraint
violations and push/provider responses echo the rejected row or payload back
inside it, and no regex can be trusted to catch every shape of that. The
richer message still reaches the local console and the (scrubbed) error
reporter; it must not reach a column.

## Amended — what a queued notification may name

A `notification_queue.payload` carries generic copy in `body` plus, when the
producer has a ciphertext to hand, `encrypted: { template, ciphertext }` — a
body template with a `{}` placeholder and the item's stored ciphertext,
untouched. `displayNotification()` (`src/lib/notifications.ts`, the single
display seam the service worker already funnels through for iOS tag handling)
substitutes the decrypted text, and falls back to `body` when there is no key
or the ciphertext does not decrypt. A notification is always shown: on iOS a
push that displays nothing costs the subscription.

Two producers deliberately name no item at all, rather than pass a ciphertext
through:

- The **timer_end** chain is projected from `user_timer_state`, which holds no
  content. Reading `tasks.content` from that trigger — as it used to — put a
  task's text into a queue row a write to `user_timer_state` produced, which is
  exactly the leak nobody looks for. The body is generic; `data.taskId` still
  carries the deep link.
- The **morning briefing** Edge Function counts rows and selects `id`. It has no
  key, and a count needs no plaintext.

## Amended — what leaves in a crash report

`sentry.shared.ts` runs every outgoing payload through
`scrubEvent()`/`scrubBreadcrumb()` (`src/lib/errors/scrubEvent.ts`) via
`beforeSend`, `beforeSendTransaction` and `beforeBreadcrumb`. Kept: stack
traces with file and line, error type, release, platform, breadcrumb category
and level, span timings. Dropped: exception and breadcrumb messages, `extra`,
`contexts.state`, stack-frame locals, request bodies, headers and cookies, and
everything but `id` on the user.

Two deliberate choices:

- **Messages are redacted unless exactly allowlisted.** A message is where a
  provider echoes the rejected payload, so the default stays redact. This
  originally dropped every message wholesale, on the reasoning that error type
  plus stack was all diagnosis had ever needed. A later push-notification bug
  disproved that: the type was `TypeError` and the stack pointed at `fetch`,
  but distinguishing a dropped connection from a server rejection needed the
  word `Failed to fetch`, and recovering it cost three diagnosis round trips.
  `SAFE_EXCEPTION_MESSAGES` now holds a small set of content-free strings —
  browser fetch and service-worker wordings — matched by **exact equality**,
  never substring or regex, so `NetworkError: saving habit 'Buy milk'` still
  redacts. The failure mode stays closed: an unlisted message is redacted.
  Messages our own code throws are allowlisted via shared constants
  (`src/lib/errors/serviceWorkerErrors.ts`) so rewording one cannot silently
  reopen or close the hole.
- **URLs are cut at `?`.** Supabase REST puts filter values in the query string
  (`?title=eq.Buy+milk`), so a breadcrumb URL or an `http.client` span
  description is content unless truncated. Breadcrumb and span `data` is
  allowlisted for the same reason.

The scrubber is written against a structural event shape rather than the
vendor's types, so moving to a self-hosted SDK-compatible backend stays a DSN
change.

## Amended — no `char_length` checks on encrypted columns

Encrypted columns carry no DB-level `char_length` ceiling, enforced by
`tests/unit/lib/supabase/encryptedColumnConstraints.test.ts` asserting that
none exists. This looked like dropped defense-in-depth to a later review pass
— it is deliberate: a length check on ciphertext bounds base64-encoded,
nonce-and-tag-inflated bytes, not the plaintext a user typed, so it stops
being a meaningful input-size limit the moment the column starts holding
envelopes instead of text. Any ceiling worth enforcing belongs at the
application layer, against the plaintext, before encryption — not at the
column.

## Amended — wrapped client throws on a missing content key

`wrapSupabaseClient()` (`src/lib/supabase/wrapClient.ts`) rejects the write or
read, rather than resolving `{data, error}` like Postgrest, when a row needs
encryption or decryption and the master key isn't loaded (locked, or not yet
unlocked on this device). This is the one contract every call site is expected
to agree with:

- The rejection is a real `Error` carrying
  `{ code: "content_key_unavailable" }`; call sites detect it with
  `isContentKeyUnavailableError()` from the same module rather than matching
  on `.message` (which is human-facing and not a stable identifier).
- Callers must let it propagate — not swallow it behind a resolve-shape
  `if (error)` check, which a thrown rejection bypasses anyway since the
  `const { data, error } = await …` assignment itself throws first. A mutation
  wrapped in `useMutation` reaches `onError` normally; a fire-and-forget call
  needs its own `try`/`catch` like any other rejecting promise.
- `handleMutationError()` (`src/lib/utils/mutation-error.ts`) and
  `describeSyncError()` (`src/lib/sync/orchestrator.ts`) both special-case this
  code to show "unlock the app" copy instead of the generic error message.

Regular Postgrest failures keep resolving `{data, error}` as before; only the
locked-key case throws, since it can't produce a payload to resolve with.

Auditing every wrapped-client call site against this contract found one real
gap: `useCalendarEventMutations.ts`'s three mutations had no `onError` at
all, unlike every other domain's mutation hooks — a locked-key write there
failed silently instead of surfacing the same toast task/habit/project
mutations get. Fixed by wiring `handleMutationError()` into their `onError`,
matching the existing pattern. `focus_logs` and `user_timer_state` writes
(`src/lib/mutations/focus.ts`) aren't in `FIELD_MAP` (`src/lib/supabase/fieldMap.ts`),
so they never hit this throw path and needed no changes.

## Amended — CalDAV proxy transit and provider-storage carve-out

CalDAV-synced events (`VEVENT`) and tasks (`VTODO`) are still encrypted at rest
in Cloud Postgres under the user's Content Key, using the same `FIELD_MAP`
sealing as every other event or task. However, because browsers cannot reach
most CalDAV servers directly over CORS, Kagelin Cloud proxies CalDAV HTTP
requests on demand (ADR 0028).

Consequently, CalDAV-synced items are **not** zero-knowledge in transit through
Kagelin Cloud's proxy and are stored in plaintext at the external CalDAV
provider. The Cloud CalDAV connect flow must disclose both facts before the user
connects a server, and the proxy must never log ICS bodies, headers, or
credentials. CalDAV credentials themselves live in a server-only table encrypted
with a server key (matching `calendar_oauth_tokens`), not under the browser-only
Content Key.
