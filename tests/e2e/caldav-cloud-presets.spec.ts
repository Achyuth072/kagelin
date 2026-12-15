import { test, expect, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { seedGuestMode, waitForBackAnchor } from "./support/guest-mode";
import {
  adminClient,
  createConfirmedTestAccount,
  deleteTestAccount,
  signInWithPasswordUI,
  type TestAccount,
} from "./support/testAccount";

const PASSPHRASE = "a very strong test passphrase 42";

async function completePassphraseSetup(page: Page) {
  await expect(page.getByText("Protect your content")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByRole("button", { name: "Set passphrase" }).click();
  await expect(page.getByText("Save your recovery code")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("checkbox").click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Encrypting your content")).not.toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("heading", { name: /^Good / })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("CalDAV & Calendar Connect UI (Guest Mode)", () => {
  test("hides Connect Calendar button in Guest mode", async ({ page }) => {
    await seedGuestMode(page, "http://localhost:3000/calendar");
    await expect(
      page.getByRole("button", { name: /connect calendar/i }),
    ).toHaveCount(0);
  });
});

test.describe("CalDAV Presets, Consent & SSRF Guard (Cloud Mode)", () => {
  test.setTimeout(180_000);

  let admin: SupabaseClient;
  let account: TestAccount;

  test.beforeEach(async () => {
    admin = adminClient();
    account = await createConfirmedTestAccount(admin);
  });

  test.afterEach(async () => {
    await deleteTestAccount(admin, account.id);
  });

  test("verifies all 5 CalDAV presets, keyboard navigation, Cloud consent, and SSRF rejection", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signInWithPasswordUI(page, account);
    await completePassphraseSetup(page);

    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    await waitForBackAnchor(page, "/calendar");
    const optionsBtn = page.getByRole("button", { name: "Calendar options" });
    await expect(optionsBtn).toBeVisible({ timeout: 20_000 });
    await optionsBtn.click();

    const manageCalendarsItem = page.getByRole("menuitem", {
      name: "Manage Calendars",
    });
    await expect(manageCalendarsItem).toBeVisible();
    await manageCalendarsItem.click();

    await expect(
      page.getByRole("heading", { name: "Connect Calendar" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Google/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Outlook/i })).toBeVisible();

    const caldavBtn = page.getByRole("button", { name: /CalDAV/i });
    await expect(caldavBtn).toBeVisible();
    await caldavBtn.click();

    await expect(
      page.getByRole("heading", { name: "Connect CalDAV" }),
    ).toBeVisible();

    const radioGroup = page.getByRole("radiogroup", {
      name: "Provider Preset",
    });
    await expect(radioGroup).toBeVisible();

    const icloudRadio = radioGroup.getByRole("radio", { name: "iCloud" });
    await expect(icloudRadio).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/Apple Account email/i)).toBeVisible();
    await expect(
      page.getByText("Server: https://caldav.icloud.com"),
    ).toBeVisible();
    await expect(page.getByLabel("Server URL")).toHaveCount(0);

    await icloudRadio.focus();
    await page.keyboard.press("ArrowRight");
    const fastmailRadio = radioGroup.getByRole("radio", { name: "Fastmail" });
    await expect(fastmailRadio).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/Fastmail email/i)).toBeVisible();
    await expect(
      page.getByText("Server: https://caldav.fastmail.com"),
    ).toBeVisible();
    await expect(page.getByLabel("Server URL")).toHaveCount(0);

    await page.keyboard.press("ArrowRight");
    const nextcloudRadio = radioGroup.getByRole("radio", { name: "Nextcloud" });
    await expect(nextcloudRadio).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/Nextcloud Settings/i)).toBeVisible();
    const serverUrlInput = page.getByLabel("Server URL");
    await expect(serverUrlInput).toBeVisible();
    await expect(serverUrlInput).toHaveValue("https://");
    await expect(serverUrlInput).toHaveAttribute(
      "placeholder",
      "https://cloud.example.com/remote.php/dav",
    );

    await page.keyboard.press("ArrowRight");
    const radicaleRadio = radioGroup.getByRole("radio", { name: "Radicale" });
    await expect(radicaleRadio).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByText(/KAGELIN_CALDAV_ALLOW_PRIVATE_IPS=true/i),
    ).toBeVisible();
    await expect(serverUrlInput).toHaveValue("http://localhost:5232");

    await page.keyboard.press("ArrowRight");
    const customRadio = radioGroup.getByRole("radio", { name: "Custom" });
    await expect(customRadio).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/RFC 4791 CalDAV server URL/i)).toBeVisible();
    await expect(serverUrlInput).toHaveValue("https://");

    await radicaleRadio.click();
    await page.getByLabel("Username").fill("kanso");
    await page.getByLabel("App Password").fill("zen123");

    const submitBtn = page.getByRole("button", { name: "Connect CalDAV" });
    await expect(submitBtn).toBeDisabled();

    await page
      .getByRole("checkbox", {
        name: /CalDAV items traverse Kagelin's same-origin proxy/i,
      })
      .click();
    await expect(submitBtn).toBeEnabled();

    await submitBtn.click();

    // Cloud mode has allowPrivateIps: false -> must reject localhost:5232
    await expect(page.getByRole("alert")).toBeVisible({ timeout: 15_000 });
  });
});
