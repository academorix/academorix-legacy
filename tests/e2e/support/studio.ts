import { readFileSync } from "node:fs";

import type { Page } from "@playwright/test";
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

/**
 * Create a new board from /studio with default settings (first team, first surface).
 * Waits for the canvas to be visible.
 */
export async function createBoard(page: Page) {
  // Navigate to Studio home
  await page.goto("/studio");

  // The i18n provider sets <html lang dir> once it mounts; the labels follow that language.
  await expect(page.locator("html[dir]")).toBeAttached();
  const lang = (await page.locator("html").getAttribute("lang"))?.split("-")[0] || "en";
  const t = catalog(lang);

  // The header action reads "Board" (console.studio.home.board); "New board" is the form heading.
  await page.getByRole("button", { name: t["console.studio.home.board"], exact: true }).click();

  // Wait for the create form dialog
  await expect(
    page.getByRole("heading", { name: t["console.studio.home.newBoard"] }),
  ).toBeVisible();

  // Submit the form with defaults (first team, first surface)
  await page.getByRole("button", { name: t["console.studio.home.create"] }).click();

  // Wait for the board canvas to appear
  await expect(page.getByTestId("studio-board-canvas")).toBeVisible();
}

/**
 * Drag a roster row by athlete name to a target point on the board.
 * The point is in client coordinates.
 *
 * The row's accessible name follows the pattern shown in roster-panel.tsx:
 * console.studio.roster.dragLabel => "{player}. Drag onto the board." (or with ", on the board" suffix)
 */
export async function dragRosterRow(page: Page, name: string, to: { x: number; y: number }) {
  // Find the roster row containing the athlete name. The aria-label format is:
  // "{player}. Drag onto the board." for athletes not yet on board
  // "{player}, on the board. Drag onto the board." for athletes already on board
  const row = page
    .getByRole("listitem")
    .filter({
      hasText: name,
    })
    .first();

  // Get the bounding box for the row
  const box = await row.boundingBox();
  if (!box) throw new Error(`Roster row for ${name} not found`);

  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;

  // Start drag: move to centre, down, move 8px past activation distance (dnd-kit uses 4px)
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 8, centerY);

  // Move to target in at least 10 steps
  const steps = 10;
  const dx = (to.x - (centerX + 8)) / steps;
  const dy = (to.y - centerY) / steps;

  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(centerX + 8 + dx * i, centerY + dy * i);
  }

  // Drop
  await page.mouse.up();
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
