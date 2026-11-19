import { expect, test } from "../support/live/test";
import { resetLocale } from "../support/tours";
import { declineConsent, horizontalOverflow, openConsole, useLocale } from "../support/live/ui";

/*
 * J7 — Arabic / right-to-left smoke on key pages, on real data. The UI language is a
 * per-browser preference set before first paint. Checks structure, not copy: <html dir="rtl">,
 * the sidebar on the right, the table's row header at the inline start, and no horizontal
 * scroll. (Copy review is a human task: docs/TESTING.md.)
 */

test.describe("signed out", () => {
  test.use({ persona: null });

  test("sign-up renders right-to-left", async ({ page }) => {
    await useLocale(page, "ar");
    await page.goto("/sign-up");
    await declineConsent(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "أنشئ أكاديميتك", level: 1 })).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("owner, Arabic", () => {
  test.use({ persona: "owner", viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await useLocale(page, "ar");
  });

  // The console uploads the language it opened in to the owner's user settings and reads it back on the next load
  // (LocaleSync), so Arabic would outlive this file and the next journeys (08) would open in Arabic. Put it back.
  test.afterEach(async ({ page }) => {
    await resetLocale(page.context().request);
  });

  test("the dashboard mirrors: sidebar on the right, KPI strip present", async ({ page }) => {
    await openConsole(page, "/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const nav = page.getByRole("complementary", { name: "التنقل في لوحة التحكم" });
    await expect(nav).toBeVisible();
    const box = await nav.boundingBox();
    expect(box, "the sidebar is laid out").not.toBeNull();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeGreaterThan(1440 - 8);
    await expect(page.getByRole("group", { name: "مؤشرات الأكاديمية" })).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("a table page reads right-to-left with the row header at the start", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const grid = page.getByRole("grid").first();
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    const header = await grid.getByRole("rowheader").first().boundingBox();
    const lastCell = await grid.getByRole("row").nth(1).getByRole("gridcell").last().boundingBox();
    expect(header && lastCell, "cells are laid out").toBeTruthy();
    expect(header?.x ?? 0).toBeGreaterThan(lastCell?.x ?? 0); // header to the right of the last cell
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
