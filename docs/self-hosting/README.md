# Self-Hosting Kagelin

Run Kagelin on your own server or NAS using a single Docker container with SQLite stored in `/data`.

- **Lightweight:** Idles around 45–80 MB RAM (verified under a 256 MB limit).
- **Multi-arch:** Supports `linux/amd64` and `linux/arm64`, running as non-root (`1000:1000`).
- **Private by default:** Zero telemetry or unsolicited outbound requests. Outbound calls only happen if you enable Web Push notifications, a Push target (`ntfy` / Webhook), or WebDAV backups.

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

## HTTPS & Reverse Proxy

- **Local network (HTTP):** Works out of the box at `http://<your-lan-ip>:3000`. Note that browsers require HTTPS (or `localhost`) for **Web Push notifications** and **offline PWA caching**. For notifications over plain HTTP LAN (or iOS without a Home Screen PWA), configure an **`ntfy` or Webhook Push target** in **Settings → Notifications**.
- **Behind a reverse proxy (HTTPS):** If you use Caddy, Nginx, Traefik, or Cloudflare Tunnel, set `KAGELIN_TRUST_PROXY=true` (or `1` for a single proxy, `2` if chaining two proxies such as Cloudflare → Nginx) so secure cookies, HTTPS headers, and rightmost `X-Forwarded-For` client IP rate limiting work properly. Never enable `KAGELIN_TRUST_PROXY` when Kagelin is exposed directly to the internet without a reverse proxy.

Example Caddyfile (`KAGELIN_TRUST_PROXY=1`):

```caddyfile
kagelin.example.com {
  reverse_proxy kagelin:3000
}
```

Example Nginx location (`KAGELIN_TRUST_PROXY=1`, or `2` behind Cloudflare):

```nginx
location / {
  proxy_pass http://kagelin:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

## Environment Variables

| Variable                           | Default   | Purpose                                                                                                              |
| ---------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------- |
| `PORT`                             | `3000`    | Port Kagelin listens on inside the container.                                                                        |
| `KAGELIN_TRUST_PROXY`              | `false`   | Set to `true` (`1`) behind a single HTTPS reverse proxy, or an integer `2`–`5` for multi-hop proxy chains.           |
| `KAGELIN_WEBDAV_ALLOW_PRIVATE_IPS` | `false`   | Set to `true` only if backing up to a WebDAV server on your local network (e.g., Synology or Nextcloud).             |
| `KAGELIN_PUSH_ALLOW_PRIVATE_IPS`   | `false`   | Set to `true` only if sending `ntfy` or Webhook Push target notifications to a server on your LAN or Docker network. |
| `KAGELIN_RESET_OWNER_PASSWORD`     | _(unset)_ | One-time owner password reset (minimum 10 characters).                                                               |

## Resetting a Forgotten Password

Self-hosted Kagelin does not require an email server. To reset the owner password:

1. Set `KAGELIN_RESET_OWNER_PASSWORD` to a new password (at least 10 characters).
2. Restart the container and log in with the new password.
3. **Remove `KAGELIN_RESET_OWNER_PASSWORD`** and restart the container again to clear the UI warning banner.

## Verifying Image Provenance

Published GHCR images include Sigstore-signed SLSA v1.0 Build Provenance attestations (alongside BuildKit SBOM and provenance metadata). Before deploying or upgrading, you can verify that an image was built from this repository's GitHub Actions workflow:

```bash
gh attestation verify oci://ghcr.io/achyuth072/kagelin:stable --owner achyuth072
```

> **Origin-trust note:** Browser-delivered web apps inherently trust the origin serving JavaScript on every load (including Kagelin Cloud's Web E2EE client). Self-hosting an attested, digest-pinned image lets you control the exact build your browser loads.

## Updating & Backups

- **Stop before replacing:** SQLite allows only one writer at a time. Always stop the old container before starting the new one — never run two containers against the same `/data` volume.
- **Automatic pre-update backups:** Before applying database updates, Kagelin saves a snapshot in `/data/backups/` (keeping the latest 3).
- **Portable exports:** Export or import your full workspace anytime from **Settings → Import & Export**.
