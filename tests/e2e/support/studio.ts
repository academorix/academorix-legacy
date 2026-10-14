import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/**
 * Create a new board from /studio with default settings (first team, first surface).
 * Waits for the canvas to be visible.
 */
export async function createBoard(page: Page) {
  // Navigate to Studio home
  await page.goto("/studio");

  // Click "New board" button
  await page.getByRole("button", { name: "New board" }).click();

  // Wait for the create form dialog
  await expect(page.getByRole("heading", { name: "New board" })).toBeVisible();

  // Submit the form with defaults (first team, first surface)
  await page.getByRole("button", { name: "Create" }).click();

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
