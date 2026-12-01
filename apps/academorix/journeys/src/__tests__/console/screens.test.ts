import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";

/*
 * 1440px screenshots of the key pages (the 375px set lives in mobile-smoke.test.ts), attached
 * to the report, plus the no-horizontal-scroll check at desktop width.
 */
const pages = [
  "/",
  "/people/athletes",
  "/people/guardians",
  "/schedule/calendar",
  "/finance/invoices",
  "/enrollment/leads",
  "/front-desk",
  "/settings/general",
];

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

for (const path of pages) {
  test(`1440px: ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const { scroll, vw } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      vw: window.innerWidth,
    }));
    expect(scroll, "no horizontal page scroll").toBeLessThanOrEqual(vw);
    await test.info().attach(`1440-${path.replaceAll("/", "_") || "home"}.png`, {
      body: await page.screenshot({ fullPage: false }),
      contentType: "image/png",
    });
  });
}
