import { expectNoBlockingViolations } from "../support/a11y";
import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";

/*
 * axe-core WCAG 2.2 AA scan of key console pages. Violations are attached to each test and
 * written to test-results/a11y/*.json. Critical and serious ones fail the test (backlog 3.9, no
 * report-only switch); moderate / minor stay in the attachment.
 *
 * Part of mission: Zero critical accessibility violations.
 * Run: pnpm e2e:console
 */

const pages: { path: string; heading: string | RegExp; persona?: "owner" | "frontDesk" }[] = [
  { path: "/", heading: "Overview" },
  { path: "/people/athletes", heading: "Athletes" },
  { path: "/people/athletes/new", heading: "Athletes" },
  { path: "/schedule/calendar", heading: "Schedule" },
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
        await page.waitForLoadState("networkidle");
        await expectNoBlockingViolations(page, testInfo, p.path === "/" ? "overview" : p.path);
      });
    });
  }
});
