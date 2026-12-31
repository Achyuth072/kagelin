#!/usr/bin/env node
/**
 * Read-only pre-release check for hosted Supabase Auth configuration.
 * Queries GET /v1/projects/{ref}/config/auth and verifies brute-force,
 * Turnstile, custom SMTP, and re-authentication controls. Never mutates state.
 *
 * Usage:
 *   SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... node scripts/check-prod-auth-config.mjs
 */

import path from "node:path";
import { pathToFileURL } from "node:url";

export function evaluateAuthConfig(config) {
  const checks = [
    {
      name: "Turnstile CAPTCHA enabled",
      level: "required",
      ok:
        config.security_captcha_enabled === true &&
        config.security_captcha_provider === "turnstile",
      detail: `enabled=${String(config.security_captcha_enabled)}, provider=${String(config.security_captcha_provider ?? "unset")}`,
    },
    {
      name: "Custom SMTP configured",
      level: "required",
      ok:
        typeof config.smtp_host === "string" &&
        config.smtp_host.trim().length > 0,
      detail: config.smtp_host
        ? `host=${config.smtp_host}`
        : "built-in SMTP (2/hr DoS risk)",
    },
    {
      name: "Secure password change (reauthentication)",
      level: "required",
      ok: config.security_update_password_require_reauthentication === true,
      detail: `require_reauthentication=${String(config.security_update_password_require_reauthentication)}`,
    },
    {
      name: "Password minimum length >= 8",
      level: "required",
      ok:
        typeof config.password_min_length === "number" &&
        config.password_min_length >= 8,
      detail: `password_min_length=${String(config.password_min_length ?? "unset")}`,
    },
    {
      name: "Token refresh rate limit <= 60 / 5m",
      level: "warn",
      ok:
        typeof config.rate_limit_token_refresh === "number" &&
        config.rate_limit_token_refresh <= 60,
      detail: `rate_limit_token_refresh=${String(config.rate_limit_token_refresh ?? "default (150)")}`,
    },
    {
      name: "Server-side HIBP leaked password check (Pro+)",
      level: "warn",
      ok: config.password_hibp_enabled === true,
      detail: `password_hibp_enabled=${String(config.password_hibp_enabled ?? false)}`,
    },
  ];

  const requiredFailed = checks.filter((c) => c.level === "required" && !c.ok);
  const warnings = checks.filter((c) => c.level === "warn" && !c.ok);
  return {
    ok: requiredFailed.length === 0,
    checks,
    requiredFailed,
    warnings,
  };
}

async function main() {
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  const ref = process.env.SUPABASE_PROJECT_REF?.trim();
  if (!token || !ref) {
    console.error(
      "Usage: SUPABASE_ACCESS_TOKEN=<pat> SUPABASE_PROJECT_REF=<ref> node scripts/check-prod-auth-config.mjs",
    );
    process.exit(1);
  }

  const res = await fetch(
    `https://api.supabase.com/v1/projects/${encodeURIComponent(ref)}/config/auth`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    },
  );

  if (!res.ok) {
    console.error(
      `Failed to fetch Supabase Auth config: HTTP ${res.status} ${res.statusText}`,
    );
    process.exit(1);
  }

  const config = await res.json();
  const report = evaluateAuthConfig(config);

  for (const check of report.checks) {
    const tag = check.ok
      ? "PASS"
      : check.level === "required"
        ? "FAIL"
        : "WARN";
    console.log(`[${tag}] ${check.name} (${check.detail})`);
  }

  if (!report.ok) {
    console.error(
      `\n${report.requiredFailed.length} required auth config check(s) failed.`,
    );
    process.exit(1);
  }
  console.log("\nAll required Supabase Auth config checks passed.");
}

const isMainModule =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
