# Self-Hosting Kagelin

Kagelin ships as a zero-config, single-container Docker image (`ghcr.io/achyuth072/kagelin`) backed by SQLite in `/data`. It runs as a non-root user (`kagelin:1000`), supports `linux/amd64` and `linux/arm64`, idles around 45–80 MB RAM, and fits comfortably inside PikaPods' 256 MB tier.

## Quick Start (`docker run`)

```bash
docker run -d \
  --name kagelin \
  --restart unless-stopped \
  -p 3000:3000 \
  -v kagelin-data:/data \
  ghcr.io/achyuth072/kagelin:stable
```

Open `http://localhost:3000` (or `http://<your-lan-ip>:3000`) and complete the first-run owner setup.

- **Image tags:** `stable` / `vX.Y.Z` (from `main` and stable release tags) and `preview` (from `dev` and prerelease tags).
- **Health check:** `GET /healthz` returns `200 { "ok": true }`.
- **Zero unsolicited egress:** Telemetry, Cloudflare Turnstile, and HIBP breach checks are disabled. Outbound network calls only happen if you configure Web Push notifications or WebDAV backups.

## Docker Compose

Use the included [`docker-compose.selfhosted.yml`](../../docker-compose.selfhosted.yml):

```bash
docker compose -f docker-compose.selfhosted.yml up -d
```

## PikaPods (256 MB Tier)

Kagelin is verified in CI under a strict `--memory=256m` limit and works on PikaPods' lowest tier (0.25 CPU, 256 MB RAM, 5 GB storage):

1. Deploy `ghcr.io/achyuth072/kagelin:stable` with port `3000` and persistent storage mounted at `/data`.
2. Set `KAGELIN_TRUST_PROXY=true` in the environment variables dashboard (PikaPods terminates HTTPS at its reverse proxy).
3. Open your pod URL immediately after first boot and complete owner setup.
4. Enable Web Push reminders in **Settings → Notifications** — VAPID keys are generated automatically on first boot and persisted in `/data/secrets.json`.

## First-Boot Setup Security

On first boot (when the `users` table is empty), the first visitor to `/` can create the single owner account. After owner setup completes, registration closes permanently (`POST /api/v1/auth/setup` returns `403`).

- **Public / internet-exposed hosts (VPS, PikaPods):** Complete owner setup immediately after starting the container.
- **If an unauthorized party claims setup first:** Stop the container, wipe `/data/kagelin.db`, and restart — or use `KAGELIN_RESET_OWNER_PASSWORD` to reclaim the owner account.

## Plain-HTTP LAN Access vs. Reverse Proxy (`KAGELIN_TRUST_PROXY`)

- **Plain-HTTP LAN (`http://192.168.x.x:3000`):** Works out of the box with no reverse proxy and no HSTS header. Session cookies adapt automatically (non-`Secure` over HTTP). Note that browsers restrict **Web Push notifications** and **PWA offline Service Worker caching** to secure contexts (`https://` or `localhost`), so Settings will display a notice when accessed over plain-HTTP LAN.
- **HTTPS Reverse Proxy (Caddy, Nginx, Traefik, Cloudflare Tunnel, PikaPods):** Set `KAGELIN_TRUST_PROXY=true` so Kagelin trusts `X-Forwarded-Proto: https`, marks session cookies `Secure`, and emits `Strict-Transport-Security`. If your browser is on `https://` while Kagelin sees HTTP, Settings displays a warning banner advising you to enable `KAGELIN_TRUST_PROXY=true`.

## Environment Variables

| Variable                           | Default   | Description                                                                                                                                                                            |
| ---------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                             | `3000`    | HTTP listen port inside the container.                                                                                                                                                 |
| `KAGELIN_TRUST_PROXY`              | `false`   | Set to `true` behind an HTTPS reverse proxy to trust `X-Forwarded-Proto` for `Secure` cookies and HSTS.                                                                                |
| `KAGELIN_WEBDAV_ALLOW_PRIVATE_IPS` | `false`   | Private/RFC1918 IPs are blocked by default in the WebDAV proxy (SSRF protection). Set to `true` only to back up to a LAN WebDAV server (e.g., Synology or Nextcloud on `192.168.x.x`). |
| `KAGELIN_RESET_OWNER_PASSWORD`     | _(unset)_ | One-shot headless password recovery (min 10 characters). See below.                                                                                                                    |

## Headless Password Recovery (`KAGELIN_RESET_OWNER_PASSWORD`)

Because self-hosted Kagelin requires no SMTP server, you can recover a forgotten owner password using an environment variable (works on Docker CLI, Compose, and PikaPods' dashboard):

1. Set `KAGELIN_RESET_OWNER_PASSWORD` to a new password (at least 10 characters).
2. Restart the container. Kagelin updates the owner password once per unique value (tracked via a SHA-256 sentinel in SQLite) and invalidates all active sessions.
3. Log in with the new password. A persistent warning banner remains visible in the UI while the variable is set.
4. **Remove `KAGELIN_RESET_OWNER_PASSWORD`** and restart the container to clear the banner.

## Updates (`Recreate` Only) & Backups

SQLite is a single-writer database. **Always use a `Recreate` update strategy** (stop the old container before starting the new one). Never use `RollingUpdate` or run two containers against the same `/data` volume, which can race migrations or send duplicate Web Push notifications.

- **Graceful shutdown:** Kagelin handles `SIGTERM` by stopping the push scheduler, closing the HTTP listener, running `PRAGMA wal_checkpoint(TRUNCATE)`, and closing `/data/kagelin.db` cleanly within Docker's 10-second stop window.
- **Pre-migration snapshots:** Before applying any SQLite schema migration, Kagelin verifies free disk space and creates an online snapshot in `/data/backups/pre-migrate-v<N>.db` (retaining the latest 3).
- **Portable migration:** Export a `BackupData` v2 archive from **Settings → Import & Export** to move tasks, projects, labels, habits, entries, focus logs, calendar events, location history, and profile preferences between Guest Mode, Kagelin Cloud, and Self-Hosted instances.
