import { test, expect, type Page } from "@playwright/test";

/**
 * Board view at a phone viewport — see ADR 0007. Columns are 85vw, so a card
 * only reaches the next column via edge auto-scroll, which needs the board to
 * actually overflow.
 *
 * Aimed at mobile-webkit: Chromium tolerated snap during a drag when this was
 * written, so the snap assertion pins the decision rather than a reproduced bug.
 */

const GUEST_DATA_KEY = "kanso_guest_data_v11";
const UI_KEY = "kanso-ui-state";
const BOARD = '[data-testid="task-board-container"]';

function buildGuestData(taskCount: number) {
  const iso = new Date().toISOString();
  return {
    tasks: Array.from({ length: taskCount }, (_, i) => ({
      id: `task-${i}`,
      user_id: "guest",
      content: `Task ${i}`,
      description: null,
      is_completed: false,
      completed_at: null,
      priority: 4,
      project_id: null,
      day_order: i,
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
    })),
    projects: [],
    habits: [],
    habit_entries: [],
    focus_logs: [],
    events: [],
    lastUpdated: iso,
  };
}

async function bootstrap(
  page: Page,
  viewMode: "board" | "list",
  taskCount = 6,
) {
  await page.context().addCookies([
    {
      name: "kanso_guest_mode",
      value: "true",
      domain: "localhost",
      path: "/",
    },
  ]);

  await page.addInitScript(
    ([dataKey, uiKey, data, mode]) => {
      localStorage.setItem("kanso_guest_mode", "true");
      localStorage.setItem(dataKey as string, JSON.stringify(data));
      localStorage.setItem(
        uiKey as string,
        JSON.stringify({
          state: { viewMode: mode, groupBy: "none", sortBy: "custom" },
          version: 1,
        }),
      );
    },
    [GUEST_DATA_KEY, UI_KEY, buildGuestData(taskCount), viewMode] as const,
  );

  await page.goto("/");
}

async function dispatchTouch(
  page: Page,
  type: "touchstart" | "touchmove" | "touchend",
  x: number,
  y: number,
) {
  await page.evaluate(
    ({ type, x, y }) => {
      const win = window as unknown as { __e2eTouchTarget?: Element | null };
      const target =
        type === "touchstart"
          ? (document.elementFromPoint(x, y) ?? document.body)
          : (win.__e2eTouchTarget ?? document.body);
      if (type === "touchstart") win.__e2eTouchTarget = target;
      if (type === "touchend") win.__e2eTouchTarget = null;

      let touch: Touch;
      if (typeof Touch === "function") {
        try {
          touch = new Touch({
            identifier: 1,
            target,
            clientX: x,
            clientY: y,
            pageX: x,
            pageY: y,
          });
        } catch {
          touch = {
            identifier: 1,
            target,
            clientX: x,
            clientY: y,
            pageX: x,
            pageY: y,
            screenX: x,
            screenY: y,
            radiusX: 1,
            radiusY: 1,
            rotationAngle: 0,
            force: 1,
          } as unknown as Touch;
        }
      } else {
        touch = {
          identifier: 1,
          target,
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
        } as unknown as Touch;
      }

      const touches = type === "touchend" ? [] : [touch];
      let event: Event;
      try {
        event = new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        });
      } catch {
        // WebKit throws on new TouchEvent(); @dnd-kit falls back to clientX/clientY when !(event instanceof TouchEvent).
        event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", { value: touches });
        Object.defineProperty(event, "targetTouches", { value: touches });
        Object.defineProperty(event, "changedTouches", { value: [touch] });
        Object.defineProperty(event, "clientX", { value: x });
        Object.defineProperty(event, "clientY", { value: y });
      }
      target.dispatchEvent(event);
    },
    { type, x, y },
  );
}

