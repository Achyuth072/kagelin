import { test, expect, type Page } from "@playwright/test";
import { seedGuestMode, waitForBackAnchor } from "./support/guest-mode";

function formatLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function openBackupSettingsSection(page: Page) {
  await page.goto("http://localhost:3000/settings?tab=account", {
    waitUntil: "domcontentloaded",
  });
  await waitForBackAnchor(page, "/settings");

  const sectionToggle = page.getByRole("button", {
    name: /Backup & Data Portability/i,
  });
  await expect(sectionToggle).toBeVisible({ timeout: 15000 });
  const expanded = await sectionToggle.getAttribute("aria-expanded");
  if (expanded !== "true") {
    await sectionToggle.click();
  }

  const exportBtn = page.getByRole("button", { name: "Export Vault (ZIP)" });
  if (!(await exportBtn.isVisible().catch(() => false))) {
    const localTab = page.getByRole("tab", { name: /Local/i });
    if (await localTab.isVisible().catch(() => false)) {
      await localTab.click();
    }
  }
  await expect(exportBtn).toBeVisible({ timeout: 15000 });
  await expect(exportBtn).toBeEnabled({ timeout: 15000 });
}

test.describe("Local-first Notes & Vault", () => {
  test.describe.configure({ timeout: 60000 });

  test("Daily Note entry points, autosave, Markdown preview, calendar ink dot, and empty-note deletion", async ({
    page,
  }) => {
    const todayKey = formatLocalDateKey();
    const todayDayNum = String(new Date().getDate());

    await seedGuestMode(page, "http://localhost:3000/");

    const briefStrip = page.getByTestId("daily-brief-strip");
    await expect(briefStrip).toBeVisible({ timeout: 15000 });

    // Open a task inspector first to verify mutual exclusivity with Daily Note.
    const firstTask = page
      .locator('[role="checkbox"]')
      .first()
      .locator("xpath=ancestor::div[contains(@class, 'group/')][1]");
    if (await firstTask.isVisible().catch(() => false)) {
      await firstTask.click();
      await expect(
        page.getByRole("button", { name: "Close task details" }),
      ).toBeVisible({ timeout: 5000 });
    }

    // Open today's Daily Note from DailyBriefStrip.
    const dailyNotePill = briefStrip.getByRole("button", {
      name: /Daily Note/i,
    });
    await dailyNotePill.click();
    await expect(dailyNotePill).toHaveAttribute("aria-pressed", "true");

    const inspector = page.getByTestId("daily-note-inspector");
    await expect(inspector).toBeVisible({ timeout: 10000 });
    await expect(
      page.getByRole("button", { name: "Close task details" }),
    ).toBeHidden();

    // Write Markdown and wait for autosave.
    const editor = inspector.locator("textarea");
    await expect(editor).toBeVisible();
    await editor.fill("# Daily E2E\n\nSaved from **Home**");
    await expect(inspector.getByTestId("note-footer")).toContainText("Saved", {
      timeout: 10000,
    });
    await expect(
      dailyNotePill.getByTestId("daily-note-saved-dot"),
    ).toBeVisible();

    // Toggle safe Markdown preview and back.
    await inspector.getByRole("button", { name: "Preview" }).click();
    const preview = inspector.getByTestId("note-preview");
    await expect(preview).toBeVisible();
    await expect(preview.locator("h1")).toHaveText("Daily E2E");
    await expect(preview.locator("strong")).toHaveText("Home");
    await inspector.getByRole("button", { name: "Edit" }).click();
    await expect(editor).toBeVisible();

    // Open Close the Day (DayCutDialog) and verify Step 1 Daily Note is collapsed by default.
    await briefStrip.getByRole("button", { name: /Close the Day/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 10000 });
    const reflectionToggle = dialog.getByRole("button", {
      name: /Add a daily reflection/i,
    });
    await expect(reflectionToggle).toHaveAttribute("aria-expanded", "false");
    await reflectionToggle.click();
    await expect(reflectionToggle).toHaveAttribute("aria-expanded", "true");
    await expect(dialog.locator("textarea")).toHaveValue(
      "# Daily E2E\n\nSaved from **Home**",
      { timeout: 10000 },
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Navigate to /calendar and switch to Month view to check ink dot & date-number navigation.
    await page.goto("http://localhost:3000/calendar", {
      waitUntil: "domcontentloaded",
    });
    await waitForBackAnchor(page, "/calendar");

    const monthBtn = page.getByRole("tab", { name: /^Month$/i });
    if (await monthBtn.isVisible().catch(() => false)) {
      await monthBtn.click();
    } else {
      const monthButton = page.getByRole("button", { name: /^Month$/i });
      if (await monthButton.isVisible().catch(() => false)) {
        await monthButton.click();
      }
    }

    const calTrigger = page.getByTestId(`daily-note-trigger-${todayKey}`);
    await expect(calTrigger).toBeVisible({ timeout: 15000 });
    await expect(calTrigger).toHaveAttribute("data-daily-note-saved", "true");
    await expect(calTrigger.getByTestId("daily-note-saved-dot")).toBeVisible();

    // Clicking the date number navigates to Day view rather than opening the Daily Note.
    const dayCell = calTrigger.locator("xpath=ancestor::div[1]");
    const dateNumberBtn = dayCell.getByRole("button", {
      name: new RegExp(`^${todayDayNum}$`),
    });
    await dateNumberBtn.click();
    await expect(page.getByTestId("daily-note-inspector")).toBeHidden();

    // Open today's Daily Note from calendar trigger, clear it, and confirm ink dot disappears.
    await expect(calTrigger).toBeVisible({ timeout: 10000 });
    await calTrigger.click();
    const calInspector = page.getByTestId("daily-note-inspector");
    await expect(calInspector).toBeVisible({ timeout: 10000 });
    const calEditor = calInspector.locator("textarea");
    await expect(calEditor).toHaveValue("# Daily E2E\n\nSaved from **Home**", {
      timeout: 10000,
    });
    await calEditor.fill("");
    await expect(calTrigger).toHaveAttribute("data-daily-note-saved", "false", {
      timeout: 10000,
    });
    await expect(calTrigger.getByTestId("daily-note-saved-dot")).toBeHidden();
  });

  test("Notes workspace CRUD, Periodic Notes, search, and Vault ZIP export/import round-trip", async ({
    page,
  }, testInfo) => {
    const weeklyNeedle = "WeeklyReviewToken123";
    const noteTitle = "Project Alpha Plan";
    const noteNeedle = "UniqueSearchNeedle456";

    await seedGuestMode(page, "http://localhost:3000/notes");

    const workspace = page.getByTestId("notes-workspace");
    await expect(workspace).toBeVisible({ timeout: 15000 });

    // Tabs: Daily | Periodic | Notes
    const filterList = page.getByRole("tablist", { name: "Note type filter" });
    await expect(filterList.getByRole("tab", { name: "Daily" })).toBeVisible();
    await expect(
      filterList.getByRole("tab", { name: "Periodic" }),
    ).toBeVisible();
    await expect(filterList.getByRole("tab", { name: "Notes" })).toBeVisible();

    // Create a Weekly Periodic Note
    await filterList.getByRole("tab", { name: "Periodic" }).click();
    await page.getByRole("button", { name: "This Week" }).click();
    const periodicEditor = workspace.locator("textarea");
    await expect(periodicEditor).toBeVisible({ timeout: 10000 });
    await periodicEditor.fill(`# Weekly\n\nFocus: ${weeklyNeedle}`);
    await expect(workspace.getByTestId("note-footer")).toContainText("Saved", {
      timeout: 10000,
    });

    // Create a standalone Note
    await filterList.getByRole("tab", { name: "Notes" }).click();
    await page.getByRole("button", { name: "New Note" }).click();
    const titleInput = page.getByRole("textbox", { name: "Note title" });
    await expect(titleInput).toBeVisible({ timeout: 10000 });
    await titleInput.fill(noteTitle);
    await titleInput.press("Enter");
    const noteEditor = workspace.locator("textarea");
    await noteEditor.fill(`Notes body with ${noteNeedle}`);
    await expect(workspace.getByTestId("note-footer")).toContainText("Saved", {
      timeout: 10000,
    });

    // Search in NotesList for standalone note and weekly periodic note
    const searchbox = page.getByRole("searchbox", { name: "Search notes" });
    await searchbox.fill(noteNeedle);
    await expect(
      page.getByRole("complementary", { name: "Notes list" }),
    ).toContainText(noteTitle, { timeout: 10000 });

    await searchbox.fill(weeklyNeedle);
    await expect(
      page.getByRole("complementary", { name: "Notes list" }),
    ).toContainText(/Week/i, { timeout: 10000 });
    await page.getByRole("button", { name: "Clear search" }).click();

    // Export Vault ZIP from Settings → Backup & Sync
    await openBackupSettingsSection(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export Vault (ZIP)" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.zip$/i);
    const zipPath = testInfo.outputPath("vault-backup.zip");
    await download.saveAs(zipPath);

    // Delete the standalone note in /notes
    await page.goto("http://localhost:3000/notes", {
      waitUntil: "domcontentloaded",
    });
    await waitForBackAnchor(page, "/notes");
    await page
      .getByRole("tablist", { name: "Note type filter" })
      .getByRole("tab", { name: "Notes" })
      .click();
    const notesList = page.getByRole("complementary", { name: "Notes list" });
    await notesList
      .getByRole("button", { name: new RegExp(noteTitle) })
      .click();
    await page.getByRole("button", { name: "Delete note" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(notesList).not.toContainText(noteTitle, { timeout: 10000 });

    // Re-import the Vault ZIP in Settings → Backup & Sync (Merge)
    await openBackupSettingsSection(page);
    const fileInput = page.locator('input[aria-label="Import Vault ZIP file"]');
    await fileInput.setInputFiles(zipPath);
    await expect(page.getByText(/Merged Vault/i)).toBeVisible({
      timeout: 15000,
    });

    // Verify standalone note is restored with its body
    await page.goto("http://localhost:3000/notes", {
      waitUntil: "domcontentloaded",
    });
    await waitForBackAnchor(page, "/notes");
    await page
      .getByRole("tablist", { name: "Note type filter" })
      .getByRole("tab", { name: "Notes" })
      .click();
    const restoredList = page.getByRole("complementary", {
      name: "Notes list",
    });
    await expect(restoredList).toContainText(noteTitle, { timeout: 10000 });
    await restoredList
      .getByRole("button", { name: new RegExp(noteTitle) })
      .click();
    await expect(
      page.getByTestId("notes-workspace").locator("textarea"),
    ).toHaveValue(`Notes body with ${noteNeedle}`, { timeout: 10000 });
  });

  test("Mobile navigation reaches /notes via header menu and sidebar drawer with 5-slot MobileNav intact", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedGuestMode(page, "http://localhost:3000/");

    const mobileNav = page.getByRole("navigation", {
      name: "Primary navigation",
    });
    await expect(mobileNav).toBeVisible({ timeout: 15000 });
    await expect(mobileNav.locator("a, button")).toHaveCount(5);

    // Reach /notes via Header "More options" menu
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Notes" }).click();
    await expect(page).toHaveURL(/\/notes/);
    await expect(page.getByTestId("notes-workspace")).toBeVisible({
      timeout: 15000,
    });
    await expect(mobileNav.locator("a, button")).toHaveCount(5);

    // Return home and reach /notes via Sidebar drawer
    await page.goto("http://localhost:3000/", {
      waitUntil: "domcontentloaded",
    });
    await expect(mobileNav).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Toggle Sidebar" }).click();
    await page.getByRole("link", { name: "Notes" }).click();
    await expect(page).toHaveURL(/\/notes/);
    await expect(page.getByTestId("notes-workspace")).toBeVisible({
      timeout: 15000,
    });
    await expect(mobileNav.locator("a, button")).toHaveCount(5);

    // On mobile, opening Today places the Day Ledger below the editor so it doesn't crowd above the keyboard
    await page.getByRole("button", { name: "Today" }).click();
    const editor = page.getByTestId("notes-workspace").locator("textarea");
    const ledger = page
      .getByTestId("notes-ledger-inline")
      .getByTestId("day-ledger-panel");
    await expect(editor).toBeVisible({ timeout: 10000 });
    await expect(ledger).toBeVisible({ timeout: 10000 });
    const editorBox = await editor.boundingBox();
    const ledgerBox = await ledger.boundingBox();
    expect(editorBox).not.toBeNull();
    expect(ledgerBox).not.toBeNull();
    expect(ledgerBox!.y).toBeGreaterThanOrEqual(
      editorBox!.y + editorBox!.height - 1,
    );
  });
});
