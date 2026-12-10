# Self-Hosting Kagelin

Run Kagelin on your own server, NAS, or PikaPods using a single Docker container with SQLite stored in `/data`.

- **Lightweight:** Idles around 45–80 MB RAM (verified under a 256 MB limit).
- **Multi-arch:** Supports `linux/amd64` and `linux/arm64`, running as non-root (`1000:1000`).
- **Private by default:** Zero telemetry or unsolicited outbound requests. Outbound calls only happen if you enable Web Push notifications or WebDAV backups.

## Quick Start

```bash
docker run -d \
  --name kagelin \
  --restart unless-stopped \
  -p 3000:3000 \
  -v kagelin-data:/data \
  ghcr.io/achyuth072/kagelin:stable
```

Open `http://localhost:3000` (or `http://<your-server-ip>:3000`) and create your owner account.

> **Important:** Registration closes permanently once the owner account is created. If your instance is exposed to the internet, complete this setup right away.

- **Image tags:** `stable` (recommended) or `vX.Y.Z` for releases; `preview` for prereleases.
- **Health check:** `GET /healthz` returns `200 { "ok": true }`.

## Docker Compose

Use the included [`docker-compose.yml`](../../docker-compose.yml):

```bash
docker compose up -d
```

## PikaPods (256 MB Tier)

Kagelin runs comfortably on PikaPods' lowest tier (0.25 CPU, 256 MB RAM, 5 GB storage):

1. Deploy `ghcr.io/achyuth072/kagelin:stable` with port `3000` and persistent storage at `/data`.
2. Add `KAGELIN_TRUST_PROXY=true` in the environment variables dashboard.
3. Open your pod URL and create your owner account.
4. _(Optional)_ Enable Web Push reminders in **Settings → Notifications** — keys are generated automatically on first boot.

## HTTPS & Reverse Proxy

- **Local network (HTTP):** Works out of the box at `http://<your-lan-ip>:3000`. Note that browsers require HTTPS (or `localhost`) for **Web Push notifications** and **offline PWA caching**.
- **Behind a reverse proxy (HTTPS):** If you use Caddy, Nginx, Traefik, Cloudflare Tunnel, or PikaPods, set `KAGELIN_TRUST_PROXY=true` so secure cookies and HTTPS headers work properly.

## Environment Variables

| Variable                           | Default   | Purpose                                                                                                  |
| ---------------------------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| `PORT`                             | `3000`    | Port Kagelin listens on inside the container.                                                            |
| `KAGELIN_TRUST_PROXY`              | `false`   | Set to `true` when running behind an HTTPS reverse proxy.                                                |
| `KAGELIN_WEBDAV_ALLOW_PRIVATE_IPS` | `false`   | Set to `true` only if backing up to a WebDAV server on your local network (e.g., Synology or Nextcloud). |
| `KAGELIN_RESET_OWNER_PASSWORD`     | _(unset)_ | One-time owner password reset (minimum 10 characters).                                                   |

## Resetting a Forgotten Password

Self-hosted Kagelin does not require an email server. To reset the owner password:

1. Set `KAGELIN_RESET_OWNER_PASSWORD` to a new password (at least 10 characters).
2. Restart the container and log in with the new password.
3. **Remove `KAGELIN_RESET_OWNER_PASSWORD`** and restart the container again to clear the UI warning banner.

## Updating & Backups

- **Stop before replacing:** SQLite allows only one writer at a time. Always stop the old container before starting the new one — never run two containers against the same `/data` volume.
- **Automatic pre-update backups:** Before applying database updates, Kagelin saves a snapshot in `/data/backups/` (keeping the latest 3).
- **Portable exports:** Export or import your full workspace anytime from **Settings → Import & Export**.
