import type { Page } from "@playwright/test";
import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";
import { boardCanvas, createBoard, studioStatusBar } from "../support/studio";

/*
 * Studio context menu (spec 056 §23): right-click on canvas, player, arrow, zone.
 * Keyboard navigation (Shift+F10, arrows, Escape, Home/End), and Arabic RTL.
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

/**
 * Right-click on the canvas at a specific position.
 */
async function rightClick(page: Page, x: number, y: number) {
  const canvas = page.getByTestId("studio-board-canvas");
  await canvas.click({ button: "right", position: { x, y } });
}

/**
 * Get the context menu element.
 */
function menu(page: Page) {
  return page.getByTestId("studio-context-menu");
}

/**
 * Drag to draw an element on the canvas.
 */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const steps = 10;
  const dx = (to.x - from.x) / steps;
  const dy = (to.y - from.y) / steps;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + dx * i, from.y + dy * i);
  }
  await page.mouse.up();
}

test.describe("canvas context menu", () => {
  test("right-click empty pitch shows Paste (disabled), Add player here, Select all", async ({
    page,
  }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Right-click in empty area
    await rightClick(page, box.width * 0.25, box.height * 0.25);

    // Menu is visible
    const m = menu(page);
    await expect(m).toBeVisible();

    // Items are present
    await expect(m.getByRole("menuitem", { name: "Paste" })).toBeVisible();
    await expect(m.getByRole("menuitem", { name: /Add player here/i })).toBeVisible();
    await expect(m.getByRole("menuitem", { name: /Select all/i })).toBeVisible();

    // Paste is disabled (no clipboard)
    await expect(m.getByRole("menuitem", { name: "Paste" })).toBeDisabled();
  });

  test("choose Add player here creates a player token", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Right-click and add player
    await rightClick(page, box.width * 0.3, box.height * 0.3);
    const m = menu(page);
    await m.getByRole("menuitem", { name: /Add player here/i }).click();

    // Status shows "1 selected"
    const status = studioStatusBar(page);
    await expect(status).toContainText(/1 selected/);

    // Undo button is enabled
    await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
  });

  test("Select all selects all elements", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Add a player via keyboard shortcut
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("p");
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });

    // Right-click and select all
    await rightClick(page, box.width * 0.5, box.height * 0.5);
    const m = menu(page);
    await m.getByRole("menuitem", { name: /Select all/i }).click();

    // Status shows selection count
    const status = studioStatusBar(page);
    await expect(status).toContainText(/\d+ selected/);
  });
});

test.describe("player token context menu", () => {
  test("player menu shows Duplicate, Bring to front, Delete (no athlete: Assign athlete)", async ({
    page,
  }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Add a player using keyboard shortcut
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("p");
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });

    // Switch to select tool
    await page.keyboard.press("v");

    // Right-click on the player
    await rightClick(page, box.width * 0.3, box.height * 0.3);

    const m = menu(page);
    await expect(m).toBeVisible();

    // Items are present
    await expect(m.getByRole("menuitem", { name: /Duplicate/i })).toBeVisible();
    await expect(m.getByRole("menuitem", { name: /Bring to front/i })).toBeVisible();
    await expect(m.getByRole("menuitem", { name: /Delete/i })).toBeVisible();

    // Assign athlete is present (disabled if squad is empty, enabled otherwise)
    const assignItem = m.getByRole("menuitem", { name: /Assign athlete/i });
    await expect(assignItem).toBeVisible();
    // Note: disabled state depends on squad, so we only assert visibility
  });

  test("Duplicate creates a second token", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Add a player
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("p");
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });

    // Switch to select tool
    await page.keyboard.press("v");

    // Right-click and duplicate
    await rightClick(page, box.width * 0.3, box.height * 0.3);
    const m = menu(page);
    await m.getByRole("menuitem", { name: /Duplicate/i }).click();

    // Status shows selection count changes to 1 (new token selected)
    const status = studioStatusBar(page);
    await expect(status).toContainText(/1 selected/);

    // Undo is enabled (can undo the duplicate)
    const undoBtn = page.getByRole("button", { name: "Undo" });
    await expect(undoBtn).toBeEnabled();

    // Undo removes the duplicate
    await undoBtn.click();
    await expect(undoBtn).toBeEnabled();

    // Undo again removes the original player
    await undoBtn.click();
    await expect(undoBtn).toBeDisabled();
  });

  test("Delete removes the token", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Add a player
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("p");
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });

    // Switch to select tool
    await page.keyboard.press("v");

    // Right-click and delete
    await rightClick(page, box.width * 0.3, box.height * 0.3);
    const m = menu(page);
    await m.getByRole("menuitem", { name: /Delete/i }).click();

    // Status shows "No selection"
    const status = studioStatusBar(page);
    await expect(status).toContainText(/No selection/i);
  });
});

