# 0036: Self-hosted Argon2id KDF and non-permanent owner backoff

## Context

Self-Hosted Kagelin runs as a single-owner instance with no SMTP server inside a memory-constrained container (`256 MB` RAM ceiling, `160 MB` V8 heap). Legacy passwords used unprefixed `scrypt`, and rate limits were kept only in memory. Hardening brute-force resistance raised two real trade-offs: memory-hard KDF choice versus container OOM risk, and cross-IP lockout strength versus permanent owner self-lockout.

## Considered options

- **Native Node `>=24.7.0` `argon2id` (`19 MiB`, `t=3`, `p=1`)** — chosen: OWASP's primary password-hashing recommendation with zero new native dependencies; stays within the container budget when concurrency is capped.
- **Keep `scrypt` (`N=16384, r=8, p=1`) only** — rejected: weaker GPU/ASIC resistance than `argon2id` when Node 24 native support is already available.
- **Third-party `argon2` npm package** — rejected: adds native build/binary maintenance across Docker architectures and platforms.
- **Permanent account lockout after N failed logins** — rejected: Self-Hosted has a single Owner and no email-based unlock flow; permanent lockout turns credential stuffing from rotating IPs into a denial-of-service against the Owner.

## Decision

1. **Versioned native `argon2id` with transparent legacy rehash**: Hash new Self-Hosted passwords with Node's native `crypto.argon2("argon2id", ...)` (`m=19456, t=3, p=1, tagLength=32`), keep legacy unprefixed `scrypt` verification, and transparently rehash on successful `/login`. Raise `engines.node` to `>=24.7.0`.
2. **Bounded KDF semaphore and queue**: Cap concurrent KDF work at `MAX_CONCURRENT_KDF = 2` (`38 MiB` peak off-heap) and queue depth at `MAX_KDF_QUEUE = 8`, rejecting excess with HTTP `429` + `Retry-After: 1`.
3. **Dual-key SQLite-persisted rate limiting with non-permanent owner backoff**: Persist `auth_rate_limits` across restarts. Keep a per-IP window (`10` failures / `15m`) and a single-owner `acct:owner` bucket that decays after 24h idle, caps progressive backoff at `300s`, resets on successful login, and clears on `KAGELIN_RESET_OWNER_PASSWORD`.

## Consequences

- Self-Hosted deployments now require Node `>=24.7.0`.
- Password hashes stored before this release remain readable and upgrade transparently on each successful sign-in without forcing a password reset.
- Rotating-IP attackers can still trigger temporary cooldowns up to `5 minutes` on `/login`, trading stricter lockout for guaranteed Owner recoverability without SMTP.
