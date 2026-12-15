import { test, expect, type Page } from "@playwright/test";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { waitForBackAnchor } from "./support/guest-mode";

const SELFHOSTED_URL = process.env.SELFHOSTED_E2E_URL;
const RADICALE_URL = process.env.RADICALE_TEST_URL ?? "http://localhost:5232";
const RADICALE_USER = process.env.RADICALE_TEST_USER ?? "kanso";
const RADICALE_PASS = process.env.RADICALE_TEST_PASS ?? "zen123";
const WEBDAV_URL = process.env.WEBDAV_TEST_URL ?? "http://localhost:8080";
const WEBDAV_USER = process.env.WEBDAV_TEST_USER ?? "kanso";
const WEBDAV_PASS = process.env.WEBDAV_TEST_PASS ?? "zen123";

const OWNER_EMAIL = "owner@e2e-selfhosted.local";
const OWNER_PASSWORD = "selfhosted-e2e-password-123";

function basicAuthHeader(user: string, pass: string): string {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
}

async function radicaleRequest(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = path.startsWith("http") ? path : `${RADICALE_URL}${path}`;
  return fetch(url, {
    ...init,
    headers: {
      Authorization: basicAuthHeader(RADICALE_USER, RADICALE_PASS),
      ...(init.headers ?? {}),
    },
  });
}

async function signInSelfHosted(page: Page, baseUrl: string) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email address").fill(OWNER_EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
}

