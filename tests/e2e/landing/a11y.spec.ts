import { expect, test } from "@playwright/test";

import { scanA11y } from "../support/a11y";
import { openLanding } from "../support/landing";

/* axe-core WCAG 2.2 AA scan of key landing pages — REPORT ONLY (2B-10), like the console's. */
for (const path of ["/", "/pricing", "/demo", "/features", "/ar", "/ar/pricing"]) {
  test(`axe: ${path}`, async ({ page }, testInfo) => {
    await openLanding(page, path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await scanA11y(page, testInfo, path === "/" ? "home" : path);
  });
}
