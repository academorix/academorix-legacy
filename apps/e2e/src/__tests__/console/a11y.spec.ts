import { scanA11y } from "../support/a11y";
import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";

/*
 * axe-core WCAG 2.2 AA scan of key console pages. Violations are attached to each test and
 * written to test-results/a11y/*.json. Critical and serious ones fail the test (backlog 3.9);
 * moderate / minor stay report-only. Set A11Y_REPORT_ONLY=1 to run without failing.
 *
 * Part of mission: Zero critical accessibility violations.
 * Run: pnpm academorix e2e console
 */
const REPORT_ONLY = process.env.A11Y_REPORT_ONLY === "1";

const pages: {
  path: string;
  heading: string | RegExp;
  persona?: "owner" | "frontDesk";
  /** A selector that shows the view under test has rendered. */
  ready?: string;
}[] = [
  { path: "/", heading: "Overview" },
  { path: "/people/athletes", heading: "Athletes" },
  { path: "/people/athletes/new", heading: "Athletes" },
  { path: "/schedule/calendar", heading: "Schedule" },
  // The month view: its own pills, dates and outside-month days (`?view=month` deep-links it).
  {
    path: "/schedule/calendar?view=month",
    heading: "Schedule",
    ready: '[data-slot="agenda-month-grid"]',
  },
  { path: "/finance/invoices", heading: "Invoices" },
  { path: "/commerce/refunds", heading: "Refunds" },
  { path: "/commerce/wallets", heading: "Wallets" },
  { path: "/communication/announcements/new", heading: "Announcements" },
  { path: "/settings/general", heading: "General" },
  { path: "/settings/users", heading: "Users & access" },
  { path: "/settings/audit", heading: /Audit log/ },
  { path: "/health/safeguarding", heading: "Safeguarding" },
  { path: "/front-desk", heading: "Reception", persona: "frontDesk" },
];

test.describe("accessibility scan", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  for (const p of pages) {
    test.describe(p.path, () => {
      if (p.persona) test.use({ persona: p.persona });
      test(`axe: ${p.path}`, async ({ page }, testInfo) => {
        await page.goto(p.path);
        await expect(
          page.getByRole("heading", { name: p.heading, level: 1 }).first(),
        ).toBeVisible();
        if (p.ready) await expect(page.locator(p.ready).first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        const summary = await scanA11y(page, testInfo, p.path === "/" ? "overview" : p.path);
        if (!REPORT_ONLY) {
          expect(
            summary.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
          ).toEqual([]);
        }
      });
    });
  }
});
