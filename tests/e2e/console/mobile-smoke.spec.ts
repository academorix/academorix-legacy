import { pinClock } from "../support/clock";
import { expect, test } from "../support/fixtures";

/*
 * 375px smoke (project console-mobile): each key page renders its heading, has no horizontal
 * page scroll, and the navigation is reachable from a menu button.
 */
const pages: { path: string; heading: string }[] = [
  { path: "/", heading: "Overview" },
  { path: "/athletes", heading: "Athletes" },
  { path: "/teams", heading: "Teams" },
  { path: "/schedule", heading: "Schedule" },
  { path: "/finance", heading: "Invoices" },
  { path: "/refunds", heading: "Refunds" },
  { path: "/wallets", heading: "Wallets" },
  { path: "/announcements", heading: "Announcements" },
  { path: "/front-desk", heading: "Reception" },
  { path: "/settings/general", heading: "General" },
];

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

for (const { path, heading } of pages) {
  test(`375px: ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1, exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      offenders: [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.right > window.innerWidth + 1 &&
            getComputedStyle(el).position !== "fixed"
          );
        })
        .slice(0, 5)
        .map(
          (el) =>
            `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].slice(0, 3).join(".")}`,
        ),
    }));
    expect(
      overflow.scroll,
      `horizontal page scroll at 375px; widest: ${overflow.offenders.join(", ")}`,
    ).toBeLessThanOrEqual(overflow.viewport);
  });
}

test("375px: the navigation opens from a menu button", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  const nav = page.getByRole("complementary", { name: "Console navigation" });
  if (!(await nav.isVisible())) {
    await page
      .getByRole("button", { name: /menu|navigation|sections/i })
      .first()
      .click();
  }
  await expect(page.getByRole("treegrid", { name: "Console sections" })).toBeVisible();
});