test.describe("arrow context menu", () => {
  test("arrow menu shows types as menuitemradio with Pass checked by default", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Draw an arrow using tool key 1 (Pass arrow)
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("1");

    const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.4 };
    const to = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.4 };
    await drag(page, from, to);

    // Switch to select tool
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");

    // Right-click on arrow midpoint
    const midX = (from.x + to.x) / 2 - box.x;
    const midY = (from.y + to.y) / 2 - box.y;
    await rightClick(page, midX, midY);

    const m = menu(page);
    await expect(m).toBeVisible();

    // Four arrow types are menuitemradio
    const passItem = m.getByRole("menuitemradio", { name: /Pass/i });
    const runItem = m.getByRole("menuitemradio", { name: /Run/i });
    const dribbleItem = m.getByRole("menuitemradio", { name: /Dribble/i });
    const shotItem = m.getByRole("menuitemradio", { name: /Shot/i });

    await expect(passItem).toBeVisible();
    await expect(runItem).toBeVisible();
    await expect(dribbleItem).toBeVisible();
    await expect(shotItem).toBeVisible();

    // Pass is checked by default
    await expect(passItem).toHaveAttribute("aria-checked", "true");

    // Other items present
    await expect(m.getByRole("menuitem", { name: /Reverse/i })).toBeVisible();
    await expect(m.getByRole("menuitem", { name: /Curve/i })).toBeVisible();
  });

  test("choose Run changes arrow type", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Draw an arrow
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("1");

    const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.4 };
    const to = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.4 };
    await drag(page, from, to);

    // Switch to select and open menu
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");

    const midX = (from.x + to.x) / 2 - box.x;
    const midY = (from.y + to.y) / 2 - box.y;
    await rightClick(page, midX, midY);

    const m = menu(page);
    await m.getByRole("menuitemradio", { name: /Run/i }).click();

    // Reopen menu
    await rightClick(page, midX, midY);
    const runItem = m.getByRole("menuitemradio", { name: /Run/i });
    await expect(runItem).toHaveAttribute("aria-checked", "true");
  });

  test("Curve toggles to Straighten", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Draw an arrow
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("1");

    const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.4 };
    const to = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.4 };
    await drag(page, from, to);

    // Switch to select and open menu
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");

    const midX = (from.x + to.x) / 2 - box.x;
    const midY = (from.y + to.y) / 2 - box.y;
    await rightClick(page, midX, midY);

    // Click Curve
    const m = menu(page);
    await m.getByRole("menuitem", { name: /Curve/i }).click();

    // Reopen menu
    await rightClick(page, midX, midY);
    await expect(m.getByRole("menuitem", { name: /Straighten/i })).toBeVisible();
  });
});

