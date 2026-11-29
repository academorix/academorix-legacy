import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";
import { choose, picker, setFilter } from "../support/ui";

/*
 * Schedule › Matches (/schedule/matches): every match event — competition fixtures and
 * friendlies — with RSVPs, lineup, register and result. Owner: the list, the filters, the
 * row drawer and "Add friendly" (the new-session flow with the kind preset). Coach (Daniel):
 * his teams only, and no "Add friendly". 1440 + 375 screenshots go to the report, and to
 * E2E_MATCHES_SHOTS=<dir> when set.
 */

const SHOTS = process.env.E2E_MATCHES_SHOTS;

async function shoot(page: Page, name: string) {
  const body = await page.screenshot({ fullPage: false });
  await test.info().attach(`${name}.png`, { body, contentType: "image/png" });
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });
  }
}

const grid = (page: Page) => page.getByRole("grid", { name: "Matches" });
const dataRows = (page: Page) =>
  grid(page)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader") });

async function ready(page: Page) {
  await expect(
    grid(page)
      .getByRole("row")
      .nth(1)
      .or(page.getByRole("list", { name: "Matches" }).getByRole("listitem").first()),
  ).toBeVisible();
}

// No pinned clock (as in rsvp.spec): the demo world is built around the real date (eight weeks
// back, four ahead), and "Past" / "Upcoming" are measured against the browser's clock. Pinned to
// FIXED_NOW (28 Sep 2026) there is nothing played before it, so Past was an empty list.

test.describe("matches (owner)", () => {
  test("the nav item opens the matches page, not the fixtures board", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    await expect(page.locator('a[href*="view=matches"]')).toHaveCount(0);
    const nav = page.getByRole("complementary", { name: "Console navigation" });
    await nav.getByRole("row", { name: "Matches", exact: true }).click();
    await expect(page).toHaveURL(/\/schedule\/matches$/);
    await expect(page.getByRole("heading", { level: 1, name: "Matches" })).toBeVisible();
  });

  test("lists match events; the type, home/away and past filters narrow it", async ({ page }) => {
    await openConsole(page, "/schedule/matches");
    await ready(page);
    // The table pages 20 rows at a time: compare the totals the pagination summary states.
    const total = async () =>
      Number(
        /of (\d+)/.exec(
          (await page
            .getByRole("navigation", { name: "pagination" })
            .getByText(/^Showing /)
            .textContent()) ?? "",
        )?.[1],
      );
    const all = await total();
    expect(all).toBeGreaterThan(2);
    // Competition games link to their fixture; friendlies say so.
    await expect(
      grid(page)
        .getByRole("link", { name: /League|Cup|Gala/ })
        .first(),
    ).toBeVisible();
    await expect(grid(page).getByText("Friendly").first()).toBeVisible();

    await setFilter(page, "Type", "Friendly");
    const friendlies = dataRows(page);
    await expect(friendlies.first()).toBeVisible();
    await expect.poll(total).toBeLessThan(all);
    await expect(grid(page).getByRole("link", { name: /League|Cup|Gala/ })).toHaveCount(0);

    await setFilter(page, "Type", /^Competition and/);
    await setFilter(page, "Home/away", "Away");
    const away = dataRows(page);
    await expect(away.first()).toBeVisible();
    for (const row of await away.all()) await expect(row).toContainText("Away");

    // The Away narrowing stays on when the list switches to Past, and the seed's played matches are not all away
    // (train 13b: Past + Away listed none, "Played: 0"): clear it first, so Past is judged as the whole played list.
    await setFilter(page, "Home/away", "Home and away");

    // Past: played matches carry a result and a submitted register.
    await page
      .getByRole("radio", { name: "Past" })
      .or(page.getByRole("tab", { name: "Past" }))
      .click();
    await expect(page).toHaveURL(/when=past/);
    await ready(page);
    await expect(grid(page).getByText("Submitted").first()).toBeVisible();
    await expect(
      grid(page)
        .getByText(/\d+–\d+/)
        .first(),
    ).toBeVisible();
  });

  test("a row opens the match drawer", async ({ page }) => {
    await openConsole(page, "/schedule/matches?when=past");
    await ready(page);
    await dataRows(page).first().getByRole("rowheader").click();
    const drawer = page.getByRole("dialog", { name: / match$/ });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("Kick-off")).toBeVisible();
    await expect(drawer.getByText("RSVPs")).toBeVisible();
  });

  test("Add friendly opens the new-session flow with the match kind preset", async ({ page }) => {
    await openConsole(page, "/schedule/matches");
    await page.getByRole("button", { name: "Add friendly" }).click();
    await expect(page).toHaveURL(/\/schedule\/matches\/new\?kind=match$/);
    const flow = page.getByRole("dialog", { name: "New session" });
    await choose(page, picker(flow, /Team\*$/), /^U10 Boys/);
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(picker(flow, /Session type\*?$/)).toHaveAccessibleName(/^Match \/ fixture /);
  });

  for (const width of [1440, 375] as const)
    test(`renders at ${width}px without horizontal scroll`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.goto("/schedule/matches");
      await expect(page.getByRole("heading", { level: 1, name: "Matches" })).toBeVisible();
      await ready(page);
      await page.waitForTimeout(300);
      const { scroll, vw } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        vw: window.innerWidth,
      }));
      expect(scroll, "no horizontal page scroll").toBeLessThanOrEqual(vw);
      await shoot(page, `matches-owner-${width}`);
    });
});

test.describe("matches (coach)", () => {
  test.use({ persona: "consoleCoach" });

  test("Daniel sees his teams' matches only, and no Add friendly", async ({ page }) => {
    await openConsole(page, "/schedule/matches");
    await ready(page);
    await expect(page.getByRole("heading", { level: 1, name: "Matches" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add friendly" })).toHaveCount(0);
    const teams = await dataRows(page).getByRole("rowheader").allInnerTexts();
    expect(teams.length).toBeGreaterThan(0);
    for (const t of teams) expect(t).toMatch(/^(U10 Boys|U12 Girls)/);
    await expect(grid(page)).not.toContainText("Advanced Swim Squad");
    // His competition games still link to their fixture.
    await expect(
      grid(page)
        .getByRole("link", { name: /League|Cup/ })
        .first(),
    ).toBeVisible();
    await shoot(page, "matches-coach-1440");
  });
});
