import type { Page } from "@playwright/test";

import { expect, test } from "../support/console-test";
import { declineConsent, horizontalOverflow, openConsole, pick } from "../support/live/ui";

/*
 * Spec 051 task 1.16: the console platform as the owner sees it — preferences that persist,
 * language in the header, breadcrumbs, ⌘K (recent / create / commands), the "?" shortcuts
 * sheet, table page size + density, and the sidebar mode surviving a reload. Rail tooltips
 * live in platform-rail.spec.ts and the full Arabic layout pass in rtl.spec.ts; the Arabic
 * block at the end covers the 051 surfaces themselves in RTL.
 *
 * Needs `encore run` + the dev seed. Run:
 *   pnpm --filter @academorix/e2e exec playwright test console/platform.spec.ts --project=console
 */

const accountButton = (page: Page) => page.getByRole("button", { name: /^Account: / });
const palette = (page: Page) => page.getByRole("dialog", { name: "Jump to a section" });
const openPalette = (page: Page) => page.keyboard.press("ControlOrMeta+K");

async function openPreferences(page: Page) {
  await accountButton(page).click();
  await page
    .getByRole("menu", { name: "Account" })
    .getByRole("menuitem", { name: "Preferences" })
    .click();
  const drawer = page.getByRole("dialog", { name: "Preferences" });
  await expect(drawer).toBeVisible();
  return drawer;
}

async function closePreferences(page: Page) {
  const drawer = page.getByRole("dialog", { name: "Preferences" });
  await drawer.getByRole("button", { name: "Done" }).click();
  await expect(drawer).toBeHidden();
}

test.describe("console platform (owner) — spec 051", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("language lives in the header, not the account menu", async ({ page }) => {
    await openConsole(page, "/");
    await accountButton(page).click();
    const accountMenu = page.getByRole("menu", { name: "Account" });
    await expect(accountMenu).toBeVisible();
    await expect(accountMenu.getByRole("menuitem", { name: /English|العربية/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(accountMenu).toBeHidden();

    const languageMenu = page.getByTestId("language-menu");
    await languageMenu.click();
    await page.getByRole("menuitemradio", { name: /العربية/ }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await languageMenu.click();
    await page.getByRole("menuitemradio", { name: /English/ }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });

  test("density preference persists across a reload", async ({ page }) => {
    await openConsole(page, "/");
    let drawer = await openPreferences(page);
    await drawer
      .getByRole("radiogroup", { name: "Density" })
      .getByRole("radio", { name: "Dense" })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "dense");
    await closePreferences(page);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-density", "dense");

    drawer = await openPreferences(page);
    const comfortable = drawer
      .getByRole("radiogroup", { name: "Density" })
      .getByRole("radio", { name: "Comfortable" });
    await comfortable.click();
    await expect(comfortable).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("html")).toHaveAttribute("data-density", "comfortable");
    await closePreferences(page);
  });

  test("sidebar mode survives a reload; the header toggle is session-only", async ({ page }) => {
    await openConsole(page, "/");
    const toggle = page.getByTestId("sidebar-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    let drawer = await openPreferences(page);
    await drawer
      .getByRole("radiogroup", { name: "Sidebar" })
      .getByRole("radio", { name: "Icons only" })
      .click();
    await closePreferences(page);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    await page.reload();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    // The header toggle opens it for this session without overwriting the stored mode.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.reload();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    drawer = await openPreferences(page);
    await drawer
      .getByRole("radiogroup", { name: "Sidebar" })
      .getByRole("radio", { name: "Automatic" })
      .click();
    await closePreferences(page);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  test("breadcrumbs show group › page", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    const crumbs = page.getByTestId("header-breadcrumb");
    await expect(crumbs).toBeVisible();
    await expect(crumbs).toContainText("People");
    await expect(crumbs).toContainText("Athletes");
  });

  test("⌘K lists Create and Commands, remembers Recent, and a create entry navigates", async ({
    page,
  }) => {
    await openConsole(page, "/");
    await openPalette(page);
    await expect(palette(page)).toBeVisible();
    await expect(palette(page).getByRole("group", { name: "Create" })).toBeVisible();
    await expect(palette(page).getByRole("group", { name: "Commands" })).toBeVisible();
    await expect(palette(page).getByRole("option", { name: /New athlete/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toBeHidden();

    await page
      .getByRole("complementary", { name: "Console navigation" })
      .getByRole("link", { name: "Teams" })
      .first()
      .click();
    await expect(page).toHaveURL(/\/teams$/);

    await openPalette(page);
    const recent = palette(page).getByRole("group", { name: "Recent" });
    await expect(recent).toBeVisible();
    await expect(recent.getByRole("option", { name: /Teams/ })).toBeVisible();

    await palette(page)
      .getByRole("option", { name: /New athlete/ })
      .click();
    await expect(page).toHaveURL(/\/people\/athletes\/new$/);
  });

  test("? opens the shortcuts sheet (not while typing)", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("?");
    const sheet = page.getByTestId("shortcuts-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Open the command center")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await openPalette(page);
    await page.keyboard.type("?");
    await expect(sheet).toBeHidden();
    await page.keyboard.press("Escape");
  });

  test("table page size is remembered per table; the density toggle flips", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
    const pageSize = page.getByRole("button", { name: /Rows per page/ }).first();
    await pick(page, pageSize, "50 / page");
    await expect(pageSize).toContainText("50 / page");

    await page.reload();
    await expect(pageSize).toContainText("50 / page");
    await pick(page, pageSize, "20 / page");
    await expect(pageSize).toContainText("20 / page");

    const density = page.getByRole("button", { name: /^Switch density to / });
    await expect(density).toHaveAttribute("aria-pressed", "false");
    await density.click();
    await expect(density).toHaveAttribute("aria-pressed", "true");
    await expect(density).toHaveAccessibleName("Switch density to Comfortable");
    await density.click();
    await expect(density).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("console platform in Arabic — spec 051 RTL pass", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("academorix.console.locale", "ar");
      } catch {
        /* storage blocked: the dir assertion fails loudly */
      }
    });
  });

  test("header, ⌘K, preferences and shortcuts render right-to-left", async ({ page }) => {
    await page.goto("/people/athletes");
    await declineConsent(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("header-breadcrumb")).toBeVisible();
    await expect(page.getByTestId("language-menu")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await openPalette(page);
    const dialog = page.getByRole("dialog").last();
    await expect(dialog).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("?");
    await expect(page.getByTestId("shortcuts-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shortcuts-sheet")).toBeHidden();
  });
});