test.describe("v1.58.0-preview.1 Self-Hosted E2E (CalDAV Radicale, PushTarget, WebDAV)", () => {
  test.skip(
    !SELFHOSTED_URL,
    "Set SELFHOSTED_E2E_URL (e.g. http://127.0.0.1:3100) to run against a self-hosted server",
  );
  test.setTimeout(120_000);

  let baseUrl = "";
  let radicaleColSlug = "";
  let radicaleColUrl = "";

  test.beforeAll(async () => {
    baseUrl = SELFHOSTED_URL!.replace(/\/$/, "");

    const capsRes = await fetch(`${baseUrl}/api/v1/capabilities`);
    expect(capsRes.status).toBe(200);
    const caps = (await capsRes.json()) as {
      mode: string;
      setupComplete: boolean;
    };
    expect(caps.mode).toBe("self-hosted");

    if (!caps.setupComplete) {
      const setupRes = await fetch(`${baseUrl}/api/v1/auth/setup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
        },
        body: JSON.stringify({
          email: OWNER_EMAIL,
          password: OWNER_PASSWORD,
        }),
      });
      expect(setupRes.status).toBe(201);
    }

    radicaleColSlug = `e2e-${Date.now()}`;
    radicaleColUrl = `${RADICALE_URL}/${RADICALE_USER}/${radicaleColSlug}/`;

    const mkcolRes = await radicaleRequest(radicaleColUrl, {
      method: "MKCOL",
      headers: { "Content-Type": "application/xml; charset=utf-8" },
      body: `<?xml version="1.0" encoding="utf-8" ?>
<C:mkcol xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:set>
    <D:prop>
      <D:resourcetype>
        <D:collection/>
        <C:calendar/>
      </D:resourcetype>
      <D:displayname>E2E Radicale ${radicaleColSlug}</D:displayname>
      <C:supported-calendar-component-set>
        <C:comp name="VEVENT"/>
        <C:comp name="VTODO"/>
      </C:supported-calendar-component-set>
    </D:prop>
  </D:set>
</C:mkcol>`,
    });
    expect(mkcolRes.status).toBe(201);

    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, "0");
    const d = String(now.getUTCDate()).padStart(2, "0");
    const eventUid = `e2e-vevent-${randomUUID()}`;
    const eventIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Kagelin E2E//EN",
      "BEGIN:VEVENT",
      `UID:${eventUid}`,
      `DTSTAMP:${y}${m}${d}T080000Z`,
      `DTSTART:${y}${m}${d}T100000Z`,
      `DTEND:${y}${m}${d}T110000Z`,
      "SUMMARY:Radicale Seed Event",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const putEv = await radicaleRequest(`${radicaleColUrl}${eventUid}.ics`, {
      method: "PUT",
      headers: { "Content-Type": "text/calendar; charset=utf-8" },
      body: eventIcs,
    });
    expect(putEv.status).toBeLessThan(300);

    const todoUid = `e2e-vtodo-${randomUUID()}`;
    const todoIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Kagelin E2E//EN",
      "BEGIN:VTODO",
      `UID:${todoUid}`,
      `DTSTAMP:${y}${m}${d}T080000Z`,
      "SUMMARY:Radicale Seed Task",
      "PRIORITY:5",
      "STATUS:NEEDS-ACTION",
      "END:VTODO",
      "END:VCALENDAR",
    ].join("\r\n");

    const putTodo = await radicaleRequest(`${radicaleColUrl}${todoUid}.ics`, {
      method: "PUT",
      headers: { "Content-Type": "text/calendar; charset=utf-8" },
      body: todoIcs,
    });
    expect(putTodo.status).toBeLessThan(300);

    const recUid = `e2e-rec-vtodo-${randomUUID()}`;
    const recIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Kagelin E2E//EN",
      "BEGIN:VTODO",
      `UID:${recUid}`,
      `DTSTAMP:${y}${m}${d}T080000Z`,
      `DTSTART:${y}${m}${d}T090000Z`,
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:Radicale Recurring Task",
      "STATUS:NEEDS-ACTION",
      "END:VTODO",
      "END:VCALENDAR",
    ].join("\r\n");

    const putRec = await radicaleRequest(`${radicaleColUrl}${recUid}.ics`, {
      method: "PUT",
      headers: { "Content-Type": "text/calendar; charset=utf-8" },
      body: recIcs,
    });
    expect(putRec.status).toBeLessThan(300);
  });

  test.afterAll(async () => {
    if (radicaleColUrl) {
      await radicaleRequest(radicaleColUrl, { method: "DELETE" }).catch(
        () => {},
      );
    }
  });

  test("PushTargetCard protocol tabs (ntfy + webhook), persistence, and test dispatch without emoji tag", async ({
    page,
  }) => {
    const receivedRequests: Array<{
      url: string;
      headers: http.IncomingHttpHeaders;
      body: string;
    }> = [];

    const mockServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        receivedRequests.push({
          url: req.url ?? "/",
          headers: req.headers,
          body: Buffer.concat(chunks).toString("utf-8"),
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise<void>((resolve) =>
      mockServer.listen(0, "127.0.0.1", resolve),
    );
    const address = mockServer.address();
    if (!address || typeof address === "string") {
      throw new Error("Failed to bind mock push server");
    }
    const mockBase = `http://127.0.0.1:${address.port}`;

    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await signInSelfHosted(page, baseUrl);

      await page.goto(`${baseUrl}/settings?tab=preferences`, {
        waitUntil: "domcontentloaded",
      });
      await waitForBackAnchor(page, "/settings");

      const notifSection = page.getByRole("button", {
        name: /Notifications & Alerts/i,
      });
      await notifSection.click();

      await expect(
        page.getByText("Push Target (ntfy / Webhook)"),
      ).toBeVisible();

      const ntfyTab = page.getByRole("tab", { name: "ntfy" });
      const webhookTab = page.getByRole("tab", { name: "Webhook" });
      await expect(ntfyTab).toBeVisible();
      await expect(webhookTab).toBeVisible();

      await ntfyTab.click();
      await page.getByLabel("Endpoint URL").fill(`${mockBase}/kagelin-ntfy`);
      await page.getByLabel("Access Token (optional)").fill("ntfy-secret-123");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Push target saved")).toBeVisible({
        timeout: 10_000,
      });

      await page.getByRole("button", { name: /Send test/i }).click();
      await expect(
        page.getByText("Test notification sent to push target"),
      ).toBeVisible({ timeout: 10_000 });

      expect(receivedRequests.length).toBeGreaterThanOrEqual(1);
      const ntfyReq = receivedRequests[receivedRequests.length - 1];
      expect(ntfyReq.url).toBe("/kagelin-ntfy");
      expect(ntfyReq.headers.authorization).toBe("Bearer ntfy-secret-123");
      expect(ntfyReq.headers.tags).toBe("kagelin");
      expect(ntfyReq.headers["x-tags"]).toBeUndefined();

      await webhookTab.click();
      await page.getByLabel("Endpoint URL").fill(`${mockBase}/kagelin-webhook`);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Push target saved").last()).toBeVisible({
        timeout: 10_000,
      });

      await page.getByRole("button", { name: /Send test/i }).click();
      await expect(
        page.getByText("Test notification sent to push target").last(),
      ).toBeVisible({ timeout: 10_000 });

      const webhookReq = receivedRequests[receivedRequests.length - 1];
      expect(webhookReq.url).toBe("/kagelin-webhook");
      const parsedBody = JSON.parse(webhookReq.body) as { title?: string };
      expect(parsedBody.title).toBeTruthy();

      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForBackAnchor(page, "/settings");
      await page
        .getByRole("button", { name: /Notifications & Alerts/i })
        .click();
      await expect(page.getByLabel("Endpoint URL")).toHaveValue(
        `${mockBase}/kagelin-webhook`,
      );

      await page.getByRole("button", { name: /Remove/i }).click();
      await expect(page.getByText("Push target removed")).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      mockServer.close();
    }
  });

  test("WebDAV backup connection, upload, and restore against docker-compose.dev.yml webdav", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signInSelfHosted(page, baseUrl);

    await page.goto(`${baseUrl}/settings?tab=account`, {
      waitUntil: "domcontentloaded",
    });
    await waitForBackAnchor(page, "/settings");

    await page
      .getByRole("button", { name: /Backup & Data Portability/i })
      .click();
    await page.getByRole("tab", { name: "WebDAV" }).click();

    await page.locator("#webdav-url").fill(WEBDAV_URL);
    await page.locator("#webdav-user").fill(WEBDAV_USER);
    await page.locator("#webdav-pass").fill(WEBDAV_PASS);

    await page.getByRole("button", { name: /Test Connection/i }).click();
    await expect(page.getByText("Connected successfully")).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Back Up" }).click();
    await expect(page.getByText("Backed up to server")).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Restore" }).click();
    await expect(
      page.getByRole("heading", { name: "Replace your data?" }),
    ).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Replace" }).click();
    await expect(page.getByText(/Data restored from server/i)).toBeVisible({
      timeout: 15_000,
    });
  });

  test("Live Radicale CalDAV: connect, VEVENT + VTODO sync, RecurringCalDavBadge, DeleteProjectDialog, disconnect", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signInSelfHosted(page, baseUrl);

    await page.goto(`${baseUrl}/calendar`, { waitUntil: "domcontentloaded" });
    await waitForBackAnchor(page, "/calendar");

    await page.getByRole("button", { name: "Calendar options" }).click();
    await page.getByRole("menuitem", { name: "Manage Calendars" }).click();
    await expect(
      page.getByRole("heading", { name: "Connect Calendar" }),
    ).toBeVisible();

    await page.getByRole("button", { name: /CalDAV/i }).click();
    await expect(
      page.getByRole("heading", { name: "Connect CalDAV" }),
    ).toBeVisible();

    // Self-Hosted mode omits the Cloud transit consent checkbox
    await expect(
      page.getByRole("checkbox", {
        name: /CalDAV items traverse Kagelin's same-origin proxy/i,
      }),
    ).toHaveCount(0);

    const radioGroup = page.getByRole("radiogroup", {
      name: "Provider Preset",
    });
    await radioGroup.getByRole("radio", { name: "Radicale" }).click();
    await expect(page.getByLabel("Server URL")).toHaveValue(
      "http://localhost:5232",
    );
    await page.getByLabel("Username").fill(RADICALE_USER);
    await page.getByLabel("App Password").fill(RADICALE_PASS);
    await page.getByRole("button", { name: "Connect CalDAV" }).click();

    const colGroup = page.getByRole("group", {
      name: `E2E Radicale ${radicaleColSlug}`,
    });
    await expect(colGroup).toBeVisible({ timeout: 15_000 });

    const veventCheckbox = colGroup
      .locator("label", { hasText: /Calendar Events \(VEVENT\)/i })
      .getByRole("checkbox");
    const vtodoCheckbox = colGroup
      .locator("label", { hasText: /Tasks \(VTODO\)/i })
      .getByRole("checkbox");
    if ((await veventCheckbox.getAttribute("aria-checked")) !== "true") {
      await veventCheckbox.click();
    }
    if ((await vtodoCheckbox.getAttribute("aria-checked")) !== "true") {
      await vtodoCheckbox.click();
    }

    await page.getByRole("button", { name: /Save \d+ collection/i }).click();
    await expect(page.getByText(/CalDAV collections saved/i)).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Sync calendars" }).click();
    await expect(page.getByText("Radicale Seed Event").first()).toBeVisible({
      timeout: 20_000,
    });

    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({
      timeout: 15_000,
    });

    const projectLink = page.getByRole("link", {
      name: new RegExp(`E2E Radicale ${radicaleColSlug}`),
    });
    await expect(projectLink).toBeVisible({ timeout: 15_000 });
    const projectHref = await projectLink.getAttribute("href");
    expect(projectHref).toBeTruthy();
    await page.goto(`${baseUrl}${projectHref}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(page.getByText("Radicale Seed Task")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Radicale Recurring Task")).toBeVisible();
    await expect(page.getByText("Recurring CalDAV")).toBeVisible();

    await expect(async () => {
      await page.keyboard.press("n");
      await expect(page.getByRole("heading", { name: "New Task" })).toBeVisible(
        {
          timeout: 1000,
        },
      );
    }).toPass({ timeout: 10_000 });
    await page
      .getByPlaceholder("What needs to be done?")
      .fill("Kagelin Pushed VTODO");
    const taskDialog = page.getByRole("dialog");
    const inboxSelect = taskDialog
      .getByRole("combobox")
      .filter({ hasText: /Inbox/i });
    if ((await inboxSelect.count()) > 0) {
      await inboxSelect.first().click();
      await page
        .getByRole("option", {
          name: new RegExp(`E2E Radicale ${radicaleColSlug}`),
        })
        .click();
    }
    await page.getByRole("button", { name: /create task/i }).click();
    await page.getByRole("link", { name: "All Tasks" }).click();
    await expect(page.getByText("Kagelin Pushed VTODO")).toBeVisible({
      timeout: 10_000,
    });

    await page.goto(`${baseUrl}/calendar`, { waitUntil: "domcontentloaded" });
    await waitForBackAnchor(page, "/calendar");
    await page.getByRole("button", { name: "Sync calendars" }).click();

    await expect
      .poll(
        async () => {
          const res = await radicaleRequest(radicaleColUrl, {
            method: "REPORT",
            headers: {
              Depth: "1",
              "Content-Type": "application/xml; charset=utf-8",
            },
            body: `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop><D:getetag/><C:calendar-data/></D:prop>
  <C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VTODO"/></C:comp-filter></C:filter>
</C:calendar-query>`,
          });
          return await res.text();
        },
        { timeout: 15_000 },
      )
      .toContain("Kagelin Pushed VTODO");

    await page.route("**/api/v1/caldav/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/credentials")) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          code: "AUTH_FAILED",
          error: "CalDAV authentication failed",
        }),
      });
    });

    await page.getByRole("button", { name: "Sync calendars" }).click();
    await expect(
      page.getByText(/rejected your app password — sync is paused/i),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Update app password" }).click();
    await expect(
      page.getByRole("heading", { name: /Update App Password/i }),
    ).toBeVisible();
    await page.unroute("**/api/v1/caldav/**");
    await page.locator("#caldav-reconnect-password").fill(RADICALE_PASS);
    await page.getByRole("button", { name: "Save Password" }).click();
    await expect(
      page.getByText("App password updated — sync resumed"),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText(/rejected your app password — sync is paused/i),
    ).toHaveCount(0);

    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    const sidebarProjectLink = page.getByRole("link", {
      name: new RegExp(`E2E Radicale ${radicaleColSlug}`),
    });
    await expect(sidebarProjectLink).toBeVisible({ timeout: 15_000 });
    const sidebarItem = page.locator("li", { has: sidebarProjectLink }).first();
    await sidebarProjectLink.hover();
    await sidebarItem.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Delete Project" }).click();

    await expect(
      page.getByRole("heading", { name: "Delete Project" }),
    ).toBeVisible();
    await expect(
      page.getByText(/is synced with a CalDAV task list/i),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Delete remote tasks" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Unlink first" }).click();
    await expect(
      page.getByRole("heading", { name: "Delete Project" }),
    ).toHaveCount(0, { timeout: 15_000 });

    const postUnlinkReport = await radicaleRequest(radicaleColUrl, {
      method: "REPORT",
      headers: {
        Depth: "1",
        "Content-Type": "application/xml; charset=utf-8",
      },
      body: `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop><D:getetag/><C:calendar-data/></D:prop>
  <C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VTODO"/></C:comp-filter></C:filter>
</C:calendar-query>`,
    });
    expect(await postUnlinkReport.text()).toContain("Kagelin Pushed VTODO");

    await page.goto(`${baseUrl}/calendar`, { waitUntil: "domcontentloaded" });
    await waitForBackAnchor(page, "/calendar");
    await page.getByRole("button", { name: "Calendar options" }).click();
    await page.getByRole("menuitem", { name: "Manage Calendars" }).click();

    const disconnectButtons = page.getByRole("button", {
      name: new RegExp(`Disconnect E2E Radicale ${radicaleColSlug}`),
    });
    const count = await disconnectButtons.count();
    expect(count).toBeGreaterThanOrEqual(1); // VEVENT remains after Unlink first
    for (let i = 0; i < count; i++) {
      await disconnectButtons.first().click();
      await expect(
        page.getByText("CalDAV collection disconnected").first(),
      ).toBeVisible({ timeout: 10_000 });
    }
  });
});
