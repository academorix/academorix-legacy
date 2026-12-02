import { expect, test } from "@playwright/test";

import { words, wordsPattern } from "./support/catalogue";
import {
  endSessionOnMock,
  expectScreenReady,
  goInApp,
  openIn,
  signInOnMock,
  watchPageErrors,
} from "./support/mock";

/*
 * Oversight journeys on the mock server (ACA-819, REMAINING-TASKS row 21.5 "Prove it"): the app on its HTTP
 * adapter with the package's mock server answering in the page (`support/mock.ts`), so every call travels
 * the wire protocol a real `services/oversight` will answer. The screens are the ones the last waves added
 * (approvals, the call desk, applications, sent reports and the exceptions count, the visit inboxes and
 * routes, pilot set-up, the settings sections for approvals, visit rules and devices), plus the doors around
 * them: signed out, a section the official may not open, a session that ends while a screen is open, and
 * the same screens right to left in Arabic.
 *
 * What the words are: every label is read from the catalogue the app reads (`support/catalogue.ts`).
 * Run: `pnpm --filter @academorix/e2e e2e:oversight` (builds the mock build and serves it on :4400).
 */

/** The signed-in screens of the last waves, opened by the head of licensing (the demo's default official). */
const NEW_SCREENS: readonly { readonly path: string; readonly name: string }[] = [
  { path: "/approvals", name: "approvals inbox" },
  { path: "/academies/applications", name: "applications" },
  { path: "/reports?view=runs", name: "sent reports" },
  { path: "/reports?view=exceptions", name: "visit exceptions counted" },
  { path: "/inspections/exceptions", name: "visit exceptions inbox" },
  { path: "/inspections/time", name: "time on site review" },
  { path: "/inspections/reviews", name: "visit review queue" },
  { path: "/inspections/route", name: "inspection routes with lock states" },
  { path: "/pilot/setup/academies", name: "pilot set-up" },
  { path: "/academies/compare", name: "compare" },
  { path: "/national", name: "national view" },
];

/** The settings sections the last waves added, each a section of the settings window. */
const NEW_SETTINGS: readonly { readonly section: string; readonly name: string }[] = [
  { section: "approvals", name: "approvals chains" },
  { section: "visit-rules", name: "visits and the presence lock" },
  { section: "devices", name: "devices" },
];

/** The new screens the right-to-left pass opens in Arabic, with the catalogue key of each page title. */
const RTL_SCREENS: readonly { readonly path: string; readonly key: string }[] = [
  { path: "/approvals", key: "oversight.approvals.title" },
  { path: "/academies/applications", key: "oversight.applications.title" },
];

test.describe("signed out", () => {
  test("the sign-in names the authority, offers its methods and asks for no password", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: wordsPattern("oversight.signIn.title") }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.locator('[data-testid="signin-passkey"], [data-testid^="signin-sso-"]').first(),
    ).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByTestId("account-menu")).toHaveCount(0);
  });

  test("the public register opens without a session", async ({ page }) => {
    const errors = watchPageErrors(page);
    await page.goto("/register");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(words("oversight.state.error.title"))).toHaveCount(0);
    await expect(page.getByTestId("account-menu")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe("the new screens, signed in on the mock server", () => {
  for (const screen of NEW_SCREENS) {
    test(`${screen.name} (${screen.path}) loads through the HTTP adapter`, async ({ page }) => {
      const errors = watchPageErrors(page);
      await signInOnMock(page);
      await page.goto(screen.path);
      await expectScreenReady(page);
      expect(errors).toEqual([]);
    });
  }

  for (const settings of NEW_SETTINGS) {
    test(`settings: ${settings.name} opens in the settings window`, async ({ page }) => {
      const errors = watchPageErrors(page);
      await signInOnMock(page);
      await page.goto(`/?settings=${settings.section}`);
      const settingsWindow = page.getByRole("dialog", { name: words("oversight.settings.title") });
      await expect(settingsWindow).toBeVisible({ timeout: 20_000 });
      await expect(settingsWindow.getByText(words("oversight.state.error.title"))).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
});

test.describe("journeys through the new screens", () => {
  test("approvals: the inbox shows whose approvals and every scope opens", async ({ page }) => {
    await signInOnMock(page);
    await page.goto("/approvals");
    await expect(
      page.getByRole("heading", { level: 1, name: words("oversight.approvals.title") }),
    ).toBeVisible({ timeout: 20_000 });
    const scopes = page.getByRole("tablist", { name: words("oversight.approvals.scope.label") });
    await expect(scopes).toBeVisible();
    const tabs = scopes.getByRole("tab");
    const count = await tabs.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click();
      await expect(tabs.nth(i)).toHaveAttribute("aria-selected", "true");
      await expectScreenReady(page);
    }
  });

  test("settings: the approvals section says what each chain governs", async ({ page }) => {
    await signInOnMock(page);
    await page.goto("/?settings=approvals");
    const settingsWindow = page.getByRole("dialog", { name: words("oversight.settings.title") });
    await expect(
      settingsWindow.getByText(words("oversight.approvals.rules.title")).first(),
    ).toBeVisible({
      timeout: 20_000,
    });
  });

  test("applications: a row opens the application on its own address", async ({ page }) => {
    await signInOnMock(page);
    await page.goto("/academies/applications");
    await expect(
      page.getByRole("heading", { level: 1, name: words("oversight.applications.title") }),
    ).toBeVisible({ timeout: 20_000 });
    // The first data row (row 0 is the header): the row's own action opens the application.
    const row = page.getByRole("main").getByRole("row").nth(1);
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(/\/academies\/applications\/[^/?#]+/);
    await expectScreenReady(page);
  });

  test("call desk: the call-centre official sees the desk and the calls waiting", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await signInOnMock(page, "call_centre");
    await page.goto("/calls");
    await expect(
      page.getByRole("heading", { level: 1, name: words("oversight.calls.title") }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(words("oversight.calls.queue.title")).first()).toBeVisible();
    await expectScreenReady(page);
    expect(errors).toEqual([]);
  });

  test("call desk: an official without the section reads Not available", async ({ page }) => {
    // The head of licensing is not given the calls section by the server (its `can.sections`).
    await signInOnMock(page);
    await page.goto("/calls");
    await expect(page.getByText(words("oversight.notAvailable.title")).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByRole("heading", { level: 1, name: words("oversight.calls.title") }),
    ).toHaveCount(0);
  });

  test("a session that ends while a screen is open shows the sign-in in place", async ({
    page,
  }) => {
    await signInOnMock(page);
    await page.goto("/approvals");
    await expectScreenReady(page);
    await endSessionOnMock(page);
    // The next call answers 401; the app asks for the session again and shows the sign-in on this address.
    await goInApp(page, "/reports?view=runs");
    await expect(
      page.getByRole("heading", { level: 1, name: wordsPattern("oversight.signIn.title") }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/reports\?view=runs$/);
    await expect(page.getByTestId("account-menu")).toHaveCount(0);
  });
});

test.describe("right to left", () => {
  test("Arabic: the sign-in and the new screens read right to left in Arabic", async ({ page }) => {
    await openIn(page, "ar");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl", { timeout: 20_000 });
    await expect(
      page.getByRole("heading", { level: 1, name: wordsPattern("oversight.signIn.title", "ar") }),
    ).toBeVisible({ timeout: 20_000 });

    await signInOnMock(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    for (const { path, key } of RTL_SCREENS) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: words(key, "ar") })).toBeVisible({
        timeout: 20_000,
      });
      await expectScreenReady(page, "ar");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    }
  });
});
