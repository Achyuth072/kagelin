import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicyHeader,
  generateCspNonce,
} from "@/lib/security/csp";
import nextConfig from "../../../../next.config";

const env = {
  supabaseUrl: "https://abcdefgh.supabase.co",
};

function directives(value: string): Map<string, string[]> {
  return new Map(
    value.split("; ").map((directive) => {
      const [name, ...sources] = directive.split(" ");
      return [name, sources];
    }),
  );
}

function policy(
  overrides: Parameters<typeof contentSecurityPolicyHeader>[0] = {},
) {
  return directives(contentSecurityPolicyHeader(overrides).value);
}

describe("contentSecurityPolicyHeader", () => {
  it("enforces by default when mode is omitted, and reports in report-only mode", () => {
    expect(contentSecurityPolicyHeader(env).key).toBe(
      "Content-Security-Policy",
    );
    expect(contentSecurityPolicyHeader({ ...env, mode: "enforce" }).key).toBe(
      "Content-Security-Policy",
    );
    expect(
      contentSecurityPolicyHeader({ ...env, mode: "report-only" }).key,
    ).toBe("Content-Security-Policy-Report-Only");
  });

  it("locks down the fallback and the injection primitives", () => {
    const directiveMap = policy({ ...env, mode: "enforce" });

    expect(directiveMap.get("default-src")).toEqual(["'self'"]);
    expect(directiveMap.get("object-src")).toEqual(["'none'"]);
    expect(directiveMap.get("base-uri")).toEqual(["'none'"]);
    expect(directiveMap.get("form-action")).toEqual(["'self'"]);
    expect(directiveMap.get("frame-ancestors")).toEqual(["'none'"]);
    expect(directiveMap.get("worker-src")).toEqual(["'self'"]);
  });

  it("allows egress only to the origins the app genuinely calls", () => {
    const connect = policy({ ...env, mode: "enforce" }).get("connect-src");

    expect(connect).toEqual([
      "'self'",
      "https://abcdefgh.supabase.co",
      "wss://abcdefgh.supabase.co",
      "https://www.googleapis.com",
      "https://graph.microsoft.com",
      "https://api.pwnedpasswords.com",
      "https://challenges.cloudflare.com",
    ]);
  });

  it("derives ws:// for http:// supabase URLs (local dev) and wss:// for https://", () => {
    const localConnect = policy({
      supabaseUrl: "http://127.0.0.1:54321",
    }).get("connect-src");

    expect(localConnect).toContain("http://127.0.0.1:54321");
    expect(localConnect).toContain("ws://127.0.0.1:54321");
    expect(localConnect).not.toContain("wss://127.0.0.1:54321");

    const prodConnect = policy({
      supabaseUrl: "https://abcdefgh.supabase.co",
    }).get("connect-src");

    expect(prodConnect).toContain("https://abcdefgh.supabase.co");
    expect(prodConnect).toContain("wss://abcdefgh.supabase.co");
    expect(prodConnect).not.toContain("ws://abcdefgh.supabase.co");
  });

  it("omits origins whose configuration is absent", () => {
    const connect = policy({ mode: "enforce" }).get("connect-src");

    expect(connect).not.toContain("https://abcdefgh.supabase.co");
    expect(connect).toContain("'self'");
  });

  it("ignores unparseable configuration rather than emitting a broken source", () => {
    const connect = policy({
      supabaseUrl: "not-a-url",
      mode: "enforce",
    }).get("connect-src");

    expect(connect).toEqual([
      "'self'",
      "https://www.googleapis.com",
      "https://graph.microsoft.com",
      "https://api.pwnedpasswords.com",
      "https://challenges.cloudflare.com",
    ]);
  });

  it("keeps the CAPTCHA loadable: its script, its frame, and its callbacks", () => {
    const directiveMap = policy({ ...env, mode: "enforce" });

    expect(directiveMap.get("script-src")).toContain(
      "https://challenges.cloudflare.com",
    );
    expect(directiveMap.get("frame-src")).toEqual([
      "https://challenges.cloudflare.com",
    ]);
    expect(directiveMap.get("connect-src")).toContain(
      "https://challenges.cloudflare.com",
    );
  });

  it("emits 'wasm-unsafe-eval' in production and 'unsafe-eval' only in dev", () => {
    const prodCloud = policy({ ...env, mode: "enforce", isDev: false }).get(
      "script-src",
    );
    expect(prodCloud).toContain("'unsafe-inline'");
    expect(prodCloud).toContain("'wasm-unsafe-eval'");
    expect(prodCloud).not.toContain("'unsafe-eval'");

    const devCloud = policy({ ...env, mode: "enforce", isDev: true }).get(
      "script-src",
    );
    expect(devCloud).toContain("'unsafe-eval'");
    expect(devCloud).not.toContain("'wasm-unsafe-eval'");

    const prodSelfHosted = policy({ selfHosted: true, isDev: false }).get(
      "script-src",
    );
    expect(prodSelfHosted).toContain("'wasm-unsafe-eval'");
    expect(prodSelfHosted).not.toContain("'unsafe-eval'");

    const devSelfHosted = policy({ selfHosted: true, isDev: true }).get(
      "script-src",
    );
    expect(devSelfHosted).toContain("'unsafe-eval'");
    expect(devSelfHosted).not.toContain("'wasm-unsafe-eval'");
  });

  it("adds no CDN origin", () => {
    const value = contentSecurityPolicyHeader({
      ...env,
      mode: "enforce",
    }).value;

    expect(value).not.toMatch(/cdn|unpkg|jsdelivr|cdnjs/i);
  });

  it("uses nonce + strict-dynamic without unsafe-inline/unsafe-eval for self-hosted HTML", () => {
    const scriptSrc = policy({ selfHosted: true, nonce: "test-nonce-123" }).get(
      "script-src",
    );

    expect(scriptSrc).toContain("'nonce-test-nonce-123'");
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });

  it("uses nonce + strict-dynamic without unsafe-inline for Cloud SSR when nonce is provided", () => {
    const directiveMap = policy({
      ...env,
      nonce: "cloud-nonce-abc",
      isDev: false,
    });
    const scriptSrc = directiveMap.get("script-src");

    expect(scriptSrc).toEqual([
      "'self'",
      "'nonce-cloud-nonce-abc'",
      "'strict-dynamic'",
      "'wasm-unsafe-eval'",
    ]);
    expect(directiveMap.get("connect-src")).toContain(
      "https://abcdefgh.supabase.co",
    );
  });

  it("emits staticFallback script-src without unsafe-inline while preserving Cloud connect-src and report-only mode", () => {
    const header = contentSecurityPolicyHeader({
      ...env,
      staticFallback: true,
      mode: "report-only",
      isDev: false,
    });
    const directiveMap = directives(header.value);

    expect(header.key).toBe("Content-Security-Policy-Report-Only");
    expect(directiveMap.get("script-src")).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
    ]);
    expect(directiveMap.get("connect-src")).toContain(
      "https://abcdefgh.supabase.co",
    );
    expect(directiveMap.get("connect-src")).toContain(
      "wss://abcdefgh.supabase.co",
    );
  });

  it("emits staticFallback script-src without unsafe-inline for self-hosted non-HTML assets while keeping zero-egress connect-src", () => {
    const directiveMap = policy({
      selfHosted: true,
      staticFallback: true,
      isDev: false,
    });

    expect(directiveMap.get("script-src")).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
    ]);
    expect(directiveMap.get("connect-src")).toEqual(["'self'"]);
    expect(directiveMap.get("frame-src")).toEqual(["'none'"]);
  });

  it("generateCspNonce emits distinct 128-bit base64 nonces", () => {
    const a = generateCspNonce();
    const b = generateCspNonce();

    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(b).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(a).not.toBe(b);
  });
});

