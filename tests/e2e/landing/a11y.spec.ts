import { expect, test } from "@playwright/test";

import { expectNoBlockingViolations } from "../support/a11y";
import { openLanding } from "../support/landing";

/* axe-core WCAG 2.2 AA scan of key landing pages; a critical or serious violation fails the test (backlog 3.9). */
for (const path of ["/", "/pricing", "/demo", "/features", "/ar", "/ar/pricing"]) {
  test(`axe: ${path}`, async ({ page }, testInfo) => {
    await openLanding(page, path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expectNoBlockingViolations(page, testInfo, path === "/" ? "home" : path);
  });
}
