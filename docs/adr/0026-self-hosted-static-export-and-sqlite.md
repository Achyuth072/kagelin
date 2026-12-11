# 0026: Self-hosted static export and SQLite server

## Context

Kagelin Cloud relies on Supabase (Postgres, Auth, Realtime, `pg_cron`, `pg_net`, and Edge Functions), which makes self-hosting impractical for homelab and single-container environments where users expect one zero-config Docker image backed by a single `/data` volume and low idle RAM (~45–80 MB, verified under a 256 MB memory limit).

## Considered options

- **Next.js `output: "standalone"` in Docker** — rejected: adds ~40–60 MB of avoidable idle RAM overhead, suffers from build-time HSTS and `NEXT_PUBLIC_*` inlining traps on plain-HTTP LANs, and complicates graceful `SIGTERM` draining of SQLite connections.
- **Static export + Go binary (`modernc.org/sqlite`)** — rejected for v1: introduces a second language and rewrites API handlers, auth, Web Push, and WebDAV proxy upfront, hurting weekly Cloud/Self-Hosted release parity. Preserved as a future drop-in option via `/api/v1/*`.
- **Embedded PGlite (WASM Postgres)** — rejected: single-connection concurrency limits under a web server, lacks `pg_cron`/`pg_net`/GoTrue/PostgREST, and still requires replacing Supabase Auth and PostgREST calls.
- **Bundled Postgres (`s6-overlay`) or multi-container Docker Compose** — rejected: blows past the 256 MB memory budget, adds WAL/`pg_upgrade` operational hazards, and loses zero-config single-container deployment.
- **PostgREST-compatible local HTTP shim (`/api/db`)** — rejected: leaks Supabase query syntax into the self-hosted API and makes a future backend swap or third-party integration brittle.

## Decision

1. **Static export + thin Node.js 24 TypeScript server**: Build the frontend with Next.js `output: "export"` and serve it alongside a Hono `/api/v1/*` API from a single Node.js 24 process with built-in `node:sqlite` (WAL mode, zero native build tools).
2. **Backend seam (`DataAdapter`)**: Route domain data access through a shared `DataAdapter` interface (`SupabaseAdapter` for Cloud, `RestApiAdapter` for Self-Hosted) verified by shared Vitest contract tests in `npm run validate`.
3. **Runtime capability discovery**: Serve deployment capabilities at runtime (`GET /api/v1/capabilities`) and emit security headers dynamically in the server rather than baking HSTS or `NEXT_PUBLIC_*` flags into the build, keeping plain-HTTP LAN access working out of the box.

## Consequences

- Server-only Next.js features (`app/api/**`, `cookies()`, `proxy.ts`) are excluded from the self-hosted static export build; shared logic lives in framework-agnostic modules.
- SQLite allows only one writer at a time, so operators must stop the old container before starting a new one against `/data`.