test.describe("Tasks board on mobile", () => {
  test.skip(
    ({ viewport }) => (viewport?.width ?? 0) > 500,
    "mobile viewport only",
  );

  test("Board is reachable from the view switcher", async ({ page }) => {
    await bootstrap(page, "list");

    const boardTab = page.getByRole("tab", { name: /board/i });
    await expect(boardTab).toBeVisible({ timeout: 15000 });

    await boardTab.click();
    await expect(page.locator(BOARD)).toBeVisible();
  });

  test("renders both fallback columns when Evening is empty", async ({
    page,
  }) => {
    await bootstrap(page, "board");
    await expect(page.locator(BOARD)).toBeVisible({ timeout: 15000 });

    await expect(page.getByRole("heading", { name: /^Tasks/ })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^This Evening/ }),
    ).toBeVisible();
  });

  test("suspends scroll-snap while a card is being dragged", async ({
    page,
  }) => {
    await bootstrap(page, "board");
    const board = page.locator(BOARD);
    await expect(board).toBeVisible({ timeout: 15000 });

    await expect(board).toHaveClass(/snap-mandatory/);

    const card = page.getByText("Task 0", { exact: true }).first();
    const box = await card.boundingBox();
    if (!box) throw new Error("no bounding box for Task 0");
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await dispatchTouch(page, "touchstart", cx, cy);
    // Satisfy TouchSensor's 300ms hold activation delay on coarse-pointer viewports.
    await page.waitForTimeout(350);
    await dispatchTouch(page, "touchmove", cx + 12, cy);

    await expect(board).not.toHaveClass(/snap-mandatory/);

    await dispatchTouch(page, "touchend", cx + 12, cy);
    await expect(board).toHaveClass(/snap-mandatory/);
  });

  test("auto-scrolls toward the next column during a cross-column drag", async ({
    page,
  }) => {
    await bootstrap(page, "board");
    const board = page.locator(BOARD);
    await expect(board).toBeVisible({ timeout: 15000 });

    const startScroll = await board.evaluate((el) => el.scrollLeft);

    const card = page.getByText("Task 0", { exact: true }).first();
    const box = await card.boundingBox();
    if (!box) throw new Error("no bounding box for Task 0");
    const cy = box.y + box.height / 2;

    const cx = box.x + box.width / 2;
    await dispatchTouch(page, "touchstart", cx, cy);
    await page.waitForTimeout(350);
    await dispatchTouch(page, "touchmove", cx + 12, cy);

    // Move in steps toward the edge so @dnd-kit's auto-scroller engages.
    const width = page.viewportSize()?.width ?? 360;
    const edgeX = width - 6;
    for (let step = 1; step <= 6; step++) {
      const nextX = cx + 12 + ((edgeX - (cx + 12)) * step) / 6;
      await dispatchTouch(page, "touchmove", nextX, cy);
      await page.waitForTimeout(40);
    }

    await expect
      .poll(() => board.evaluate((el) => el.scrollLeft), { timeout: 2500 })
      .toBeGreaterThan(startScroll);
    await dispatchTouch(page, "touchend", edgeX, cy);
  });

  test("locks board to horizontal scroll and contains vertical scroll inside columns", async ({
    page,
  }) => {
    await bootstrap(page, "board", 20);
    const board = page.locator(BOARD);
    await expect(board).toBeVisible({ timeout: 15000 });

    const metrics = await board.evaluate((el) => {
      const grid = el.parentElement?.closest(
        '[data-task-list-scroll-container="true"]',
      ) as HTMLElement | null;
      const firstColumnList = el.querySelector(
        'ul[data-task-list-scroll-container="true"]',
      ) as HTMLElement | null;
      return {
        boardOverflowY: getComputedStyle(el).overflowY,
        boardScrollHeight: el.scrollHeight,
        boardClientHeight: el.clientHeight,
        gridOverflowY: grid ? getComputedStyle(grid).overflowY : null,
        gridScrollHeight: grid?.scrollHeight ?? 0,
        gridClientHeight: grid?.clientHeight ?? 0,
        colScrollHeight: firstColumnList?.scrollHeight ?? 0,
        colClientHeight: firstColumnList?.clientHeight ?? 0,
        colOverscrollY: firstColumnList
          ? getComputedStyle(firstColumnList).overscrollBehaviorY
          : null,
      };
    });

    expect(metrics.boardOverflowY).toBe("hidden");
    expect(metrics.boardScrollHeight).toBeLessThanOrEqual(
      metrics.boardClientHeight,
    );
    expect(metrics.gridOverflowY).toBe("hidden");
    expect(metrics.gridScrollHeight).toBeLessThanOrEqual(
      metrics.gridClientHeight,
    );
    expect(metrics.colScrollHeight).toBeGreaterThan(metrics.colClientHeight);
    expect(metrics.colOverscrollY).toBe("contain");
  });
});
