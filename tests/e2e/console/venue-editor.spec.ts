import type { Page } from "@playwright/test";

import { expect, test } from "../support/console-test";
import { DOWNTOWN, venueByName } from "./venue-support";

/*
 * The Venue editor (/academy/facilities/venues/:venueId/edit; VENUE-3D-REQUIREMENTS 9.2 T4, E1 to E4):
 * drop a padel court from the library at its standard size (20 x 10 m, International Padel Federation,
 * ADR 0058), undo it, redo it. Plan only (reduced motion), so no graphics context is needed.
 *
 * It edits the DRAFT of the demo world's Downtown Sports Park, which autosaves, and then undoes its own
 * change so the draft ends as it began. Chromium only: three browser projects must not edit one draft at
 * the same time (the server would answer "changed by someone else" to the later ones).
 */

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "chromium", "one project edits the shared demo draft");
});

/** The number in the library's "On the plan (n)" tab. */
async function placedCount(page: Page): Promise<number> {
  const label =
    (await page.getByRole("tab", { name: /^On the plan \(\d+\)$/ }).textContent()) ?? "";
  return Number(/\((\d+)\)/.exec(label)?.[1]);
}

test("drop a padel court, see 20 by 10 m in the properties, undo and redo", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const venue = await venueByName(page, DOWNTOWN);
  expect(venue.canManage, "the owner draws venues").toBe(true);

  await page.goto(`/academy/facilities/venues/${venue.venueId}/edit`);
  await expect(page.getByTestId("venue-editor")).toBeVisible();
  const saved = page.getByTestId("save-state");
  await expect(saved).toHaveText("Saved");
  const undo = page.getByTestId("undo");
  const redo = page.getByTestId("redo");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  const before = await placedCount(page);

  // drop it: a click on the library entry places the kind in the middle of the plan at its standard size
  await page.getByRole("tab", { name: "Library" }).click();
  await page.getByTestId("kind-padel").click();
  const props = page.getByTestId("space-props");
  await expect(props).toBeVisible();
  await expect(props.getByLabel("Width (m)")).toHaveValue(/^20(\.0+)?\s*m$/);
  await expect(props.getByLabel("Depth (m)")).toHaveValue(/^10(\.0+)?\s*m$/);
  await expect.poll(() => placedCount(page)).toBe(before + 1);
  await expect(undo).toBeEnabled();

  // undo takes it away
  await undo.click();
  await expect.poll(() => placedCount(page)).toBe(before);
  await expect(props).toHaveCount(0);
  await expect(redo).toBeEnabled();

  // redo brings it back with the same size
  await redo.click();
  await expect.poll(() => placedCount(page)).toBe(before + 1);
  await expect(props.getByLabel("Width (m)")).toHaveValue(/^20(\.0+)?\s*m$/);
  await expect(props.getByLabel("Depth (m)")).toHaveValue(/^10(\.0+)?\s*m$/);

  // leave the draft as we found it
  await undo.click();
  await expect.poll(() => placedCount(page)).toBe(before);
  await expect(saved).toHaveText("Saved");
});
