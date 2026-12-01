import type { Page } from "@playwright/test";
import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";
import {
  applyFirstFormation,
  createBoard,
  dragRosterRow,
  expectOnBoard,
  freeRosterRow,
  placedAnnouncement,
} from "../support/studio";

/*
 * Studio drag-and-drop: roster → board.
 * Depends on brief 03-studio-squad-dnd-replace-remove (canvas testid + status region).
 * Squad rows are dnd-kit draggables (role button inside the "Squad" list), see src/__tests__/support/studio.ts.
 */

test.use({ persona: "consoleCoach" });

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

/**
 * Helper to set Arabic locale before page load (RTL test).
 */
async function arabic(page: Page) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem("academorix.console.locale", "ar");
    } catch {
      /* storage blocked — the test will fail on dir=rtl */
    }
  });
}

/** Drag the first free squad member to a fraction of the board; returns the row. */
async function dropFreeAthlete(page: Page, at: { fx: number; fy: number }) {
  const canvas = page.getByTestId("studio-board-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Canvas not found");
  const { row } = await freeRosterRow(page);
  await dragRosterRow(page, row, { x: box.x + box.width * at.fx, y: box.y + box.height * at.fy });
  return row;
}

test.describe("studio drag-and-drop (default zoom)", () => {
  test("drag athlete onto an empty pitch area", async ({ page }) => {
    await createBoard(page);

    // Drop at 25% from top-left (empty area)
    const row = await dropFreeAthlete(page, { fx: 0.25, fy: 0.25 });

    // Assert status region announces (either "added" or "replaced")
    await expect(placedAnnouncement(page)).toBeAttached();

    // The athlete's row now reads "On board"
    await expectOnBoard(page, row);
  });
});

test.describe("studio drag-and-drop (zoom levels)", () => {
  test("zoom in twice, drag athlete at second zoom level", async ({ page }) => {
    await createBoard(page);

    // Zoom in twice
    const zoomInBtn = page.getByRole("button", { name: /Zoom in/i });
    await zoomInBtn.click();
    await zoomInBtn.click();

    // Drop at a different empty point (35% from top-right)
    const row = await dropFreeAthlete(page, { fx: 0.65, fy: 0.35 });

    await expect(placedAnnouncement(page)).toBeAttached();
    await expectOnBoard(page, row);
  });

  test("fit, zoom out once, drag athlete with pan offset", async ({ page }) => {
    await createBoard(page);

    // Fit to reset zoom/pan
    await page.getByRole("button", { name: /Fit/i }).click();

    // Zoom out once
    await page.getByRole("button", { name: /Zoom out/i }).click();

    // Drop at a third point (40% from bottom-left)
    const row = await dropFreeAthlete(page, { fx: 0.4, fy: 0.6 });

    await expect(placedAnnouncement(page)).toBeAttached();
    await expectOnBoard(page, row);
  });
});

test.describe("studio drag-and-drop (replace)", () => {
  test("apply formation then drag athlete onto existing token", async ({ page }) => {
    await createBoard(page);

    // A football formation puts generic tokens on the pitch.
    await applyFirstFormation(page);

    // Drop near the centre of the canvas, where a token likely sits.
    const row = await dropFreeAthlete(page, { fx: 0.5, fy: 0.5 });

    // "replaced" when the drop hit a token, "added" when it missed: either is a placement.
    await expect(placedAnnouncement(page)).toBeAttached();
    await expectOnBoard(page, row);

    /*
     * Limitation: We approximate the token position as canvas centre. The actual
     * token position depends on formation slot placement, surface dimensions, and
     * current zoom/pan state. This test verifies that a drop in that general area
     * either replaces a token (if hit) or creates a new one (if miss), and that the
     * roster reflects the athlete is now on board.
     */
  });
});

test.describe("studio drag-and-drop (Arabic RTL)", () => {
  test.beforeEach(async ({ page }) => {
    await arabic(page);
  });

  test("RTL: drag athlete onto board, status in Arabic, row suffix in Arabic", async ({ page }) => {
    await createBoard(page);

    // Assert RTL mode (after the first navigation: about:blank has no dir)
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const row = await dropFreeAthlete(page, { fx: 0.3, fy: 0.3 });

    // The announcement is in Arabic ("… إلى الرقعة")
    await expect(placedAnnouncement(page)).toBeAttached();
    await expect(placedAnnouncement(page)).toContainText("إلى الرقعة");

    // The row's chip and accessible name carry the Arabic "on the board" (expectOnBoard reads
    // the page's catalog: "على اللوحة" / "، على اللوحة").
    await expectOnBoard(page, row);
  });
});
