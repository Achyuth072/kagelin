import { test, expect } from "@playwright/test";
import { seedGuestMode } from "./support/guest-mode";

interface CspViolation {
  violatedDirective: string;
  effectiveDirective: string;
  blockedURI: string;
  sourceFile: string;
  lineNumber: number;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
  }
}

// Requires a production build (`npm run build && npm start`) so the Serwist
// service worker is enabled and production CSP ('wasm-unsafe-eval', nonces,
// 'strict-dynamic') is enforced.
test("zero securitypolicyviolation events across core routes, SW registration, and offline reload", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);

  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations?.push({
        violatedDirective: event.violatedDirective,
        effectiveDirective: event.effectiveDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
      });
    });
  });

  const collectViolations = async (label: string) => {
    const violations = await page.evaluate(() => window.__cspViolations ?? []);
    expect(violations, `CSP violations on ${label}`).toEqual([]);
  };

  const assertNonceCsp = (cspHeader: string | undefined, label: string) => {
    expect(cspHeader, `missing CSP header on ${label}`).toBeTruthy();
    const scriptSrc = cspHeader!
      .split("; ")
      .find((d) => d.startsWith("script-src "));
    expect(scriptSrc, `missing script-src on ${label}`).toBeTruthy();
    expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/]{22}=='/);
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
  };

  // Unauthenticated routes
  for (const route of ["/login", "/admin/metrics"]) {
    const res = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(res).not.toBeNull();
    assertNonceCsp(res!.headers()["content-security-policy"], route);
    await page.waitForTimeout(300);
    await collectViolations(route);
  }

  // Authenticated/guest routes
  await seedGuestMode(page, "http://localhost:3000/");
  await collectViolations("/");

  for (const route of ["/habits", "/calendar"]) {
    const res = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(res).not.toBeNull();
    assertNonceCsp(res!.headers()["content-security-policy"], route);
    await page.waitForTimeout(300);
    await collectViolations(route);
  }

  // Service worker static-fallback CSP + registration
  const swRes = await page.request.get("/sw.js");
  expect(swRes.ok()).toBe(true);
  const swCsp = swRes.headers()["content-security-policy"];
  expect(swCsp).toBeTruthy();
  const swScriptSrc = swCsp!
    .split("; ")
    .find((d) => d.startsWith("script-src "));
  expect(swScriptSrc).toContain("'self'");
  expect(swScriptSrc).not.toContain("'unsafe-inline'");

  const homeRes = await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(homeRes).not.toBeNull();
  assertNonceCsp(homeRes!.headers()["content-security-policy"], "/");
  const swState = await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    for (let i = 0; i < 50; i++) {
      if (reg.active?.state === "activated") return reg.active.state;
      await new Promise((r) => setTimeout(r, 200));
    }
    return reg.active?.state ?? null;
  });
  expect(swState).toBe("activated");
  await collectViolations("SW registration");

  // Offline reload
  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    await collectViolations("offline reload");
  } finally {
    await context.setOffline(false);
  }
});
