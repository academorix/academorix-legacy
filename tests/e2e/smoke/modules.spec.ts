import { expect, test } from "@playwright/test";

import { openConsole } from "../support/live/ui";
import { statePath } from "./support/env";

/*
 * Row 3.18 (ACA-488): one read-only check per module before it is relied on in production. Each
 * module's console page must open with its title, not the "module off" page and not "no access",
 * as the smoke owner. Paths follow `apps/console/src/lib/modules.ts`.
 *
 * Switched on by the owner's 2026-11-14 launch-scope decision: marketing (listed below), and
 * identityDocuments, medicalRecords, safeguarding and raiseConcern, which have no page this smoke
 * owner can open: identity documents and medical records live inside a person's profile, a
 * concern is a drawer, and the safeguarding workspace is the lead's alone (an owner or admin gets
 * "no access" by design, tested in `services/care/safety`). Off in production, so not listed:
 * community (waits for the owner's signature), globalIds and wearables (not usable at launch).
 */
const MODULES: Array<[module: string, path: string]> = [
  ["bookings", "/schedule/facility-bookings"],
  ["trials", "/teams/trials"],
  ["privateSessions", "/schedule/private-sessions"],
  ["attendanceAnalytics", "/attendance/analytics"],
  ["performance", "/development/performance"],
  ["pathways", "/development/pathways"],
  ["awards", "/development/awards"],
  ["studio", "/studio"],
  ["competition", "/competition"],
  ["incidents", "/health/incidents"],
  ["credentials", "/health/credentials"],
  ["accessLog", "/health/access-log"],
  ["expenses", "/finance/expenses"],
  ["payroll", "/finance/payroll"],
  ["financeOps", "/finance/overview"],
  ["messages", "/communication/messages"],
  ["reports", "/reports"],
  ["frontDesk", "/front-desk"],
  ["marketing", "/marketing"],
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
