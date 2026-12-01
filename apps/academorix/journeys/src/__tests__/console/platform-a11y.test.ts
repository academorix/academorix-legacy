import { scanA11y } from "../support/a11y";
import { expect, test } from "../support/console-test";

/*
 * Spec 051 task 1.16: axe (WCAG 2.2 AA) on the console's top-level routes in light + dark and
 * LTR + RTL. A route fails on any critical violation; serious and below are attached to the
 * test (axe-*.json + the a11y annotation) and listed in test-results/a11y until they are
 * burnt down. Set A11Y_FAIL_ON_VIOLATION=1 to fail on serious as well.
 *
 * Needs `encore run` + the dev seed (see playwright.config.ts). Run:
 *   pnpm --filter @academorix/journeys exec playwright test src/__tests__/console/platform-a11y.test.ts --project=console
 */
const FAIL_ON_SERIOUS = process.env.A11Y_FAIL_ON_VIOLATION === "1";

const routes: { path: string; heading: string | RegExp }[] = [
  { path: "/", heading: "Overview" },
  { path: "/people/athletes", heading: "Athletes" },
  { path: "/teams", heading: "Teams" },
  { path: "/schedule/calendar", heading: "Schedule" },
  { path: "/finance/invoices", heading: "Invoices" },
  { path: "/front-desk", heading: "Reception" },
  { path: "/communication/announcements", heading: "Announcements" },
  { path: "/reports", heading: "Reports" },
  { path: "/health/safeguarding", heading: "Safeguarding" },
  { path: "/settings/general", heading: "General" },
];

const variants = [
  { mode: "light", locale: "en", dir: "ltr" },
  { mode: "dark", locale: "en", dir: "ltr" },
  { mode: "light", locale: "ar", dir: "rtl" },
  { mode: "dark", locale: "ar", dir: "rtl" },
] as const;

test.use({ viewport: { width: 1440, height: 900 } });

for (const v of variants) {
  test.describe(`axe — ${v.mode} / ${v.dir}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: v.mode });
      await page.addInitScript(
        ({ mode, locale }) => {
          try {
            window.localStorage.setItem("academorix.console.locale", locale);
            window.localStorage.setItem("academorix.console.theme", mode);
            window.localStorage.setItem(
              "academorix.appearance",
              JSON.stringify({ mode, preset: "academy", textSize: "md" }),
            );
          } catch {
            /* storage blocked: the dir / class assertions below fail loudly */
          }
        },
        { mode: v.mode, locale: v.locale },
      );
    });

    for (const r of routes) {
      test(`${r.path}`, async ({ page }, testInfo) => {
        await page.goto(r.path);
        await expect(page.locator("html")).toHaveAttribute("dir", v.dir);
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${v.mode}\\b`));
        await expect(page.getByRole("main").or(page.locator("main")).first()).toBeVisible();
        if (v.locale === "en")
          await expect(
            page.getByRole("heading", { name: r.heading, level: 1 }).first(),
          ).toBeVisible();
        await page.waitForLoadState("networkidle");
        const label = `${r.path === "/" ? "overview" : r.path}-${v.mode}-${v.dir}`;
        const { violations } = await scanA11y(page, testInfo, label);
        const blocking = violations.filter(
          (x) => x.impact === "critical" || (FAIL_ON_SERIOUS && x.impact === "serious"),
        );
        expect(blocking, `${label}: ${blocking.map((x) => x.id).join(", ")}`).toEqual([]);
      });
    }
  });
}
