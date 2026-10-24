import { expect, test } from "@playwright/test";

import { openConsole } from "../support/live/ui";
import { statePath } from "./support/env";

/*
 * Row 3.18 (ACA-488): one read-only check per module before it is relied on in production. Each
 * module's console page must open with its title, not the "module off" page and not "no access",
 * as the smoke owner. Paths follow `apps/console/src/lib/modules.ts`. Marketing stays off until
 * its launch, so it is not listed; `globalIds` stays off until 7.3.
 */
const MODULES: Array<[module: string, path: string]> = [
  ["bookings", "/schedule/facility-bookings"],
  ["trials", "/teams/trials"],
  ["privateSessions", "/schedule/private-sessions"],
  ["attendanceAnalytics", "/attendance/analytics"],
  ["performance", "/development/performance"],
  ["pathways", "/development/pathways"],
  ["awards", "/development/awards"],
  ["wearables", "/development/team-load"],
  ["studio", "/studio"],
  ["competition", "/competition"],
  // Medical records are written from an incident (clearance); the incidents list is their entry.
  ["medicalRecords", "/health/incidents"],
  ["safeguarding", "/health/safeguarding"],
  ["credentials", "/health/credentials"],
  ["accessLog", "/health/access-log"],
  ["expenses", "/finance/expenses"],
  ["payroll", "/finance/payroll"],
  ["financeOps", "/finance/overview"],
  ["messages", "/communication/messages"],
  ["reports", "/reports"],
  ["frontDesk", "/front-desk"],
];

test.describe("modules, smoke owner", () => {
  test.use({ storageState: statePath("user"), viewport: { width: 1440, height: 900 } });

  for (const [module, path] of MODULES)
    test(`${module} opens (${path})`, async ({ page }) => {
      await openConsole(page, path);
      await expect(page.getByTestId("module-off")).toHaveCount(0);
      await expect(page.getByTestId("no-access")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    });
});
