import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { signInOnMock } from "./support/mock";

/*
 * Blocking axe scan (WCAG 2.0/2.1 A and AA, 2.2 AA) of Oversight on the mock server (ACA-819, REMAINING-TASKS
 * row 21.5): the `oversight-a11y` and `oversight-a11y-rtl` Playwright projects, over `/` signed in (the command
 * centre), the sign-in (`/` signed out) and the public register (`/register`), each in English and, in the
 * `-rtl` project, in Arabic (`dir="rtl"`). Like the console's `a11y/console.spec.ts`, every violation fails;
 * the wider, report-only scan of every route stays `apps/oversight/oversight/__tests__/a11y/run.mjs`.
 */

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Runs axe on the page as it is and answers one line per violation (rule, impact, where). */
async function violationsOf(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
}

const PAGES: readonly {
  readonly name: string;
  readonly path: string;
  readonly signedIn: boolean;
}[] = [
  { name: "sign-in", path: "/", signedIn: false },
  { name: "public register", path: "/register", signedIn: false },
  { name: "command centre", path: "/", signedIn: true },
];

for (const target of PAGES) {
  test(`axe: ${target.name} (${target.path})`, async ({ page }, testInfo) => {
    const dir = testInfo.project.name.endsWith("-rtl") ? "rtl" : "ltr";
    if (target.signedIn) await signInOnMock(page);
    await page.goto(target.path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    // Let the page settle (fonts, charts drawn after their data) before axe reads its colours.
    await page.waitForLoadState("networkidle");
    expect(await violationsOf(page)).toEqual([]);
  });
}
