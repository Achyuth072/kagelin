# Security Policy

This policy covers vulnerability reporting and disclosure for Kagelin. For trust boundaries, cryptography specifications, and defense-in-depth controls, see [`docs/security/THREAT-MODEL.md`](docs/security/THREAT-MODEL.md).

## Supported Versions

Security fixes are shipped on the latest stable release only. Older releases do not receive backports.

| Version        | Supported |
| :------------- | :-------- |
| Latest `1.x`   | Yes       |
| Older releases | No        |

## Reporting a Vulnerability

**Do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Submit reports privately via [GitHub Private Vulnerability Reporting](https://github.com/Achyuth072/kagelin/security/advisories/new).

To speed up triage, include:

- **Deployment mode & version:** **Cloud (Supabase)**, **Self-Hosted (Docker)**, or **Guest**, plus release tag or commit SHA.
- **Location:** affected endpoint, RPC, service worker route, or source file.
- **Reproduction / PoC:** concrete steps and preconditions (auth state, E2EE locked vs. unlocked, non-default env flags).
- **Impact:** which trust boundary is broken and what an attacker gains.

Test only against instances and accounts you own.

## Scope

### High-Priority Areas

- **Cloud E2EE & key lifecycle:** flaws in `XChaCha20-Poly1305` encryption, row-bound AAD, Argon2id key derivation, key wrapping/rotation, or lock/sign-out key purge.
- **Auth, authorization & isolation:** Postgres RLS bypasses, unintended RPC `EXECUTE` grants, or self-hosted session/CSRF/password-auth flaws.
- **Proxies, SSRF & parsers:** SSRF or DNS-rebinding bypasses in WebDAV, CalDAV, Web Push, or webhook dispatch; XML parser abuse; stream/redirect cap bypasses.
- **Client & Service Worker:** XSS, CSP bypasses (especially Cloud and self-hosted nonce-based CSP), or Service Worker open redirects and cache leakage.

### Out of Scope / Documented Tradeoffs

Reports showing a new attack path or higher impact against these are still welcome, but the baseline behaviors below are intentional or already tracked:

- **Guest mode** stores data unencrypted in browser storage (`localStorage` / IndexedDB).
- **Self-Hosted mode** stores SQLite data in plaintext by default ([ADR 0027](docs/adr/0027-self-hosted-plaintext-default-encryption.md)).
- **Cloud structural metadata** (IDs, timestamps, completion flags, scores/priorities, `version` counters, colors, recurrence rules, scheduling metadata, push endpoints) is plaintext by design for indexing and sync.
- **External CalDAV servers** receive plaintext iCalendar fields per RFC 4791/5545.
- **Known hardening gaps** already listed in [`THREAT-MODEL.md` §5](docs/security/THREAT-MODEL.md#5-known-hardening-gaps) (Trusted Types enforcement, plaintext IDB caches, unwrapped device master key in IDB, unbound key-wrap envelopes, default Compose hardening, and rate-limiter limitations).

## Response & Disclosure

Kagelin is maintained on a best-effort basis:

- **Acknowledgment:** within 7 days.
- **Triage:** confirmed impact and reproduction status shared in the private advisory thread.
- **Disclosure:** coordinated via GitHub Security Advisories once a fix is released, with reporter credit if requested.

Please allow reasonable time for a fix before public disclosure.
