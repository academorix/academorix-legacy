import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { WCAG_22_AA_TAGS } from "../support/a11y";

/*
 * Blocking axe scan (WCAG 2.0 / 2.1 / 2.2 A + AA, every violation of any impact) of the console's
 * public routes — the `a11y` and `a11y-rtl` Playwright projects that cap-a11y-strict runs in the
 * figentra verify phase (apps/console/figentra.yaml `checks.config.a11y.routes` mirrors this list).
 * Signed-in pages are scanned by console/a11y.spec.ts and console/platform-a11y.spec.ts against the
 * real backend; there a critical or serious violation fails the test.
 */
// /desktop/authorize without its parameters is the "invalid link" state of the desktop app's browser sign-in.
const routes = ["/sign-in", "/sign-up", "/forgot-password", "/desktop/authorize"];

for (const route of routes) {
  test(`axe: ${route}`, async ({ page }, testInfo) => {
    const dir = testInfo.project.name.endsWith("-rtl") ? "rtl" : "ltr";
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA_TAGS).analyze();
    expect(
      violations.map(
        (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
      ),
    ).toEqual([]);
  });
}
