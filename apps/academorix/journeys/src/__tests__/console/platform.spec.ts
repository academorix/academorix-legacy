import type { Page } from "@playwright/test";

import { expect, test } from "../support/console-test";
import { declineConsent, horizontalOverflow, openConsole, pick } from "../support/live/ui";
import { picker, setChecked } from "../support/ui";

/*
 * Spec 051 task 1.16: the console platform as the owner sees it — preferences that persist,
 * language in Preferences (UX backlog B1-B6: the header switch left, the account menu became
 * the account drawer), breadcrumbs, ⌘K (recent / create / commands), the "?" shortcuts sheet,
 * table page size + density, and the sidebar mode surviving a reload. Rail tooltips
 * live in platform-rail.spec.ts and the full Arabic layout pass in rtl.spec.ts; the Arabic
 * block at the end covers the 051 surfaces themselves in RTL.
 *
 * Needs `encore run` + the dev seed. Run:
 *   pnpm --filter @academorix/journeys exec playwright test src/__tests__/console/platform.spec.ts --project=console
 */

const accountButton = (page: Page) => page.getByRole("button", { name: /^Account: / });
/** The account drawer (`components/platform/account-drawer.tsx`); its name follows the locale. */
const accountDrawer = (page: Page) => page.getByRole("dialog", { name: /^(Account|الحساب)$/ });
const palette = (page: Page) => page.getByRole("dialog", { name: "Jump to a section" });
const openPalette = (page: Page) => page.keyboard.press("ControlOrMeta+K");
/**
 * "?" as a person types it on a US layout (⇧ + /). The shortcut table binds the physical key
 * (3D.17), so a bare synthetic "?" (no Shift) is the "/" key, which opens the quick search.
 */
const pressQuestionMark = (page: Page) => page.keyboard.press("Shift+Slash");

/** Preferences is a view inside the account drawer (the avatar opens the drawer's root list). */
async function openPreferences(page: Page) {
  await accountButton(page).click();
  const drawer = accountDrawer(page);
  await expect(drawer).toBeVisible();
  await drawer.getByTestId("account-row-preferences").click();
  await expect(drawer.getByTestId("preferences-view")).toBeVisible();
  return drawer;
}

async function closePreferences(page: Page) {
  const drawer = accountDrawer(page);
  await drawer
    .getByRole("button", { name: /^(Close|إغلاق)$/ })
    .first()
    .click();
  await expect(drawer).toBeHidden();
}

test.describe("console platform (owner) — spec 051", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("language lives in Preferences, not the header or the account list", async ({ page }) => {
    await openConsole(page, "/");
    await expect(page.getByTestId("account-trigger")).toBeVisible();
    await expect(page.getByTestId("language-menu")).toHaveCount(0);

    await accountButton(page).click();
    const drawer = accountDrawer(page);
    await expect(drawer.getByTestId("account-root")).toBeVisible();
    await expect(drawer.getByRole("button", { name: /English|العربية/ })).toHaveCount(0);

    await drawer.getByTestId("account-row-preferences").click();
    const language = picker(drawer, /(Language|اللغة)$/);
    await pick(page, language, /العربية/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await pick(page, language, /^English/);
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await closePreferences(page);
  });

  test("density preference persists across a reload", async ({ page }) => {
    await openConsole(page, "/");
    let drawer = await openPreferences(page);
    await setChecked(
      drawer.getByRole("radiogroup", { name: "Density" }).getByRole("radio", { name: "Dense" }),
    );
    await expect(page.locator("html")).toHaveAttribute("data-density", "dense");
    await closePreferences(page);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-density", "dense");

    drawer = await openPreferences(page);
    const comfortable = drawer
      .getByRole("radiogroup", { name: "Density" })
      .getByRole("radio", { name: "Comfortable" });
    await setChecked(comfortable);
    await expect(page.locator("html")).toHaveAttribute("data-density", "comfortable");
    await closePreferences(page);
  });

  test("sidebar mode survives a reload; the header toggle is session-only", async ({ page }) => {
    await openConsole(page, "/");
    const toggle = page.getByTestId("sidebar-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    let drawer = await openPreferences(page);
    await setChecked(
      drawer
        .getByRole("radiogroup", { name: "Sidebar" })
        .getByRole("radio", { name: "Icons only" }),
    );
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
    await setChecked(
      drawer.getByRole("radiogroup", { name: "Sidebar" }).getByRole("radio", { name: "Automatic" }),
    );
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
    // HeroUI Pro Command draws the rows as a menu of menuitems.
    await expect(palette(page).getByRole("menuitem", { name: /New athlete/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toBeHidden();

    // The sidebar is on Automatic here (the sidebar-mode test above ends there), so it is
    // expanded: a group row opens its pages in place and "Teams" is the first. The flyout of
    // links belongs to the icon rail only (nav-tree.tsx).
    const nav = page.getByRole("complementary", { name: "Console navigation" });
    await nav.getByRole("row", { name: "Teams", exact: true, level: 1 }).click();
    await nav.getByRole("row", { name: "Teams", exact: true, level: 2 }).click();
    await expect(page).toHaveURL(/\/teams$/);

    await openPalette(page);
    const recent = palette(page).getByRole("group", { name: "Recent" });
    await expect(recent).toBeVisible();
    await expect(recent.getByRole("menuitem", { name: /Teams/ })).toBeVisible();

    await palette(page)
      .getByRole("menuitem", { name: /New athlete/ })
      .click();
    await expect(page).toHaveURL(/\/people\/athletes\/new$/);
  });

  test("? opens the shortcuts sheet (not while typing)", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await pressQuestionMark(page);
    const sheet = page.getByTestId("shortcuts-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Open the command centre")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await openPalette(page);
    await page.keyboard.type("?");
    await expect(sheet).toBeHidden();
    await page.keyboard.press("Escape");
  });

  test("table page size is remembered per table; the density toggle flips", async ({ page }) => {
    // A shared ResourceTable list (the athletes list is a server-paged grid of 25 with neither).
    await openConsole(page, "/people/staff");
    await expect(page.getByRole("heading", { name: "Staff", level: 1 })).toBeVisible();
    // The "About Rows per page" help button also matches the label: take the picker.
    const pageSize = picker(page, /Rows per page$/).first();
    await pick(page, pageSize, "50 / page");
    await expect(pageSize).toHaveAccessibleName(/^50 \/ page/);

    await page.reload();
    await expect(pageSize).toHaveAccessibleName(/^50 \/ page/);
    await pick(page, pageSize, "20 / page");
    await expect(pageSize).toHaveAccessibleName(/^20 \/ page/);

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
    await expect(page.getByTestId("account-trigger")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await openPalette(page);
    const dialog = page.getByRole("dialog").last();
    await expect(dialog).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.getByTestId("account-trigger").click();
    const drawer = accountDrawer(page);
    await drawer.getByTestId("account-row-preferences").click();
    await expect(drawer.getByTestId("preferences-view")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await closePreferences(page);

    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await pressQuestionMark(page);
    await expect(page.getByTestId("shortcuts-sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shortcuts-sheet")).toBeHidden();
  });
});
