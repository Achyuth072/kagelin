import { test, expect, type Page } from "@playwright/test";

const GUEST_DATA_KEY = "kanso_guest_data_v11";
const UI_KEY = "kanso-ui-state";
const BOARD = '[data-testid="task-board-container"]';
const DRAWER = '[data-testid="board-overlay-drawer"]';

function buildGuestData() {
  const iso = new Date().toISOString();
  return {
    tasks: [
      {
        id: "task-p1",
        user_id: "guest",
        content: "Priority 1 Task",
        description: null,
        is_completed: false,
        completed_at: null,
        priority: 1,
        project_id: null,
        day_order: 0,
        created_at: iso,
        updated_at: iso,
        due_date: null,
        do_date: null,
        is_evening: false,
        parent_id: null,
        recurrence: null,
        recurring_series_id: null,
        google_event_id: null,
        google_etag: null,
      },
      {
        id: "task-p2",
        user_id: "guest",
        content: "Priority 2 Task",
        description: null,
        is_completed: false,
        completed_at: null,
        priority: 2,
        project_id: null,
        day_order: 1,
        created_at: iso,
        updated_at: iso,
        due_date: null,
        do_date: null,
        is_evening: false,
        parent_id: null,
        recurrence: null,
        recurring_series_id: null,
        google_event_id: null,
        google_etag: null,
      },
      {
        id: "task-done",
        user_id: "guest",
        content: "Completed Task",
        description: null,
        is_completed: true,
        completed_at: iso,
        priority: 4,
        project_id: null,
        day_order: 2,
        created_at: iso,
        updated_at: iso,
        due_date: null,
        do_date: null,
        is_evening: false,
        parent_id: null,
        recurrence: null,
        recurring_series_id: null,
        google_event_id: null,
        google_etag: null,
      },
    ],
    projects: [],
    habits: [],
    habit_entries: [],
    focus_logs: [],
    events: [],
    lastUpdated: iso,
  };
}

async function bootstrap(page: Page, groupBy: "none" | "priority") {
  await page.context().addCookies([
    {
      name: "kanso_guest_mode",
      value: "true",
      domain: "localhost",
      path: "/",
    },
  ]);

  await page.addInitScript(
    ([dataKey, uiKey, data, group]) => {
      localStorage.setItem("kanso_guest_mode", "true");
      localStorage.setItem(dataKey as string, JSON.stringify(data));
      localStorage.setItem(
        uiKey as string,
        JSON.stringify({
          state: { viewMode: "board", groupBy: group, sortBy: "custom" },
          version: 1,
        }),
      );
    },
    [GUEST_DATA_KEY, UI_KEY, buildGuestData(), groupBy] as const,
  );

  await page.goto("/");
}

test.describe("Tasks board overlay drawer horizontal scroll", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const groupBy of ["none", "priority"] as const) {
    test(`rightmost column can be scrolled clear of overlay drawer (groupBy=${groupBy})`, async ({
      page,
    }) => {
      await bootstrap(page, groupBy);

      const board = page.locator(BOARD);
      await expect(board).toBeVisible();

      await page.getByText("Priority 1 Task").click();
      const drawer = page.locator(DRAWER);
      await expect(drawer).toBeVisible();

      // Wait for drawer & padding transitions (200ms)
      await page.waitForTimeout(350);

      const metrics = await board.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
        const sections = Array.from(el.querySelectorAll("section"));
        const lastSection = sections[sections.length - 1];
        const drawerEl = document.querySelector(
          '[data-testid="board-overlay-drawer"]',
        );
        const boardRect = el.getBoundingClientRect();
        const lastRect = lastSection?.getBoundingClientRect();
        const drawerRect = drawerEl?.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return {
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          scrollLeft: el.scrollLeft,
          paddingRight: style.paddingRight,
          sectionCount: sections.length,
          boardRight: boardRect.right,
          lastColLeft: lastRect?.left ?? 0,
          lastColRight: lastRect?.right ?? 0,
          drawerLeft: drawerRect?.left ?? 0,
          drawerWidth: drawerRect?.width ?? 0,
        };
      });

      expect(metrics.lastColRight).toBeLessThanOrEqual(metrics.drawerLeft);
    });
  }

  test("clicking the horizontal scrollbar does not close the overlay drawer", async ({
    page,
  }) => {
    await bootstrap(page, "priority");

    const board = page.locator(BOARD);
    await expect(board).toBeVisible();

    await page.getByText("Priority 1 Task").click();
    const drawer = page.locator(DRAWER);
    await expect(drawer).toBeVisible();
    await page.waitForTimeout(350);

    const box = await board.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: rect.left,
        bottom: rect.bottom,
      };
    });

    await page.mouse.click(box.left + 100, box.bottom - 3);
    await expect(drawer).toBeVisible();
  });
});
