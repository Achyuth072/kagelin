# CalDAV sync uses an authenticated BFF proxy, Fetch-Patch-Put, and isolated VTODO reconciliation

On-demand two-way CalDAV sync (`VEVENT` and `VTODO`) is available to **Cloud
Registered** and **Self-Hosted** accounts through an authenticated, SSRF-guarded
same-origin BFF proxy, with credentials encrypted server-side (AES-256-GCM) in a
dedicated server-only `caldav_credentials` table and injected into upstream
`Authorization` headers by the proxy. **Web Guest** CalDAV is excluded in web v1
and deferred to future native shells (Capacitor/Tauri), where native HTTP
bypasses CORS and OS keychains hold credentials locally without a Cloud proxy.

We also make four tightly coupled structural choices that a future reader would
otherwise be tempted to "simplify":

1. **Fetch-Patch-Put with an ephemeral IndexedDB cache (skipping `ATTACH` and
   items `>64 KB`), not persisted shadow `raw_ics` blobs.** Editing a synced
   event or task patches only Kagelin's mapped fields onto the ETag-matched
   remote `.ics` (preserving `VALARM`, `X-APPLE-*`, `RRULE`, `RELATED-TO`,
   `ATTENDEE`, `ATTACH`, and `STATUS:CANCELLED`). Items containing `ATTACH` or
   exceeding `64 KB` are never cached — and `ATTACH` is never stripped from a
   write base — so a push never silently drops remote attachments.
2. **Typed `fetch` + `fast-xml-parser` transport replacing `tsdav`.** Removing
   `tsdav` eliminates weak/invalid types (`INFRA-05`), gives direct control over
   `VTODO` `comp-filter`, `If-Match`/`If-None-Match: *`, `sync-collection` →
   `getctag`/`multiget` fallback, and iCloud's missing-`ETag` follow-up
   `HEAD`/`GET`, and shares one isomorphic XML parser between Node discovery and
   browser sync.
3. **`VEVENT` reuses `SyncAdapter` / `orchestrator.ts`; `VTODO` lives in an
   isolated `TaskProjectReconciler` with dedicated `caldav_pending_deletes`
   tombstones.** Each enabled CalDAV task list binds one-to-one to a Kagelin
   **Project**. Storing outbound task delete tombstones in their own table keeps
   deleted or moved tasks from lingering as ghost rows in task lists, Stats,
   reminders, or Backups.
4. **Deterministic `resolveLWW()` on `412 Precondition Failed`, plus v1 scope
   boundaries for `VTODO`.** On `412`, Kagelin re-fetches the latest remote
   `.ics` and runs the existing `resolveLWW()` rule (no interactive conflict
   dialog or `'conflict'` `sync_state`). Remote `VTODO`s with `RRULE` are
   quarantined as read-only (`readonly_recurring`) rather than synthesized into
   a Kagelin **Series**, and Kagelin **Steps** stay local in Bound Projects
   rather than mapping to `RELATED-TO`.

## Considered options

- **Direct browser-to-CalDAV + WebCrypto IndexedDB credentials (including Web
  Guest).** Rejected: iCloud (`caldav.icloud.com`), Fastmail
  (`caldav.fastmail.com`), and stock Nextcloud/Radicale reject cross-origin
  browser `PROPFIND`/`REPORT`/`PUT` requests over CORS, and non-extractable
  WebCrypto keys still let XSS invoke `crypto.subtle.decrypt()`.
- **Unauthenticated Cloud proxy for Web Guest.** Rejected: exposing an
  unauthenticated `PROPFIND`/`REPORT`/`PUT`/`DELETE` proxy creates unacceptable
  open-proxy and SSRF abuse risk on Kagelin Cloud.
- **Content-Key-sealed CalDAV passwords.** Rejected: because CORS forces proxy
  transit anyway, the Cloud proxy still sees the plaintext `Authorization`
  header on every sync; decrypting passwords in the browser exposes reusable
  app passwords to XSS and blocks future Premium background auto-sync.
- **Persisting encrypted shadow `raw_ics` blobs in Postgres/SQLite.** Rejected:
  inflates database storage 5–20×, widens `FIELD_MAP` and `reseal.ts` key
  rotation passes, and expands the locked-app failure surface.
- **Regenerating `.ics` from structured columns.** Rejected: silently deletes
  `VALARM` reminders, `X-APPLE-*` metadata, `ATTENDEE` lists, and `RELATED-TO`
  links on every edit from Kagelin.
- **Overloading `SyncAdapter` for `VTODO` or storing `pending_delete` on
  `tasks`.** Rejected: `SyncAdapter` is hard-typed to time-windowed
  `CalendarEvent` sync (dragging task concepts into Google/Microsoft adapters),
  and row-level task tombstones break cross-Project moves and leak into task
  queries.

## Consequences

- **Proxy compute & abuse bounds on Cloud.** Unlike Google/Outlook (ADR 0001),
  CalDAV traffic flows through Kagelin Cloud's proxy. Cost and abuse are bounded
  by HTTPS-only SSRF guards, strict `calendar_home_url` path-prefix checks,
  `256 KB` request / `5 MB` streaming response caps, `15s` timeouts, per-user
  rate limits, `getctag` short-circuiting, and in-memory `429`/`503` backoff.
  Items whose full `.ics` exceeds `256 KB` are read-only in Kagelin.
- **Explicit E2EE carve-out.** CalDAV-synced items remain encrypted at rest in
  Cloud Postgres, but pass through the Cloud proxy in plaintext in transit and
  live in plaintext at the CalDAV provider (see ADR 0016 amendment).
- **Backup & Restore hygiene.** `caldav_credentials` and
  `caldav_pending_deletes` are excluded from portable Backups, and Restore
  strips remote sync columns so restoring an old Backup cannot overwrite a live
  CalDAV server.
- **Self-Hosted parity & 256 MB budget.** Sync orchestration moves onto
  `DataAdapter` (verified by Cloud + Self-Hosted contract tests), with
  Self-Hosted SQLite writes chunked in `BEGIN IMMEDIATE` transactions and
  collection sync concurrency capped to 2.