describe("inline script hygiene", () => {
  const root = process.cwd();

  it("has zero dangerouslySetInnerHTML in app/layout.tsx", () => {
    const layout = readFileSync(resolve(root, "app/layout.tsx"), "utf8");
    expect(layout).not.toContain("dangerouslySetInnerHTML");
  });

  it("has zero inline <script> tags in public/offline.html", () => {
    const html = readFileSync(resolve(root, "public/offline.html"), "utf8");
    const scriptTags = [
      ...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
    ];

    expect(scriptTags.length).toBeGreaterThanOrEqual(2);
    for (const [, attrs, body] of scriptTags) {
      expect(attrs).toMatch(/\bsrc=["'][^"']+["']/i);
      expect(body.trim()).toBe("");
    }

    expect(html).toContain('<script src="/offline-theme.js"></script>');
    expect(html).toContain('<script src="/offline.js" defer></script>');
  });

  it("has zero app/**/loading.tsx files (preserves Firefox dynamic-streaming CSP compatibility)", () => {
    const appDir = resolve(root, "app");
    const loadingFiles: string[] = [];

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name === "loading.tsx") {
          loadingFiles.push(full);
        }
      }
    };

    walk(appDir);
    expect(loadingFiles).toEqual([]);
  });
});

describe("next.config.ts static-fallback CSP headers", () => {
  it("omits CSP on /:path* and emits staticFallback CSP on matcher-excluded workers and static HTML/SVG", async () => {
    const headerRules = await nextConfig.headers?.();
    expect(headerRules).toBeDefined();

    const catchAll = headerRules!.find((r) => r.source === "/:path*");
    expect(catchAll).toBeDefined();
    expect(
      catchAll!.headers.some((h) =>
        h.key.toLowerCase().startsWith("content-security-policy"),
      ),
    ).toBe(false);

    for (const source of [
      "/sw.js",
      "/swe-worker-:hash.js",
      "/:path*.html",
      "/:path*.svg",
    ]) {
      const rule = headerRules!.find((r) => r.source === source);
      expect(rule, `missing header rule for ${source}`).toBeDefined();
      const csp = rule!.headers.find((h) =>
        h.key.toLowerCase().startsWith("content-security-policy"),
      );
      expect(csp, `missing CSP header for ${source}`).toBeDefined();
      const scriptSrc = directives(csp!.value).get("script-src");
      expect(scriptSrc).toContain("'self'");
      expect(scriptSrc).not.toContain("'unsafe-inline'");
      expect(scriptSrc).not.toContain("'strict-dynamic'");
    }
  });
});
