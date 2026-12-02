import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";

/*
 * Row 3.10: full click-through at desktop (1440x900) and phone (375x812) widths.
 *
 * Every top-level console route in the rail definition (NAV, apps/academorix/console nav.ts) is opened as
 * the owner persona (storage state from auth.setup.ts). Each route must show no error boundary
 * and a visible h1; at 375 the page must not scroll sideways. Failures are collected per route
 * (test.step) and the test fails once at the end with the whole list.
 */
// nav.ts is read as text (importing it would pull the app's `import.meta.env` into this tsconfig).
// Item hrefs sit on their own line; the `create:` hrefs share a line with `{` and are skipped.
const navSource = readFileSync(
  join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "academorix",
    "console",
    "src",
    "components",
    "dashboard",
    "nav.ts",
  ),
  "utf8",
);
const routes = [
  ...new Set(
    [...navSource.matchAll(/^\s+href: (?:`\$\{D\}([^`]*)`|"([^"]*)"),$/gm)].map(
      (m) => m[1] ?? m[2] ?? "",
    ),
  ),
].filter((p) => p.startsWith("/"));

const viewports = [
  { name: "desktop 1440", width: 1440, height: 900 },
  { name: "phone 375", width: 375, height: 812 },
] as const;

async function check(page: Page, path: string, phone: boolean): Promise<string | null> {
  await page.goto(path);
  const h1 = page.getByRole("heading", { level: 1 }).first();
  // A crash and a missing page both draw the root boundary (root.tsx RouteError); a page that is
  // switched off or closed to the owner draws its own panel with an h1 (route-gate.tsx). None of
  // them is a working page, so each fails the route (review of row 3.10).
  const boundary = page
    .getByRole("alert")
    .filter({ hasText: /Something went wrong|Page not found/ });
  const gated = page.getByTestId("module-off").or(page.getByTestId("no-access"));
  await expect(h1.or(boundary).or(gated).first()).toBeVisible();
  if (await boundary.isVisible())
    return `error boundary (${(await boundary.innerText()).split("\n")[0]})`;
  if (await gated.first().isVisible()) return "route switched off or closed to the owner";
  await expect(h1).toBeVisible();
  if (phone) {
    // Never wait for network idle: live streams and polling keep the network busy. Wait for the
    // page's loading skeletons to go instead, then measure.
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const wide = await page.evaluate(() => {
      const out: string[] = [];
      const vw = window.innerWidth;
      for (const [name, el] of [
        ["page", document.scrollingElement],
        ["body", document.body],
        ["html", document.documentElement],
      ] as const)
        if (el && el.scrollWidth > vw + 1) out.push(`${name} ${el.scrollWidth} > ${vw}`);
      // The shell may scroll inside its own main container instead of the page.
      const main = document.querySelector<HTMLElement>("main, [data-scroll]");
      if (main && main.scrollWidth > main.clientWidth + 1)
        out.push(`main ${main.scrollWidth} > ${main.clientWidth}`);
      return out;
    });
    if (wide.length) return `scrolls sideways (${wide.join(", ")})`;
  }
  return null;
}

for (const vp of viewports) {
  test(`click-through, ${vp.name}: every rail route opens`, async ({ page, pageErrors }) => {
    test.setTimeout(routes.length * 30_000);
    await pinClock(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const failures: string[] = [];
    for (const path of routes) {
      await test.step(path, async () => {
        // An uncaught error is named with the route it happened on, not only at the end.
        const errorsBefore = pageErrors.length;
        try {
          const problem = await check(page, path, vp.width <= 375);
          if (problem) failures.push(`${path}: ${problem}`);
        } catch (e) {
          failures.push(`${path}: ${(e as Error).message.split("\n")[0]}`);
        }
        for (const err of pageErrors.slice(errorsBefore))
          failures.push(`${path}: uncaught error: ${err.split("\n")[0]}`);
      });
    }
    expect(failures, `${failures.length} of ${routes.length} routes failed`).toEqual([]);
  });
}
