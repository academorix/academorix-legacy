import { expect, test, type Page } from "@playwright/test";

import { declineConsent, horizontalOverflow, openConsole, useLocale } from "../support/live/ui";
import { smokeEnv, statePath } from "./support/env";

/*
 * Launch journeys on a deployed environment (row 1.4): each journey's screens open with real
 * data, in English and Arabic. Runs at desktop width in `smoke` and at phone width in
 * `smoke-phone`. Read-only — a `/new` route opens the journey's create flow and is left
 * unsubmitted — so it is safe on prod. The write-through versions run locally in
 * apps/academorix/journeys/src/__tests__/console and apps/academorix/journeys/src/__tests__/journeys against the seed.
 */

const LOCALES = ["en", "ar"] as const;

const JOURNEYS: Array<[journey: string, paths: string[]]> = [
  ["register → pay", ["/finance/invoices", "/commerce/orders/new"]],
  ["RSVP → attendance", ["/schedule/calendar", "/attendance/registers"]],
  ["pickup", ["/health/pickup"]],
  ["refund", ["/commerce/refunds", "/commerce/refunds/new"]],
  ["transfer", ["/people/athletes"]],
  ["payroll", ["/finance/payroll", "/finance/payroll/new"]],
  ["booking", ["/schedule/facility-bookings", "/schedule/private-sessions/new"]],
  ["announcement", ["/communication/announcements", "/communication/announcements/new"]],
];

async function expectReadable(page: Page, locale: (typeof LOCALES)[number]): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
}

for (const locale of LOCALES) {
  test.describe(`journeys, ${locale}`, () => {
    test.use({ storageState: statePath("user") });

    test.beforeEach(async ({ page }) => {
      await useLocale(page, locale);
    });

    for (const [journey, paths] of JOURNEYS)
      test(`${journey} screens open`, async ({ page }) => {
        for (const path of paths)
          await test.step(path, async () => {
            await openConsole(page, path);
            await expect(page.getByTestId("no-access")).toHaveCount(0);
            // A `/new` route is a create flow over its list; the rest are pages with a title.
            await expect(
              path.endsWith("/new")
                ? page.getByRole("dialog").first()
                : page.getByRole("heading", { level: 1 }).first(),
            ).toBeVisible();
            await expectReadable(page, locale);
          });
      });

    test("register: sign-up opens signed out", async ({ browser, viewport }) => {
      // A fresh signed-out context: sign-up ends any session it finds, which would kill the
      // smoke user's session for the tests running beside it.
      const context = await browser.newContext({
        baseURL: smokeEnv().SMOKE_CONSOLE_URL,
        storageState: { cookies: [], origins: [] },
        viewport,
      });
      try {
        const page = await context.newPage();
        await useLocale(page, locale);
        await page.goto("/sign-up");
        await declineConsent(page);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectReadable(page, locale);
      } finally {
        await context.close();
      }
    });
  });
}
