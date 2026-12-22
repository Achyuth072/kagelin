import { test, expect } from "@playwright/test";

const SELFHOSTED_URL = process.env.SELFHOSTED_E2E_URL;

test.describe("Self-hosted plain-HTTP verification", () => {
  test.skip(
    !SELFHOSTED_URL,
    "Set SELFHOSTED_E2E_URL (e.g. http://<lan-ip>:3000) to run against a self-hosted container",
  );

  test("serves healthz, omits HSTS on plain HTTP, and loads app shell cleanly", async ({
    page,
    request,
  }) => {
    const baseUrl = SELFHOSTED_URL!.replace(/\/$/, "");

    const healthRes = await request.get(`${baseUrl}/healthz`);
    expect(healthRes.status()).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });
    expect(healthRes.headers()["strict-transport-security"]).toBeUndefined();

    const statusRes = await request.get(`${baseUrl}/api/v1/capabilities`);
    expect(statusRes.status()).toBe(200);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
