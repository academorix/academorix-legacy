import type { Page } from "@playwright/test";

import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";

/*
 * The console in Arabic (apps/academorix/docs/src/internal/standards/console-conventions.md → RTL rules): the UI language is a per-browser preference
 * (`academorix.console.locale`), set here before the first paint. At 1440 and 375 the shell,
 * a table page, a drawer and settings render right-to-left: the sidebar on the right, drawers
 * from the inline end (the left), the settings nav beside the content on the right, and no
 * horizontal page scroll anywhere.
 */

async function arabic(page: Page) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("academorix.console.locale", "ar");
    } catch {
      /* storage blocked — the test will fail on dir=rtl */
    }
  });
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const nav = (page: Page) => page.getByRole("complementary", { name: "التنقل في لوحة التحكم" });

test.beforeEach(async ({ page }) => {
  await pinClock(page);
  await arabic(page);
});

test.describe("Arabic console at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the shell mirrors: sidebar on the right, ⌘K kept left-to-right", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(nav(page)).toBeVisible();
    const box = (await nav(page).boundingBox())!;
    expect(box.x).toBeGreaterThan(1440 / 2);
    expect(box.x + box.width).toBeGreaterThan(1440 - 8);
    // A keyboard shortcut is LTR content: ⌘K, not K⌘.
    const kbd = page.locator("header [data-slot='kbd'], header .kbd").first();
    await expect(kbd).toHaveCSS("direction", "ltr");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("a table page reads right-to-left with the row header column at the start", async ({
    page,
  }) => {
    await page.goto("/people/athletes");
    const grid = page.getByRole("grid").first();
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    const rowHeader = grid.getByRole("rowheader").first();
    const lastCell = grid.getByRole("row").nth(1).getByRole("gridcell").last();
    const h = (await rowHeader.boundingBox())!;
    const c = (await lastCell.boundingBox())!;
    expect(h.x).toBeGreaterThan(c.x);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("a drawer slides in from the inline end (the left in Arabic)", async ({ page }) => {
    await page.goto("/people/guardians");
    const grid = page.getByRole("grid").first();
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await grid.getByRole("rowheader").first().click();
    const drawer = page.locator("[data-slot='sheet-content']").last();
    await expect(drawer).toHaveAttribute("data-sheet-drawer-direction", "left");
    await expect
      .poll(async () => {
        const d = (await drawer.boundingBox())!;
        return d.x + d.width;
      })
      .toBeLessThan(1440 / 2 + 400);
    const d = (await drawer.boundingBox())!;
    expect(d.x).toBeLessThan(20);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("settings: the section nav sits on the right of the content", async ({ page }) => {
    await page.goto("/settings/general");
    const settingsNav = page.getByRole("complementary", { name: "الإعدادات" });
    await expect(settingsNav).toBeVisible();
    const s = (await settingsNav.boundingBox())!;
    const main = (await page.getByRole("heading", { level: 1 }).first().boundingBox())!;
    expect(s.x).toBeGreaterThan(main.x);
    // …and both sit to the left of the console sidebar.
    const n = (await nav(page).boundingBox())!;
    expect(n.x).toBeGreaterThan(s.x);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("Arabic console at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  for (const path of ["/", "/people/athletes", "/people/guardians", "/settings/general"]) {
    test(`${path} has no horizontal overflow`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test("the navigation drawer opens from the start (the right in Arabic)", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "فتح التنقل" }).click();
    const sheet = page.locator("[data-slot='sheet-content']").last();
    await expect(sheet).toHaveAttribute("data-sheet-drawer-direction", "right");
    await expect(sheet).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("a drawer is a bottom sheet on a phone", async ({ page }) => {
    await page.goto("/people/guardians");
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await page
      // A household row ("Al Mansoori household"), not the "Households" KPI filter above the list.
      .getByRole("button", { name: / household\b/i })
      .first()
      .click();
    const sheet = page.locator("[data-slot='sheet-content']").last();
    await expect(sheet).toHaveAttribute("data-sheet-drawer-direction", "bottom");
  });
});
