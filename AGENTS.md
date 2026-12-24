# AGENTS.md

Kagelin (codename Kanso) is a Next.js 16 App Router monolith backed by Supabase (Postgres + Auth + Realtime), local-first with cloud sync layered on top (`npm`, Node >= 24, Linux/WSL2).

## Commands

- Single test (fast iteration): `npx vitest run <path>` or `npx vitest run -t "<name>"`
- Full gate (code/config changes): `npm run validate` (`format:check` → `lint:strict` → `typecheck` → `test:run`)
- WSL2 memory-capped gate / build: `npm run validate:wsl` / `npm run build:wsl` (stop `npm run dev` first for `build:wsl`)
- Docs-only (`.md`) changes: `npm run format:check` (or `npx prettier --check <files>`)
- E2E: `npm run e2e` (`npm run e2e:chromium` on WSL2, `npx playwright test <path>`). Playwright manages the dev server via `playwright.config.ts`.

Gotchas:

- Test SW/offline/PWA behavior via `npm run build && npm start` (`npm run dev` with Turbopack disables the Serwist service worker).
- `npm run prepare` copies `sql-wasm.wasm` into `public/` (required for client-side uhabits `.db` import via `sql.js`).
- Keep lint warnings at or below 13 (`npm run lint:strict` enforces `--max-warnings=13`; fix warnings rather than raising the cap).
- Commits: use bare conventional prefixes (`feat:`, `fix:`, `docs:`, `chore:`) without `(scope)` parentheses.

## Architecture & Invariants

- **Data access:** Route all Supabase reads and writes from components through React Query hooks and optimistic mutations in `src/lib/` (avoid direct `supabase.from(...)` calls in components).
- **State split:** Server-owned data (tasks, habits, events) lives in TanStack Query + IndexedDB; ephemeral UI and the focus timer live in Zustand (`timerStore.ts` reconciles against `serverClock.ts` for cross-device accuracy).
- **Three sync tiers** (read [`CONTEXT.md`](CONTEXT.md) before touching sync): **Guest** (local-only, CalDAV only, no Google/Outlook OAuth), **Registered (free)** (cloud-persisted, browser-direct OAuth sync), **Premium (paid)** (Supabase Realtime mirroring + scheduled server sync).
- **Database & grants:** `supabase/schema.sql` is the source of truth; RLS enforces `user_id = auth.uid()` on every table. `schema.sql` revokes `public` function defaults globally, so any client-facing RPC or `SECURITY INVOKER` trigger helper must explicitly `GRANT EXECUTE ... TO authenticated` (enforced by tests).
- **React Compiler:** Enabled (`eslint-plugin-react-compiler` error) — let the compiler handle memoization and fix the underlying code on compiler bailouts.
- **Custom ESLint guardrails:** `eslint-rules/` (blocking in `lint:strict`) enforces Ink & Matte rules, Lucide stroke widths, unguarded `animate-pulse`, raw `<input type="number">`, unbounded Supabase selects, raw timer store actions, and direct `supabase.from()` calls in components.
- **PR size tripwire:** When a diff against `origin/dev` passes ~500 non-test lines, stop and propose a PR into `dev` before adding more (slice by user-visible behavior, schema + tests together; `.husky/pre-push` warns at the same threshold).

## Boundaries

- **Ask first:** schema or migration changes, auth/authz changes, new dependencies, build/deploy config, CI changes, anything cascading outside scope.
- **Never:** commit secrets or tokens; hand-edit generated files when a generation workflow exists; bypass checks with `any`, `@ts-ignore`, disabled lint rules, or `--no-verify`; destructive git or DB operations without explicit approval.

## Where to Look

- [`CONTEXT.md`](CONTEXT.md) — canonical domain glossary (Habit/Entry, Streak/Score, Goal/Frequency, Series/Occurrence, Stats/Insights, sync terms). Read before naming domain concepts.
- [`DESIGN.md`](DESIGN.md) — design tokens, approved UI primitives, and Ink & Matte UI rules.
- [`docs/adr/`](docs/adr/) — architecture decisions and deliberate tradeoffs (check before "fixing" intentional behavior).
- [`README.md`](README.md) — feature list and shortcuts.

## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical role names used as-is (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at repo root, with supplementary docs in `.scratch/codebase/`. See `docs/agents/domain.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
