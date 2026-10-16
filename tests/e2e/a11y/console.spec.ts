import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/*
 * Blocking axe scan (WCAG 2.0/2.1 A+AA, 2.2 AA) of the console's public routes — the `a11y` and
 * `a11y-rtl` Playwright projects that cap-a11y-strict runs in the figentra verify phase
 * (apps/console/figentra.yaml `checks.config.a11y.routes` mirrors this list). Signed-in pages are
 * scanned, report-only, by console/a11y.spec.ts against the real backend.
 */
// /desktop/sign-in without its parameters is the "invalid link" state of the desktop app's browser sign-in.
const routes = ["/sign-in", "/sign-up", "/forgot-password", "/desktop/sign-in"];

for (const route of routes) {
  test(`axe: ${route}`, async ({ page }, testInfo) => {
    const dir = testInfo.project.name.endsWith("-rtl") ? "rtl" : "ltr";
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map(
        (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
      ),
    ).toEqual([]);
  });
}
