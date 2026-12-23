import { test, expect, type Page } from "@playwright/test";
import { seedGuestMode } from "./support/guest-mode";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const EMPTY_GUEST_DATA = {
  tasks: [],
  projects: [],
  habits: [],
  habit_entries: [],
  focus_logs: [],
  events: [],
  seed_ids: [],
};

function pageRootHeight(page: Page) {
  return page.evaluate(
    () =>
      document
        .querySelector('[data-testid="scroll-container"]')!
        .firstElementChild!.getBoundingClientRect().height,
  );
}

async function waitForScrollContainer(page: Page) {
  await expect(page.getByTestId("scroll-container")).toBeVisible({
    timeout: 20_000,
  });
}

async function expectPageToEndAtNav(page: Page) {
  await waitForScrollContainer(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.querySelector(
          '[data-testid="scroll-container"]',
        )?.firstElementChild;
        const nav = document.querySelector("nav.fixed.bottom-0");
        if (!root || !nav) return 999;
        return Math.abs(
          nav.getBoundingClientRect().top - root.getBoundingClientRect().bottom,
        );
      }),
    )
    .toBeLessThanOrEqual(1);
}

for (const withDemoBar of [false, true]) {
  test.describe(withDemoBar ? "with Demo bar" : "without top banner", () => {
    test.beforeEach(async ({ page }) => {
      if (!withDemoBar) {
        await page.addInitScript((data) => {
          localStorage.setItem(
            "kanso_guest_data_v11",
            JSON.stringify({ ...data, lastUpdated: new Date().toISOString() }),
          );
        }, EMPTY_GUEST_DATA);
      }
    });

    for (const path of ["/", "/habits"]) {
      test(`${path} ends at the nav`, async ({ page }) => {
        await seedGuestMode(page, `http://localhost:3000${path}`);
        await expectPageToEndAtNav(page);
      });
    }

    test("/calendar month view ends at the nav", async ({ page }) => {
      await seedGuestMode(page);
      await page.locator('[style*="grid-template-rows"]').waitFor();
      await expectPageToEndAtNav(page);
    });
  });
}

// overflow:hidden containers still scroll via keyboard focus or scrollIntoView.
test.describe("fixed-height routes have no hidden overflow", () => {
  for (const path of ["/", "/habits", "/calendar"]) {
    test(path, async ({ page }) => {
      await seedGuestMode(page, `http://localhost:3000${path}`);
      await waitForScrollContainer(page);
      await expect.poll(() => pageRootHeight(page)).toBeGreaterThan(400);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const el = document.querySelector(
              '[data-testid="scroll-container"]',
            )!;
            return el.scrollHeight - el.clientHeight;
          }),
        )
        .toBeLessThanOrEqual(1);
    });
  }
});

test("a scrolling route's last content clears the nav", async ({ page }) => {
  await page.addInitScript(() => {
    const raw = localStorage.getItem("kanso_guest_data_v11");
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      if (!data.tasks?.length && !data.habits?.length) {
        data.tasks = [
          {
            id: "e2e-seed-task",
            title: "Seed Task",
            status: "todo",
            user_id: "guest",
            created_at: new Date().toISOString(),
          },
        ];
        localStorage.setItem("kanso_guest_data_v11", JSON.stringify(data));
      }
    } catch {}
  });
  await seedGuestMode(page, "http://localhost:3000/stats");
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const el = document.querySelector('[data-testid="scroll-container"]');
        const nav = document.querySelector("nav.fixed.bottom-0");
        if (!el || !nav || !el.firstElementChild) return false;
        el.scrollTop = el.scrollHeight;
        const scrolls = el.scrollHeight > el.clientHeight;
        const clearsNav =
          el.firstElementChild.getBoundingClientRect().bottom <=
          nav.getBoundingClientRect().top;
        return scrolls && clearsNav;
      });
    })
    .toBe(true);
});
