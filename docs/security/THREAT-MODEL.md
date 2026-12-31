# Kagelin Security Architecture & Threat Model

Kagelin protects user data differently depending on where it runs:

- **Cloud (Supabase):** Zero-knowledge content encryption (`libsodium` E2EE) on top of Postgres RLS.
- **Self-Hosted (Docker):** Single-user, single-writer SQLite in Node.js 24. Plaintext DB by default ([ADR 0027](../adr/0027-self-hosted-plaintext-default-encryption.md)) — rely on host disk encryption.
- **Guest (Browser):** Local-only storage (`localStorage` / IndexedDB), unencrypted.

Every claim below matches the current codebase. Open gaps are listed explicitly in [Known Hardening Gaps](#5-known-hardening-gaps).

---

## 1. Deployment Modes & Trust Boundaries

| Mode            | Storage                     | Encryption at Rest                                                                   | Push / Reminders                      | External Sync                              |
| :-------------- | :-------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------ | :----------------------------------------- |
| **Cloud**       | Postgres + RLS              | Client-side E2EE (`xchacha20poly1305-v2`) for `FIELD_MAP` columns                    | Encrypted payload; decrypted in SW    | CalDAV BFF proxy + `AES-256-GCM` secrets   |
| **Self-Hosted** | SQLite (`/data/kagelin.db`) | Plaintext DB by default; `push_targets.auth_token` uses `AES-256-GCM` + `userId` AAD | Server scheduler (Web Push / webhook) | CalDAV BFF proxy + encrypted vault         |
| **Guest**       | Browser storage / IDB       | None (unencrypted browser storage)                                                   | Disabled                              | WebDAV backup proxy only (no CalDAV/OAuth) |

**Trust assumptions:**

- In **Cloud mode**, the server is untrusted for _content_ but trusted to enforce auth/RLS and serve unmodified client JS. While Cloud SSR enforces per-request CSP nonces (`'strict-dynamic'` + `'wasm-unsafe-eval'`), Trusted Types enforcement is deferred post-1.0 _(Gap #1)_ and the device master key is stored unwrapped in IndexedDB _(Gap #3)_, so any DOM XSS in Cloud mode can still read the raw master key directly.
- In **Self-Hosted mode**, the host operator and filesystem are trusted.
- **Third-party CalDAV** (RFC 4791/5545) requires plaintext iCalendar fields; treat external CalDAV servers as trusted interop bridges, not zero-knowledge storage.

---

## 2. Cloud E2EE Specification

All client-side cryptography uses `libsodium` ([ADR 0016](../adr/0016-zero-knowledge-content-encryption.md), [ADR 0017](../adr/0017-libsodium-wrapped-master-key.md), [ADR 0021](../adr/0021-key-rotation-and-row-bound-ciphertext.md)).

| Layer            | Algorithm / Format                                       | Details                                                                                   | Source                                      |
| :--------------- | :------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :------------------------------------------ |
| Passphrase KDF   | Argon2id (`crypto_pwhash_ALG_ARGON2ID13`)                | NFKC-normalized, `m = 64 MiB`, `t = 3`, `p = 1`, random salt (params stored for upgrades) | `src/lib/crypto/masterKey.ts`               |
| Content cipher   | `XChaCha20-Poly1305-IETF` (`xchacha20poly1305-v2`)       | Fresh 24-byte random nonce per field write                                                | `src/lib/crypto/envelope.ts`                |
| Row-bound AAD    | Length-prefixed `(scheme, userId, table, column, rowId)` | Blocks ciphertext transplantation across rows, columns, or accounts                       | `src/lib/crypto/envelope.ts`                |
| Key wrapping     | `XChaCha20-Poly1305-IETF` (`xchacha20poly1305-v1`)       | Unbound wrapper for passphrase & recovery envelopes _(see Gap #4)_                        | `src/lib/crypto/masterKey.ts`               |
| Recovery code    | 20 random bytes, Crockford base32                        | Formatted in 4-char groups; excludes `I/L/O/U` (normalizes `O→0`, `I/L→1` on input)       | `src/lib/crypto/masterKey.ts`               |
| Rotation proof   | `SHA-256(KDF(masterKey, "rotation"))`                    | Proves key possession to server without disclosing the master key                         | `src/lib/crypto/masterKey.ts`               |
| Server secrets   | `AES-256-GCM`, 12-byte random IV                         | OAuth refresh tokens & Cloud CalDAV credentials                                           | `src/lib/crypto/server-secret.ts`           |
| Push target auth | `AES-256-GCM`, 12-byte random IV, `userId` AAD           | Self-hosted `push_targets.auth_token` (`enc:v1:` prefix)                                  | `src/server/db/repositories/pushTargets.ts` |

### Key Storage & Lifecycle

- **On device:** `src/lib/crypto/keyStore.ts` caches active and retired master keys in IndexedDB (`kagelin-master-key`) as `userId`-scoped `Uint8Array` values (evicted on user mismatch).
- **On lock / sign-out:** `src/lib/crypto/purge.ts` deletes the IDB key, zeroes in-memory `Uint8Array` buffers, and clears the token cache, cooldowns, location history, task editor drafts, conflict copies, raw `.ics` cache, and parked queue.
- **Residual plaintext:** OS-tray notifications keep decrypted text until dismissed.

---

## 3. What the Server Can See (Metadata)

Cloud E2EE encrypts **content fields** listed in `src/lib/supabase/fieldMap.ts`:

`tasks` · `habits` · `projects` · `labels` · `calendar_events` · `external_calendars` · `habit_imports` · `habit_entries`

_(Enforced against `supabase/schema.sql` by `tests/unit/lib/supabase/fieldMap.test.ts`.)_

These structural fields stay **plaintext by design** for indexing, sync, and optimistic concurrency:

- Row IDs, `user_id`, and timestamps (`created_at`, `updated_at`, `due_date`, `start_time`, `end_time`)
- Completion flags, numeric scores/priorities, and `version` counters ([ADR 0029](../adr/0029-plaintext-record-version-for-optimistic-concurrency.md))
- Colors, recurrence rules, scheduling metadata ([ADR 0033](../adr/0033-plaintext-scheduling-metadata-for-postponement-and-day-parts.md)), and push endpoints

---

## 4. Defense-in-Depth Controls

### Database & Authorization

- **RLS everywhere:** `supabase/schema.sql` enables Row-Level Security (`user_id = auth.uid()`) on all user-owned tables.
- **Locked-down RPCs:** Default `public` function execute grants are revoked globally; client-facing RPCs must explicitly grant `EXECUTE` (enforced by `tests/unit/guardrails/securityDefinerGrants.test.ts`).

### Browser & Content Security Policy (`src/lib/security/csp.ts`)

- Both modes enforce `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, and `frame-ancestors 'none'`.
- **Self-Hosted:** `src/server/app.ts` injects per-request 128-bit nonces into served HTML with `'strict-dynamic'` and `'wasm-unsafe-eval'`, and applies a `'self' 'wasm-unsafe-eval'` static-fallback CSP to `/sw.js` and other non-HTML responses.
- **Cloud:** `src/lib/supabase/middleware.ts` generates per-request 128-bit nonces (`'strict-dynamic'` + `'wasm-unsafe-eval'`, no `'unsafe-inline'` or `'unsafe-eval'`) on SSR HTML, API, and redirect responses; `next.config.ts` applies a `'self' 'wasm-unsafe-eval'` static-fallback CSP to `/sw.js`, `/swe-worker-:hash.js`, `*.html`, and `*.svg`. Trusted Types enforcement is deferred post-1.0 _(see Gap #1)_.

### SSRF, XML & Proxy Guards

- **DNS + IP validation (`src/lib/webdav/ssrf-guard.ts`):** Resolves hostnames via `dns.lookup(..., { all: true })`, checks every address with `ipaddr.js` (unwrapping `::ffff:` and `::/96`), and pins the validated IP in `undici` (`pinnedLookup`) to prevent DNS rebinding. Also guards Web Push endpoints (`assertSafePushEndpoint`) and Self-Hosted external push/webhook targets (`src/server/push/externalDispatch.ts`, blocking private IPs unless `KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true` or `KAGELIN_CALDAV_ALLOW_PRIVATE_IPS` is set).
- **Body & redirect caps (`src/lib/api/handlers/stream.ts`):** WebDAV proxy caps streams at 50 MB and enforces same-origin checks (`webdav.ts`). CalDAV proxy caps requests at 256 KB, responses at 5 MB, and redirects at 3 hops (`caldav.ts`).
- **XML hardening (`src/lib/caldav/xml.ts`):** Rejects `<!DOCTYPE` and `<!ENTITY` outside CDATA before parsing with `fast-xml-parser`.

### Service Worker (`app/sw.ts`)

- Forces `NetworkOnly` for `/api/` and `/auth/` routes.
- Bundles `libsodium` inline so push decryption never fetches remote scripts after install.
- Guards notification-click navigation against open redirects.

### Self-Hosted Runtime (`Dockerfile`, `src/server/`)

- Multi-stage `node:24.15-alpine` image running as non-root `kagelin` (UID `1000`) with `--max-old-space-size=160`.
- Atomic `secrets.json` writes (`wx`, `0o600`, `fsync`, rename) in `src/server/auth/secrets.ts`.
- SQLite DB and backup snapshots apply `0o600` permissions where supported (`src/server/db/connection.ts`).
- Authentication uses Node.js `>=24.7.0` native `argon2id` (`m=19456, t=3, p=1`, legacy `scrypt` fallback with transparent rehash on login, bounded at `MAX_CONCURRENT_KDF = 2` / `MAX_KDF_QUEUE = 8`) with timing-equalized unknown-email checks (`src/server/routes/auth.ts`), SHA-256-hashed 256-bit `kagelin_session` tokens (`src/server/auth/sessions.ts`), CSRF validation on cookie-authenticated mutating routes (`src/server/app.ts`), and SQLite-persisted dual-key auth rate limiting (`auth_rate_limits`, `MAX_AUTH_RATE_LIMIT_ROWS = 5000`, `acct:owner` 300s-capped progressive backoff, `MAX_IN_FLIGHT_LOGINS_PER_IP = 2` in `src/server/auth/rate-limit.ts`).

---

## 5. Known Hardening Gaps

Tracked openly so documentation never overstates the current implementation:

| #   | Gap                                 | Current State                                                                                                                                                                                                                                                                                                                                                             | Source                                                               |
| :-- | :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------- |
| 1   | Trusted Types (CSP Stage 2b)        | Both Cloud and Self-Hosted enforce per-request nonces (`'strict-dynamic'` + `'wasm-unsafe-eval'`), but DOM sink enforcement via `require-trusted-types-for 'script'` is deferred post-1.0 ([ADR 0037](../adr/0037-csp-stage2-nonces-trusted-types-and-client-integrity.md)).                                                                                              | `src/lib/security/csp.ts`                                            |
| 2   | Plaintext IndexedDB caches          | `kanso_conflict_copies` and `caldav-ics:*` are stored unencrypted in IDB until purge.                                                                                                                                                                                                                                                                                     | `src/lib/sync/conflict-copies.ts`, `src/lib/caldav/raw-ics-cache.ts` |
| 3   | Unwrapped device master key         | Cached in IDB as raw `Uint8Array`, not wrapped by a non-extractable WebCrypto `AES-GCM-256` `CryptoKey`.                                                                                                                                                                                                                                                                  | `src/lib/crypto/keyStore.ts`                                         |
| 4   | Unbound key-wrap envelopes          | Passphrase/recovery wrappers use `xchacha20poly1305-v1` (no `Binding` AAD).                                                                                                                                                                                                                                                                                               | `src/lib/crypto/masterKey.ts`                                        |
| 5   | Default Compose hardening           | `docker-compose.yml` omits `read_only`, `tmpfs`, `cap_drop: [ALL]`, `no-new-privileges`, `127.0.0.1` bind.                                                                                                                                                                                                                                                                | `docker-compose.yml`                                                 |
| 6   | Cloud rate-limiter scope & eviction | Cloud rate limiting uses an in-memory per-instance map (not shared across serverless/multi-instance Cloud) with insertion-order eviction. Rightmost `X-Forwarded-For` hop parsing, IPv6 `/64` canonicalization, and Vercel header isolation are now enforced in `src/lib/rate-limit.ts`, and Self-Hosted auth limits persist in SQLite (`src/server/auth/rate-limit.ts`). | `src/lib/rate-limit.ts`                                              |

_(Note: For `ssrf-guard.ts`, `ipaddr.js` `range === "unicast"` already rejects non-unicast IPv6 ranges such as NAT64, Teredo, and 6to4 when `allowPrivateIps` is `false`.)_