test.describe("zone context menu", () => {
  test("zone menu shows Lock layer, toggles to Unlock", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Draw a zone using tool key r
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("r");

    const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.3 };
    const to = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 };
    await drag(page, from, to);

    // Switch to select tool
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");

    // Right-click inside zone
    const centerX = (from.x + to.x) / 2 - box.x;
    const centerY = (from.y + to.y) / 2 - box.y;
    await rightClick(page, centerX, centerY);

    const m = menu(page);
    await expect(m).toBeVisible();
    await expect(m.getByRole("menuitem", { name: /Lock layer/i })).toBeVisible();

    // Click Lock layer
    await m.getByRole("menuitem", { name: /Lock layer/i }).click();

    // Reopen menu
    await rightClick(page, centerX, centerY);
    await expect(m.getByRole("menuitem", { name: /Unlock layer/i })).toBeVisible();
  });
});

test.describe("keyboard navigation", () => {
  test("Shift+F10 opens menu, ArrowDown moves focus, Escape closes", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Add a player
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("p");
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });

    // Press Shift+F10
    await page.keyboard.press("Shift+F10");

    const m = menu(page);
    await expect(m).toBeVisible();

    // First enabled item is focused (a disabled item, e.g. "Assign athlete" with no squad, is
    // skipped by the roving focus)
    const enabled = m.getByRole("menuitem", { disabled: false });
    await expect(enabled.first()).toBeFocused();

    // ArrowDown moves focus to the next enabled item
    await page.keyboard.press("ArrowDown");
    await expect(enabled.nth(1)).toBeFocused();

    // Escape closes
    await page.keyboard.press("Escape");
    await expect(m).not.toBeVisible();

    // Focus returns to the board (the canvas region took focus when it was clicked)
    await expect(await boardCanvas(page)).toBeFocused();
  });

  test("Home and End keys work", async ({ page }) => {
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Right-click to open menu
    await rightClick(page, box.width * 0.5, box.height * 0.5);

    const m = menu(page);
    await expect(m).toBeVisible();

    // Home / End move between the enabled items: the canvas menu's first item, Paste, is
    // disabled while the clipboard is empty, so Home lands on "Add player here".
    const enabled = m.getByRole("menuitem", { disabled: false });

    // Press End - last enabled item focused
    await page.keyboard.press("End");
    await expect(enabled.last()).toBeFocused();

    // Press Home - first enabled item focused
    await page.keyboard.press("Home");
    await expect(enabled.first()).toBeFocused();
  });
});

test.describe("long press (touch)", () => {
  test.fixme("long press on canvas opens context menu (touch device emulation)", async ({
    page,
  }) => {
    // Note: Konva reads `touches` from the event. Dispatching a synthetic touchstart
    // through page.dispatchEvent may not satisfy Konva's touch detection.
    // This test would require actual touch device emulation or a Playwright touch action.
    await createBoard(page);

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Attempt to dispatch touchstart (may not work with Konva)
    await canvas.dispatchEvent("touchstart", {
      touches: [{ clientX: box.width * 0.5, clientY: box.height * 0.5 }],
    });

    // Wait 600ms for long press
    await page.waitForTimeout(600);

    // Assert menu opens
    const m = menu(page);
    await expect(m).toBeVisible();
  });
});

test.describe("Arabic RTL", () => {
  test.beforeEach(async ({ page }) => {
    await arabic(page);
  });

  test("RTL: context menu in viewport with Arabic labels", async ({ page }) => {
    await createBoard(page);

    // Assert RTL mode (after the first navigation: about:blank has no dir)
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");

    // Right-click on canvas
    await rightClick(page, box.width * 0.5, box.height * 0.5);

    const m = menu(page);
    await expect(m).toBeVisible();

    // Menu bounding box is within viewport
    const menuBox = await m.boundingBox();
    const viewport = page.viewportSize();
    expect(menuBox).toBeTruthy();
    expect(viewport).toBeTruthy();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.y).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(viewport!.width);
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(viewport!.height);

    // Items use Arabic labels
    await expect(m.getByRole("menuitem", { name: "إضافة لاعب هنا" })).toBeVisible();
    await expect(m.getByRole("menuitem", { name: "تحديد الكل" })).toBeVisible();
  });
});
