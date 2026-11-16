import { expect, test } from "@playwright/test";

import { ELITE_SITE, horizontalOverflow } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 1: a visitor looks round an academy site (Elite, the local sample or the
 * published seed): home, a programme filter, the timetable, a branch page and the phone menu.
 * Read-only; no cookie is ever set by the public site.
 */

test.describe("visit an academy site", () => {
  test("home: one h1, the main sections, no cookie", async ({ page, context }) => {
    const res = await page.goto(`${ELITE_SITE}/`);
    expect(res?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("link", { name: /^Book a free trial$/ }).first()).toBeVisible();
    for (const name of ["Programmes", "Timetable"])
      await expect(
        page.getByRole("navigation", { name: "Main menu" }).first().getByRole("link", { name }),
      ).toBeVisible();
    expect(await context.cookies(), "a public site never sets a cookie").toEqual([]);
  });

  test("programmes: a sport filter narrows the list and keeps working links", async ({ page }) => {
    await page.goto(`${ELITE_SITE}/programmes`);
    const details = page.getByRole("link", { name: /^Details about / });
    const all = await details.count();
    expect(all).toBeGreaterThan(1);

    await page.getByRole("link", { name: "Swimming", exact: true }).first().click();
    await expect(page).toHaveURL(/[?&]sport=swimming/);
    const some = await details.count();
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(all);
    // The chosen chip is marked as the current one (not by colour alone).
    await expect(page.getByRole("link", { name: "Swimming", exact: true }).first()).toHaveAttribute(
      "aria-current",
      /true|page/,
    );

    await details.first().click();
    await expect(page).toHaveURL(/\/programmes\/[^/?]+$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });

  test("timetable: filters by branch and by day", async ({ page }) => {
    await page.goto(`${ELITE_SITE}/timetable`);
    await expect(page.getByRole("heading", { level: 1, name: "Timetable" })).toBeVisible();
    const sessions = page.locator('main a[href^="/programmes/"]');
    const all = await sessions.count();
    expect(all).toBeGreaterThan(0);

    // The first branch chip, whichever branches the academy has.
    await page.locator('main a[href*="/timetable?branch="]').first().click();
    await expect(page).toHaveURL(/[?&]branch=/);
    expect(await sessions.count()).toBeLessThanOrEqual(all);

    await page.goto(`${ELITE_SITE}/timetable?day=tue`);
    await expect(page.locator("main")).toContainText(/Tuesday/);
  });

  test("a branch page: name, groups, times, directions leave in a new tab", async ({ page }) => {
    await page.goto(`${ELITE_SITE}/branches`);
    const first = page.getByRole("link", { name: /^Details about / }).first();
    const name = ((await first.getAttribute("aria-label")) ?? "").replace(/^Details about /, "");
    expect(name.length).toBeGreaterThan(0);
    await first.click();
    await expect(page).toHaveURL(/\/branches\/[^/?]+$/);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: /Groups at this branch/ }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: /Training times/ })).toBeVisible();
    const directions = page.getByRole("link", { name: /^Get directions/ }).first();
    await expect(directions).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\//);
    await expect(directions).toHaveAttribute("target", "_blank");
    await expect(directions).toHaveAttribute("rel", /noopener/);
    // The link says it opens in a new tab to a screen reader.
    await expect(directions).toHaveAccessibleName(/opens in a new tab/);
  });

  test("phone, 390 px: no sideways scroll; the menu opens full screen and closes", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      locale: "en-GB",
    });
    const page = await context.newPage();
    try {
      await page.goto(`${ELITE_SITE}/`);
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

      const menu = page.getByRole("dialog", { name: "Menu" });
      await expect(menu).toBeHidden();
      await page.locator("summary.st-menubtn").click();
      await expect(menu).toBeVisible();
      const box = await menu.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(388);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(800);
      for (const name of ["Programmes", "Timetable", "Contact"])
        await expect(menu.getByRole("link", { name })).toBeVisible();
      await expect(menu.getByRole("link", { name: /^Русский$/ })).toBeVisible();

      await menu.getByRole("button", { name: "Close menu" }).click();
      await expect(menu).toBeHidden();

      await page.locator("summary.st-menubtn").click();
      await menu.getByRole("link", { name: "Timetable" }).click();
      await expect(page).toHaveURL(/\/timetable$/);
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    } finally {
      await context.close();
    }
  });
});
