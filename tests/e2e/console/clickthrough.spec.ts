import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";

/*
 * Row 3.10: full click-through at desktop (1440x900) and phone (375x812) widths.
 *
 * Every top-level console route in the rail definition (NAV, apps/console nav.ts) is opened as
 * the owner persona (storage state from auth.setup.ts). Each route must show no error boundary
 * and a visible h1; at 375 the page must not scroll sideways. Failures are collected per route
 * (test.step) and the test fails once at the end with the whole list.
 */
// nav.ts is read as text (importing it would pull the app's `import.meta.env` into this tsconfig).
// Item hrefs sit on their own line; the `create:` hrefs share a line with `{` and are skipped.
const navSource = readFileSync(
  join(import.meta.dirname, "../../../apps/console/src/components/dashboard/nav.ts"),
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
  const boundary = page.getByRole("alert").filter({ hasText: "Something went wrong" });
  await expect(h1.or(boundary).first()).toBeVisible();
  if (await boundary.isVisible()) return "error boundary (Something went wrong)";
  await expect(h1).toBeVisible();
  if (phone) {
    await page.waitForLoadState("networkidle");
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.scrollingElement?.scrollWidth ?? 0,
      client: document.scrollingElement?.clientWidth ?? 0,
    }));
    if (scroll > client + 1) return `horizontal page scroll (${scroll} > ${client})`;
  }
  return null;
}

for (const vp of viewports) {
  test(`click-through, ${vp.name}: every rail route opens`, async ({ page }) => {
    test.setTimeout(routes.length * 30_000);
    await pinClock(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const failures: string[] = [];
    for (const path of routes) {
      await test.step(path, async () => {
        try {
          const problem = await check(page, path, vp.width <= 375);
          if (problem) failures.push(`${path}: ${problem}`);
        } catch (e) {
          failures.push(`${path}: ${(e as Error).message.split("\n")[0]}`);
        }
      });
    }
    expect(failures, `${failures.length} of ${routes.length} routes failed`).toEqual([]);
  });
}
