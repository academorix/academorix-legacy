import { expect, test } from "../support/console-test";

/*
 * Spec 051 task 1.5 (open part): the collapsed sidebar is an icon rail, so every item in it
 * must say what it is. The shell collapses the primary sidebar to its rail inside Settings.
 * Each rail row is a treegrid row whose accessible name is the destination; hovering its icon
 * (the HeroUI Pro Sidebar's tooltip trigger) shows the label in a tooltip.
 *
 * Needs `encore run` + the dev seed. Run:
 *   pnpm --filter @academorix/journeys exec playwright test src/__tests__/console/platform-rail.test.ts --project=console
 */
test.use({ viewport: { width: 1440, height: 900 } });

for (const locale of ["en", "ar"] as const) {
  test.describe(`rail tooltips (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((l) => {
        try {
          window.localStorage.setItem("academorix.console.locale", l);
        } catch {
          /* storage blocked: the dir assertion below fails loudly */
        }
      }, locale);
      await page.goto("/settings/general");
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("row").first()).toBeVisible();
    });

    test("every rail item has an accessible name and a tooltip on hover", async ({ page }) => {
      test.slow(); // one hover per rail row (18+)
      const rows = page.getByRole("complementary").first().getByRole("row");
      const count = await rows.count();
      expect(count, "the rail lists the console's destinations").toBeGreaterThan(4);

      for (let i = 0; i < count; i++) {
        const row = rows.nth(i);
        const name = ((await row.getAttribute("aria-label")) ?? "").trim();
        expect(name, `rail item ${i} has an accessible name`).not.toBe("");

        await page.mouse.move(700, 500);
        await expect(page.getByRole("tooltip")).toHaveCount(0);
        await row.getByRole("button").first().hover();
        await expect(
          page.getByRole("tooltip").filter({ hasText: name }),
          `hover tooltip for "${name}"`,
        ).toBeVisible();
      }
    });

    // KNOWN GAP (reported, not fixed here): keyboard focus lands on the rail row, which shows
    // no tooltip — only the pointer does. test.fail() keeps the gap visible and turns this red
    // the day it is fixed, so the marker gets removed.
    test("a keyboard-focused rail item shows its tooltip", async ({ page }) => {
      test.fail();
      const row = page.getByRole("complementary").first().getByRole("row").first();
      await page.mouse.move(700, 500);
      await row.focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("tooltip")).toBeVisible({ timeout: 3_000 });
    });
  });
}
