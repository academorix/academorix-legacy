import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";
import { horizontalOverflow, pick } from "../support/live/ui";
import { picker } from "../support/ui";

/*
 * 375px smoke (project console-mobile): each key page renders its heading, has no horizontal
 * page scroll, and the navigation is reachable from a menu button.
 */
const pages: { path: string; heading: string }[] = [
  { path: "/", heading: "Overview" },
  { path: "/people/athletes", heading: "Athletes" },
  { path: "/teams", heading: "Teams" },
  { path: "/schedule/calendar", heading: "Schedule" },
  { path: "/finance/invoices", heading: "Invoices" },
  { path: "/commerce/refunds", heading: "Refunds" },
  { path: "/commerce/wallets", heading: "Wallets" },
  { path: "/communication/announcements", heading: "Announcements" },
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
    await test.info().attach(`375-${path.replaceAll("/", "_") || "home"}.png`, {
      body: await page.screenshot({ fullPage: false }),
      contentType: "image/png",
    });
  });
}

test("375px: the header — mark, title, search, bell, avatar; ≥ 44px targets; no clipping", async ({
  page,
}) => {
  await page.goto("/people/athletes");
  await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
  const header = page.locator("header").first();
  await expect(header.getByTestId("header-title")).toHaveText("Athletes");
  // The scope switcher moved into the nav sheet; the theme toggle into the avatar menu.
  await expect(header.getByTestId("header-scope")).toHaveCount(0);
  for (const name of [
    /open navigation|menu/i,
    /Jump to a section/,
    /Academorix Assistant/,
    /^Notifications/,
    /^Account/,
  ]) {
    const b = header.getByRole("button", { name }).first();
    await expect(b).toBeVisible();
    const box = (await b.boundingBox())!;
    expect(box.width, `${name} tap target`).toBeGreaterThanOrEqual(43.5);
    expect(box.height, `${name} tap target`).toBeGreaterThanOrEqual(43.5);
  }
  const clipped = await header.evaluate((h) =>
    [...h.querySelectorAll<HTMLElement>("*")].some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5);
    }),
  );
  expect(clipped, "nothing in the header is clipped").toBe(false);
  // Search opens ⌘K full-screen.
  await header.getByRole("button", { name: /Jump to a section/ }).click();
  const palette = page.locator('[data-slot="command-dialog"]');
  await expect(palette).toBeVisible();
  // After the enter animation (it scales in from 0.95).
  await expect
    .poll(async () => (await palette.boundingBox())?.width ?? 0)
    .toBeGreaterThanOrEqual(374);
  await page.keyboard.press("Escape");
});

test("375px: the scope switcher sits at the top of the nav sheet", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await page
    .getByRole("button", { name: /open navigation|menu/i })
    .first()
    .click();
  const sheet = page.getByRole("dialog").last();
  await expect(picker(sheet, /Scope$/)).toBeAttached();
});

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

test("375px: language is changed in the account sheet's Preferences, right-to-left without overflow", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  // The header language switch left (UX backlog B1-B6): not in the top bar, not in the nav sheet…
  await expect(page.getByTestId("language-menu")).toHaveCount(0);
  await page
    .getByRole("button", { name: /open navigation|menu/i })
    .first()
    .click();
  const sections = page.getByRole("treegrid", { name: "Console sections" });
  await expect(sections).toBeVisible();
  await expect(page.getByRole("dialog").last().getByTestId("language-menu")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sections).toBeHidden();

  // …but in Preferences, inside the account sheet the avatar opens.
  await page
    .locator("header")
    .first()
    .getByRole("button", { name: /^Account/ })
    .click();
  const sheet = page.getByRole("dialog").last();
  const preferences = sheet.getByTestId("account-row-preferences");
  await expect(preferences).toBeVisible();
  const box = (await preferences.boundingBox())!;
  expect(box.height, "Preferences tap target").toBeGreaterThanOrEqual(43.5);
  await preferences.click();
  await expect(sheet.getByTestId("preferences-view")).toBeVisible();

  const language = picker(sheet, /(Language|اللغة)$/);
  await pick(page, language, /العربية/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await horizontalOverflow(page), "no horizontal page scroll in Arabic").toBeLessThanOrEqual(
    0,
  );

  await pick(page, language, /^English/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("375px: the account sheet opens with the academy's brand banner (row 12.35)", async ({
  page,
}) => {
  await page.goto("/people/athletes");
  await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
  await page
    .locator("header")
    .first()
    .getByRole("button", { name: /^Account/ })
    .click();
  const banner = page.getByRole("dialog").last().getByTestId("account-brand-banner");
  await expect(banner).toBeVisible();
  await expect(banner).not.toBeEmpty();
});

test("375px: the account menu opens as a bottom sheet, not a popover", async ({ page }) => {
  await page.goto("/athletes");
  await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
  await page
    .locator("header")
    .first()
    .getByRole("button", { name: /^Account/ })
    .click();
  const sheet = page.getByRole("dialog").last();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Sign out" })).toBeVisible();
});
