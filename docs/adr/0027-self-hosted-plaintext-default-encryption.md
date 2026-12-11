# 0027: Self-hosted plaintext default with optional setup-time encryption

## Context

On Kagelin Cloud, zero-knowledge content encryption is always on for Registered accounts ([ADR 0016](0016-zero-knowledge-content-encryption.md)) because Kagelin operates the server and should not be able to read user content. On Self-Hosted, the user already owns and controls the server and `/data` volume, so forcing two-password E2EE on by default creates a different trade-off.

## Considered options

- **Force E2EE always-on for Self-Hosted** — rejected: adds two-password lockout friction on user-owned hardware, prevents readable SQLite backups and direct integrations (e.g. `curl`, Apple Shortcuts, Home Assistant), and strips item titles from push notifications even when the user trusts their own server.
- **Disable E2EE entirely on Self-Hosted** — rejected: users hosting on a shared VPS or untrusted host still benefit from zero-knowledge encryption at rest.
- **Live OFF-to-ON E2EE toggle after setup** — deferred: requires a resumable re-seal pass across all content tables; not needed for v1.

## Decision

1. **Plaintext by default**: Self-Hosted stores content in plaintext unless the Owner opts into encryption during initial setup.
2. **Transport-agnostic encryption wrapper**: Keep E2EE in a layer above `DataAdapter` so Kagelin Cloud remains always-encrypted while Self-Hosted can run either plaintext or encrypted through the same domain code.
3. **Privacy-tiered push payloads**: When Self-Hosted encryption is off, Web Push reminders and daily briefings include item titles; when encryption is on, they fall back to generic metadata-only payloads (matching Cloud's locked-device behavior).

## Consequences

- Encryption mode on Self-Hosted is a setup-time choice in v1; switching an existing plaintext instance to encrypted later requires a future migration path or re-import via Backup.
