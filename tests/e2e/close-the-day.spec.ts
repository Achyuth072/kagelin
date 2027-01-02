import { expect, test } from "@playwright/test";
import { seedGuestMode } from "./support/guest-mode";

test.describe("Close the Day — Closure Feel & Post-Close State", () => {
  test("full ritual -> full-canvas rest -> reload persistence -> folio receipt -> edit anchors -> re-run", async ({
    page,
    isMobile,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await seedGuestMode(page, "http://localhost:3000/");
    // Ensure clean uiStore state for dayClosedDate
    await page.evaluate(() => {
      localStorage.removeItem("kanso-ui-storage");
    });
    await page.reload({ waitUntil: "domcontentloaded" });

    // 1. Open Close the Day from DailyBriefStrip
    const briefStrip = page.getByTestId("daily-brief-strip");
    await expect(briefStrip).toBeVisible({ timeout: 15000 });

    const closeBtn = briefStrip.getByRole("button", { name: "Close the Day" });
    await expect(closeBtn).toBeVisible();
    await closeBtn.click();

    // 2. Step 1: Review your day -> Continue
    await expect(
      page.getByRole("heading", { name: "Review your day." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();

    // 3. Step 2: Triage unfinished work -> Move remaining to Tomorrow/Today
    await expect(
      page.getByRole("heading", { name: "Triage unfinished work." }),
    ).toBeVisible();

    // Triage all tasks to Tomorrow so 0 remain for today
    const tomorrowBtn = page.getByRole("button", { name: /^Tomorrow/ });
    for (let i = 0; i < 12; i++) {
      if (!(await tomorrowBtn.isVisible().catch(() => false))) break;
      await tomorrowBtn.click();
      await page.waitForTimeout(120);
    }

    // Wait for auto-advance or Continue button
    const step2Continue = page.getByRole("button", { name: "Continue" });
    if (await step2Continue.isVisible({ timeout: 2000 }).catch(() => false)) {
      await step2Continue.click();
    }

    // 4. Step 3: Pick tomorrow's anchor -> Close the Day
    await expect(
      page.getByRole("heading", { name: "Pick tomorrow's anchor." }),
    ).toBeVisible();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close the Day" })
      .click();

    // 5. Fresh Close -> Full-Canvas Rest
    const fullCanvas = page.getByTestId("day-closed-full-canvas");
    await expect(fullCanvas).toBeVisible({ timeout: 10000 });
    await expect(
      fullCanvas.getByRole("heading", { name: "You're done for today." }),
    ).toBeVisible();

    // Check overflow on full canvas
    const hasOverflow = await fullCanvas.evaluate(
      (el) => el.scrollWidth > el.clientWidth,
    );
    expect(hasOverflow).toBe(false);

    // Check mobile vs desktop specific details
    const kbHint = fullCanvas.getByText("Press Enter or Esc to dismiss");
    const closeX = fullCanvas.getByRole("button", { name: "Close" });
    await expect(closeX).toBeVisible();
    const closeBox = await closeX.boundingBox();
    expect(Math.round(closeBox?.width ?? 0)).toBeGreaterThanOrEqual(44);
    expect(Math.round(closeBox?.height ?? 0)).toBeGreaterThanOrEqual(44);

    if (isMobile) {
      await expect(kbHint).toBeHidden();
      await expect
        .poll(async () => {
          const box = await fullCanvas
            .getByRole("button", { name: "Return to workspace" })
            .boundingBox();
          return box?.height ?? 0;
        })
        .toBeGreaterThanOrEqual(44);
    } else {
      await expect(kbHint).toBeVisible();
    }

    // Dismiss via Return to workspace (or X on mobile)
    if (isMobile) {
      await closeX.click();
    } else {
      await page.keyboard.press("Enter");
    }
    await expect(fullCanvas).toBeHidden();

    // 6. Settled matte pill in DailyBriefStrip
    const settledPill = briefStrip.getByRole("button", {
      name: /^Day closed/,
    });
    await expect(settledPill).toBeVisible();

    // 7. Reload persistence
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page
        .getByTestId("daily-brief-strip")
        .getByRole("button", { name: /^Day closed/ }),
    ).toBeVisible({ timeout: 15000 });

    // 8. Reopen -> Compact Folio Receipt (NOT Full-Canvas)
    await page
      .getByTestId("daily-brief-strip")
      .getByRole("button", { name: /^Day closed/ })
      .click();

    const folio = page.getByTestId("day-closed-folio");
    await expect(folio).toBeVisible();
    await expect(page.getByTestId("day-closed-full-canvas")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Day closed." }),
    ).toHaveCount(1);

    const folioOverflow = await folio.evaluate(
      (el) => el.scrollWidth > el.clientWidth,
    );
    expect(folioOverflow).toBe(false);

    if (isMobile) {
      const doneBox = await folio
        .getByRole("button", { name: "Done" })
        .boundingBox();
      expect(doneBox?.height).toBeGreaterThanOrEqual(44);
    }

    // Expand "Edit or re-run"
    await folio.getByRole("button", { name: "Edit or re-run" }).click();
    const editAnchorsBtn = folio.getByRole("button", {
      name: "Edit tomorrow's anchors",
    });
    const rerunBtn = folio.getByRole("button", { name: "Re-run ritual" });
    await expect(editAnchorsBtn).toBeVisible();
    await expect(rerunBtn).toBeVisible();

    if (isMobile) {
      const editBox = await editAnchorsBtn.boundingBox();
      const rerunBox = await rerunBtn.boundingBox();
      expect(editBox?.height).toBeGreaterThanOrEqual(44);
      expect(rerunBox?.height).toBeGreaterThanOrEqual(44);
    }

    // 9. Edit tomorrow's anchors -> deselect all (0-anchor close)
    await editAnchorsBtn.click();
    await expect(
      page.getByRole("heading", { name: "Pick tomorrow's anchor." }),
    ).toBeVisible();

    // Deselect any selected anchor buttons (aria-pressed="true")
    const selectedAnchors = page
      .getByRole("dialog")
      .locator('button[aria-pressed="true"]');
    const selectedCount = await selectedAnchors.count();
    for (let i = 0; i < selectedCount; i++) {
      await selectedAnchors.first().click();
    }
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close the Day" })
      .click();

    await expect(page.getByTestId("day-closed-full-canvas")).toBeVisible();
    await expect(
      page
        .getByTestId("day-closed-full-canvas")
        .getByText("No anchors picked for tomorrow."),
    ).toBeVisible();

    // Dismiss via Return to workspace
    await page
      .getByTestId("day-closed-full-canvas")
      .getByRole("button", { name: "Return to workspace" })
      .click();
    await expect(page.getByTestId("day-closed-full-canvas")).toBeHidden();

    // 10. Desktop Ctrl+K re-entry opens Folio Receipt
    if (!isMobile) {
      await page.keyboard.press("Control+k");
      const cmdInput = page.getByRole("combobox");
      await expect(cmdInput).toBeVisible();
      await cmdInput.fill("Close the Day");
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("day-closed-folio")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("day-closed-folio")).toBeHidden();
    }

    expect(pageErrors).toEqual([]);
  });
});
