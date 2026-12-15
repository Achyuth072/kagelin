# Client-side calendar sync with token-in-memory

Google/Outlook calendar sync runs in the browser. Adapters call provider APIs
directly with a short-lived access token held in memory only. A separate OAuth
consent flow stores the refresh token server-side (encrypted AES-256-GCM); our
token endpoint (`/api/calendar/token`) decrypts and mints access tokens on demand.
Refresh token never touches the browser.

This keeps on-demand sync free — users spend their provider API quota, not ours.
That's the whole point of offering Google/Outlook to free users (background
auto-sync is the paid tier). Also avoids rewriting the existing adapters.

## Considered options

- **BFF token proxy** — token stays server-side; browser calls our endpoint.
  Rejected: every API call flows through our compute, killing the free-tier premise.
- **Server-side sync** — adapters in an edge function. Rejected: same compute cost,
  plus rewrite, and it adopts paid-tier economics before paid tier exists.

## Consequences

- Access token lives in browser memory for ~1h. Bounded by expiry, never persisted;
  XSS on a logged-in session can already hit our DB, so this is incremental risk.
  Compensate with CSP (Phase 61).
- Google/Outlook require login (OAuth needs server-anchored refresh token identity).
  Guests keep CalDAV with client credentials. Technical boundary, not paywall.

## Amended — CalDAV restored via BFF proxy for Cloud Registered and Self-Hosted (Web Guest deferred)

CalDAV is no longer deferred for **Cloud Registered** or **Self-Hosted** users,
but it does **not** follow the direct browser-to-provider model of this ADR:
iCloud, Fastmail, and stock Nextcloud/Radicale reject cross-origin browser
CalDAV requests over CORS, and raw CalDAV app passwords cannot safely live in
browser storage. CalDAV therefore runs through an authenticated, SSRF-guarded
same-origin BFF proxy with server-side encrypted credentials, while **Web Guest**
CalDAV remains deferred to future native shells (Capacitor/Tauri). See
`docs/adr/0028-caldav-bff-proxy-and-vtodo-sync.md` for the full CalDAV trade-offs
and Cloud proxy cost bounds.

The rest of this ADR — client-side adapters, token-in-memory, refresh token
server-side — is unaffected and still current for Google/Outlook.

## Amended — synced events are encrypted at Kagelin, plaintext at the provider

Event titles, descriptions, locations, categories and the `metadata` JSONB are
now encrypted before they reach Supabase (ADR 0016). Sync is unaffected: the
adapters run in the browser behind the encrypting client, so they read and write
plaintext, and only Kagelin's own storage sees ciphertext. Times, the all-day
flag, colour, recurrence rule and the provider-side identifiers (`remote_id`,
`etag`, `ics_uid`, `sync_token`) stay readable — every calendar view and the
sync merge itself depend on them.

The guarantee is therefore about Kagelin's storage only. Items pulled from or
pushed to Google, Outlook, or CalDAV are stored in plaintext **at that provider**,
under that provider's terms, and CalDAV items also traverse Kagelin's proxy in
transit (ADR 0028). User-facing copy must not imply otherwise.
