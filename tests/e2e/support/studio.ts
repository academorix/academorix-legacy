import { readFileSync } from "node:fs";

import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

type Catalog = Record<string, string>;
const catalogs: Record<string, Catalog> = {};
/** The console's message catalog for a language (the Arabic specs create boards too). */
const catalog = (lang: string): Catalog =>
  (catalogs[lang] ??= JSON.parse(
    readFileSync(
      new URL(`../../../packages/figentra/i18n/locales/${lang}.json`, import.meta.url),
      "utf8",
    ),
  ) as Catalog);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The catalog of the page's language (`<html lang>`, set by the i18n provider once it mounts),
 * with `{name}` placeholders filled. Studio labels are read from it, never hard-coded, so the
 * Arabic specs use the same helpers.
 */
export async function studioText(page: Page) {
  await expect(page.locator("html[dir]")).toBeAttached();
  const lang = (await page.locator("html").getAttribute("lang"))?.split("-")[0] || "en";
  const t = catalog(lang);
  return (key: string, vars: Record<string, string | number> = {}) => {
    const s = t[key];
    if (s === undefined) throw new Error(`no catalog entry ${key} (${lang})`);
    return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  };
}

/**
 * Daniel Costa (consoleCoach) edits U12 Girls (football, head coach) and the Junior Tennis Group.
 * The board specs draw football things (formations, a full squad), so they pick the football
 * team; the create form would otherwise default to the first team by name (tennis).
 */
export const FOOTBALL_TEAM = "U12 Girls";

/**
 * Create a new board from /studio for `team` (default: the coach's football team, its first
 * surface) and wait for the editor's canvas.
 */
export async function createBoard(page: Page, { team = FOOTBALL_TEAM }: { team?: string } = {}) {
  await page.goto("/studio");
  const t = await studioText(page);

  // The header action reads "Board" (console.studio.home.board); "New board" is the form heading.
  await page.getByRole("button", { name: t("console.studio.home.board"), exact: true }).click();
  await expect(
    page.getByRole("heading", { name: t("console.studio.home.newBoard") }),
  ).toBeVisible();

  const create = page.getByRole("button", { name: t("console.studio.home.create"), exact: true });
  const form = page.locator("form").filter({ has: create });
  // The Team picker's trigger is named "<team · sport> Team"; the page's own team filter is
  // outside the form. Its popover (search field + list) holds options "<team> · <sport>".
  const teamPicker = form.getByRole("button", {
    name: new RegExp(`${escape(t("console.studio.plan.team"))}$`),
  });
  const wanted = new RegExp(`^${escape(team)}`);
  if (!wanted.test((await teamPicker.textContent())?.trim() ?? "")) {
    const list = page.locator('[role="listbox"]:visible').last();
    for (let attempt = 0; !(await list.isVisible().catch(() => false)); attempt++) {
      if (attempt >= 3) throw new Error("the Team picker did not open");
      if (attempt % 2 === 0) await teamPicker.click();
      else {
        await teamPicker.focus();
        await teamPicker.press("ArrowDown");
      }
      await list.waitFor({ state: "visible", timeout: 2_000 }).catch(() => undefined);
    }
    await list.getByRole("option", { name: wanted }).first().click();
    await expect(teamPicker).toContainText(team);
  }
  await create.click();

  // The editor is a lazy chunk (Konva) on a loaded CI runner: allow it more than one expect.
  await expect(page).toHaveURL(/\/studio\/boards\/brd_/, { timeout: 20_000 });
  await expect(page.getByTestId("studio-board-canvas")).toBeVisible({ timeout: 20_000 });
}

/** The board itself: the focusable `application` region inside the canvas test id. */
export async function boardCanvas(page: Page): Promise<Locator> {
  const t = await studioText(page);
  return page.getByRole("application", { name: t("console.studio.canvas.label") });
}

/**
 * The squad list beside the board. Each row is a dnd-kit draggable, so its role is `button`
 * (aria-roledescription "draggable"), not `listitem`; its name is
 * "{player}. Drag onto the board." with ", on the board" once placed.
 */
export async function rosterRows(page: Page): Promise<Locator> {
  const t = await studioText(page);
  return page
    .getByRole("list", { name: t("console.studio.roster.squad"), exact: true })
    .getByRole("button");
}

/** A squad row that is not on the board yet, and the player's name as the row shows it. */
export async function freeRosterRow(page: Page): Promise<{ row: Locator; name: string }> {
  const t = await studioText(page);
  const rows = await rosterRows(page);
  await expect(rows.first()).toBeVisible();
  const row = rows.filter({ hasNotText: t("console.studio.roster.onBoard") }).first();
  // The row's text is "#7 Name … position …"; the name is the truncating span.
  const name = ((await row.locator(".truncate").first().textContent()) ?? "").trim();
  if (!name) throw new Error("no free squad row with a name");
  return { row: (await rosterRows(page)).filter({ hasText: name }).first(), name };
}

/** Assert a player's squad row reads "On board" (visible chip and the row's accessible name). */
export async function expectOnBoard(page: Page, row: Locator) {
  const t = await studioText(page);
  await expect(row).toContainText(t("console.studio.roster.onBoard"));
  await expect(row).toHaveAttribute(
    "aria-label",
    new RegExp(escape(t("console.studio.roster.onBoardSuffix"))),
  );
}

/**
 * Drag a squad row to a point on the board (client coordinates). dnd-kit's pointer sensor
 * starts after 4 px, so the pointer moves past that first, then in steps to the target.
 */
export async function dragRosterRow(page: Page, row: Locator, to: { x: number; y: number }) {
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  if (!box) throw new Error("squad row has no box");

  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 8, centerY);

  const steps = 10;
  const dx = (to.x - (centerX + 8)) / steps;
  const dy = (to.y - centerY) / steps;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(centerX + 8 + dx * i, centerY + dy * i);
  }

  await page.mouse.up();
}

/**
 * Apply the surface's first formation from the Formation tab (football-11: "4-3-3"), so the
 * board has players to move.
 */
export async function applyFirstFormation(page: Page) {
  const t = await studioText(page);
  const tabs = page.getByRole("tablist", { name: t("console.studio.board.panels"), exact: true });
  await tabs
    .getByRole("tab", { name: t("console.studio.board.tab.formation"), exact: true })
    .click();
  const first = page
    .getByRole("tabpanel")
    .getByRole("button", { name: /\d-\d(-\d)+/ })
    .first();
  const name = ((await first.textContent()) ?? "").trim();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  return name;
}

/*
 * The studio has three live regions: the board's drop announcement, the status bar (zoom +
 * selection) and dnd-kit's own. A bare getByRole("status") is a strict-mode violation.
 */

/** The board's "X added to the board" / "X replaced Y" announcement (English or Arabic). */
export const placedAnnouncement = (page: Page) =>
  page
    .getByRole("status")
    .filter({ hasText: /added to the board|replaced|إلى الرقعة|أبدل/i })
    .first();

/** The studio status bar: zoom and the selection count. */
export const studioStatusBar = (page: Page) => page.locator('[data-slot="studio-status-bar"]');
