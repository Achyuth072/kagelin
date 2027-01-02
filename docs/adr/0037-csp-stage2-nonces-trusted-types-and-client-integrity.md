# 0037: CSP Stage 2 nonces, zero-default Trusted Types, and Web E2EE origin boundary

## Context

CSP Stage 1 locked down egress (`connect-src`), framing, and object/base sinks while leaving `script-src` with `'unsafe-inline' 'unsafe-eval'`. Under E2EE (ADR 0016, ADR 0017), the client holds an unwrapped master key in memory and IndexedDB, so closing XSS script execution and DOM XSS sinks is required for 1.0. Because Kagelin ships both a Cloud SSR build (Next.js App Router + `proxy.ts`) and a static-export build (`output: "export"` for Self-Hosted Docker and Capacitor, ADR 0026), hardening `script-src` and adding Trusted Types forces several non-obvious trade-offs across SSR streaming, `@serwist/next`, third-party scripts, and browser E2EE trust claims.

## Considered options

- **Next.js `experimental.sri` / hash-based CSP instead of per-request nonces** — rejected: does not hash Next.js App Router's inline RSC flight scripts (`self.__next_f.push`), so it cannot remove `'unsafe-inline'` on Cloud or static export.
- **Pass the CSP nonce to Client Components via a React Context (`CspNonceProvider`)** — rejected: serializes the secret per-request nonce in plaintext inside `self.__next_f.push(...)` RSC payloads in the DOM, undermining browser nonce-hiding. Under `'strict-dynamic'`, scripts created dynamically by a nonced bundle (such as Cloudflare Turnstile) inherit trust without a `nonce` attribute.
- **Keep `@serwist/next` `cacheOnNavigation: true` or add a `default` Trusted Types policy** — rejected: `@serwist/next`'s `sw-entry.ts` synchronously executes `new Worker(...)` with a raw string at boot, throwing an uncaught Trusted Types `TypeError` without a `default` policy; adding a catch-all `default` policy would let future unreviewed DOM XSS sinks slip through silently.
- **Allowlist Next.js's lazy `'nextjs'` identity policy alongside `'nextjs#bundler'`** — rejected by default: `'nextjs'` is only instantiated by Pages Router `route-loader.js`; allowlisting an uninstantiated policy name in an App Router app leaves that name claimable by a script gadget.
- **Browser extension ("Code Verify") to prove Cloud JS integrity** — rejected: a browser fetches fresh JS from the origin server on every visit, and an extension adds maintenance overhead without closing the fundamental Web E2EE origin-trust boundary.

## Decision

1. **Split Cloud dynamic nonces from static-export and static-asset fallbacks**:
   - **Cloud SSR** generates a 128-bit base64 nonce per request in `proxy.ts` / `updateSession()`, emitting `script-src 'self' 'nonce-<b64>' 'strict-dynamic' 'wasm-unsafe-eval'` (`'unsafe-eval'` in dev only). `updateSession()` rebuilds forwarded headers (`x-nonce`, CSP, and mutated `cookie`) in both initial `NextResponse.next()` and `cookies.setAll()`.
   - `app/layout.tsx` guards `await import("next/headers")` behind `isStaticExport` so static-export builds (`build:selfhosted`, Capacitor) do not fail, keeps `nonce` strictly server-side, and `app/` maintains a zero-`loading.tsx` invariant to prevent Firefox dynamic-streaming reload loops.
   - `next.config.ts` removes CSP from `/:path*` (avoiding duplicate headers on `proxy.ts` routes) and applies targeted `staticFallback` CSP (`script-src 'self' 'wasm-unsafe-eval'`, full Cloud `connect-src`) to matcher-excluded `/sw.js`, `/swe-worker-:hash.js`, `/:path*.html`, and `/:path*.svg`.
   - **Self-Hosted** rewrites `<script>` tags in served static HTML with per-request nonces in Hono (`src/server/app.ts`).
2. **Defer zero-`default` Trusted Types (Stage 2b) to Post-1.0 _(Amended 2026-12-31 after Stage 2a & Client Integrity shipped)_**:
   - With Stage 2a (`nonce` + `'strict-dynamic'` + `'wasm-unsafe-eval'`) and Client Integrity landed, `src/components/` has **zero** DOM XSS sinks (`innerHTML`, `dangerouslySetInnerHTML`, `eval`). Shipping Stage 2b now would permanently transfer `@serwist/next` navigation-caching maintenance (`register: false`, `cacheOnNavigation: false`, custom `ServiceWorkerRegistrar` → `app/sw.ts` `CACHE_NAVIGATION_URL`) and ongoing Cloudflare Turnstile `api.js` drift monitoring onto a solo maintainer for minimal marginal risk reduction.
   - Revisit Stage 2b (tickets `04`–`05` under `.scratch/csp-stage-2/issues/`) only when Kagelin introduces untrusted HTML rendering, third-party plugins (`PLUGINS-01`), or a broader contributor team. When enabled, use the designed zero-`default` policy (`require-trusted-types-for 'script'; trusted-types nextjs#bundler kagelin-loader`), `cacheOnNavigation: false`, and an independent `CSP_TRUSTED_TYPES_MODE` (`enforce | report-only | off`) rollback gate.
3. **Document the Web E2EE origin-trust boundary honestly**:
   - CSP Stage 2, Trusted Types, CI `--ignore-scripts` / `npm audit signatures`, and Sigstore SLSA provenance (`actions/attest-build-provenance`) harden against XSS and supply-chain tampering, not a compromised or coerced Cloud origin server. High-threat users are directed to SLSA-attested Self-Hosted Docker (`@sha256:` pinned), signed Tauri desktop builds (Phase 58.1), or F-Droid reproducible builds (Phase 58).

## Consequences

- Every Cloud route becomes dynamically rendered because `app/layout.tsx` reads `headers()`. If Phase 62 (`@opennextjs/cloudflare`) ever needs to stay within Cloudflare Workers Free's `10 ms` CPU cap without paying for Workers Paid, `app/layout.tsx` can skip `headers()` behind a build-time flag (e.g., `CSP_EDGE_REWRITE=true` alongside `isStaticExport`) to keep pages static and inject per-request `<script nonce>` tags in a thin `HTMLRewriter` wrapper around `.open-next/worker.js` (~0.5 ms CPU, mirroring Self-Hosted Hono).
- Offline PWA boot relies on Serwist caching the HTML body and its matching `Content-Security-Policy` header atomically; neither `app/sw.ts` nor any future proxy/CDN layer (Phase 62) may strip or rewrite CSP headers independently of cached HTML.
- `@serwist/next` stays on its stock `register` / `cacheOnNavigation` defaults until Stage 2b Trusted Types is actually needed, avoiding custom navigation-cache plumbing and Turnstile `api.js` sink regressions in the meantime. When Stage 2b is eventually enabled, any unreviewed `innerHTML`, `script.src`, `new Worker`, or `serviceWorker.register` sink will fail immediately in Report-Only / E2E rather than silently bypassing Trusted Types.
- If Custom Themes (`/theme-init.js`) lands after PR 3, `app/layout.tsx` passes `nonce={nonce}` to `<ThemeProvider>` transitionally and reuses the same server-only `nonce` on `<script src="/theme-init.js" nonce={nonce} />` once `next-themes` is removed.
