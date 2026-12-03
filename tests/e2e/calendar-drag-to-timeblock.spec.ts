import { test, expect } from "@playwright/test";
import { seedGuestState, waitForBackAnchor } from "./support/guest-mode";

const TASK_ID = "e2e-drag-task-1";
const TASK_TITLE = "Timeblock draft spec";

test.describe("Calendar drag-to-timeblock (xl+)", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Desktop xl+ drag-to-timeblock runs on Chromium",
  );

  test.use({ viewport: { width: 1440, height: 900 } });

  test("open Task Rail -> drag task onto time slot -> open Dual-Sheet Inspector -> Undo", async ({
    page,
  }) => {
    await seedGuestState(page, "http://localhost:3000");
    await page.addInitScript(
      ({ taskId, taskTitle }) => {
        const now = new Date().toISOString();
        const existing = JSON.parse(
          localStorage.getItem("kanso_guest_data_v11") ?? "{}",
        );
        const tasks = Array.isArray(existing.tasks) ? existing.tasks : [];
        if (!tasks.some((t: { id?: string }) => t.id === taskId)) {
          tasks.push({
            id: taskId,
            user_id: "guest",
            project_id: null,
            parent_id: null,
            content: taskTitle,
            description: null,
            priority: 4,
            due_date: null,
            do_date: null,
            is_evening: false,
            is_completed: false,
            completed_at: null,
            day_order: 0,
            recurrence: null,
            recurring_series_id: null,
            google_event_id: null,
            google_etag: null,
            created_at: now,
            updated_at: now,
          });
        }
        localStorage.setItem(
          "kanso_guest_data_v11",
          JSON.stringify({
            projects: [],
            habits: [],
            habit_entries: [],
            focus_logs: [],
            events: [],
            ...existing,
            tasks,
            lastUpdated: now,
          }),
        );
      },
      { taskId: TASK_ID, taskTitle: TASK_TITLE },
    );

    await page.goto("http://localhost:3000/calendar", {
      waitUntil: "domcontentloaded",
    });
    await waitForBackAnchor(page, "/calendar");

    // Ensure we are on Day view so the Task Rail toggle is available
    const railToggle = page.getByTestId("calendar-task-rail-toggle");
    if (!(await railToggle.isVisible())) {
      await page.getByRole("combobox").first().click();
      await page.getByRole("option", { name: /^Day$/i }).click();
    }
    await expect(railToggle).toBeVisible();

    // Open the Task Rail if not already open
    if ((await railToggle.getAttribute("aria-pressed")) !== "true") {
      await railToggle.click();
    }

    const railItem = page.getByTestId(`calendar-task-rail-item-${TASK_ID}`);
    await expect(railItem).toBeVisible();
    // Wait for the 200ms rail width transition to finish before measuring
    await expect
      .poll(async () => (await railItem.boundingBox())?.width ?? 0)
      .toBeGreaterThan(150);

    const dropzone = page.getByTestId("day-column-dropzone").first();
    await expect(dropzone).toBeVisible();

    // Perform pointer drag from Task Rail item onto the visible middle of the day column
    const sourceBox = await railItem.boundingBox();
    const targetBox = await dropzone.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();

    const startX = sourceBox!.x + sourceBox!.width / 2;
    const startY = sourceBox!.y + sourceBox!.height / 2;
    const dropX = targetBox!.x + targetBox!.width / 2;
    const dropY = 420;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 12, startY, { steps: 3 });
    await page.mouse.move(dropX, dropY, { steps: 12 });
    await page.mouse.up();

    // Task disappears from Task Rail and appears as a timeblock on the grid
    await expect(railItem).toBeHidden();
    const timeblock = page
      .locator('[data-calendar-item="true"]')
      .filter({ hasText: TASK_TITLE })
      .first();
    await expect(timeblock).toBeVisible();

    // Click resulting block to open the Dual-Sheet Inspector
    await timeblock.click();
    const inspector = page.getByTestId("docked-calendar-inspector");
    await expect(inspector).toBeVisible();
    await expect(inspector.locator("input, textarea").first()).toHaveValue(
      TASK_TITLE,
    );

    // Dismiss inspector via Escape
    await page.keyboard.press("Escape");
    await expect(inspector).toHaveCSS("opacity", "0");

    // Click Undo on the Sonner toast to restore prior do_date (null)
    const undoButton = page.getByRole("button", { name: "Undo" });
    await expect(undoButton).toBeVisible();
    await undoButton.click();

    // Task returns to the Task Rail and timeblock disappears from the grid
    await expect(railItem).toBeVisible();
    await expect(timeblock).toBeHidden();
  });
});
