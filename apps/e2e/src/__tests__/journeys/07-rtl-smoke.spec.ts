import { apiAs } from "../support/live/api";
import { isLocalApi } from "../support/live/env";
import { ELITE, staff } from "../support/live/personas";
import { expect, test } from "../support/live/test";
import { declineConsent, horizontalOverflow, openConsole, useLocale } from "../support/live/ui";

/*
 * J7 — Arabic / right-to-left smoke on key pages, on real data. The UI language is a
 * per-browser preference set before first paint. Checks structure, not copy: <html dir="rtl">,
 * the sidebar on the right, the table's row header at the inline start, and no horizontal
 * scroll. (Copy review is a human task: apps/academorix/docs/src/internal/runbooks/TESTING.md.)
 *
 * The console does not keep that choice to the browser: when the account has no saved language, it
 * uploads the device's (`locale-sync-model.ts` `toWrites`: `appearance.locale` and
 * `appearance.digits`, user scope), and every later session of that account reads it back and
 * switches to it after first paint. So the owner would stay Arabic for J8 and J9, which run after
 * this file on the same database and assert English words (train 11: J8 "New automation" and "We
 * couldn't find this automation." not found, with the page in Arabic). After each owner test the
 * two saved values are therefore removed again.
 */

/** Gives the owner's saved language and digits back to "none", so the next journey starts English. */
async function forgetOwnerLanguage(): Promise<void> {
  if (!isLocalApi) return; // a deployed academy has no dev sign-in here; its owner is reset by hand
  const owner = await apiAs(staff.owner.email, ELITE);
  try {
    for (const key of ["appearance.locale", "appearance.digits"]) {
      const r = await owner.api.remove("/settings/values", { scope: "user", key });
      // Nothing saved is fine: the console only uploads a value when the device differs from English.
      expect(
        [200, 204, 404],
        `forget ${key}: ${r.status} ${r.code ?? ""} ${r.message ?? ""}`,
      ).toContain(r.status);
    }
  } finally {
    await owner.dispose();
  }
}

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

  // Whatever the console uploaded from this Arabic browser must not outlive the test (see the head).
  test.afterEach(async () => {
    await forgetOwnerLanguage();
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
