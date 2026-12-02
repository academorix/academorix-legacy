import type { Page } from "@playwright/test";
import { pinClock } from "../support/clock";
import { expect, test } from "../support/console-test";
import { boardCanvas, createBoard, studioStatusBar } from "../support/studio";

/*
 * Studio shell modes (spec 056 §23): Normal · Focus · Presentation.
 * Tests keyboard shortcuts, persistence, and Arabic RTL.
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

test.describe("studio shell modes", () => {
  test("default is Normal: panels visible, sidebar expanded", async ({ page }) => {
    await createBoard(page);

    // Assert Normal mode
    await expect(page.locator("[data-studio-mode='normal']")).toBeVisible();

    // Right panel (complementary "Panels") is visible
    await expect(page.getByRole("complementary", { name: "Panels" })).toBeVisible();

    // Console navigation sidebar is at its expanded width (not collapsed)
    // Use the same assertion style as shell.test.ts: check the sidebar is visible
    const sidebar = page.getByRole("complementary", {
      name: "Console navigation",
    });
    await expect(sidebar).toBeVisible();

    // Assert the sidebar is at expanded width (not collapsed to icon rail)
    // A collapsed sidebar has a smaller width; we check it's greater than 100px
    const box = await sidebar.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.width).toBeGreaterThan(100);
  });

  test("click Focus: sidebar collapses, panels hidden", async ({ page }) => {
    await createBoard(page);

    // Click the Focus button in the Mode group
    await page.getByRole("button", { name: "Focus" }).click();

    // Assert Focus mode
    await expect(page.locator("[data-studio-mode='focus']")).toBeVisible();

    // Focus button is pressed
    await expect(page.getByRole("button", { name: "Focus" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Panels region is gone
    await expect(page.getByRole("complementary", { name: "Panels" })).not.toBeVisible();

    // Console navigation is collapsed (narrow width, icon rail only)
    const sidebar = page.getByRole("complementary", {
      name: "Console navigation",
    });
    await expect(sidebar).toBeVisible();
    // Collapsed sidebar is narrow (icon rail); its width animates, so poll until it settles.
    await expect
      .poll(async () => (await sidebar.boundingBox())?.width ?? Infinity)
      .toBeLessThan(100);
  });

  test("keyboard: f toggles Focus, p enters Presentation", async ({ page }) => {
    await createBoard(page);

    // Focus the canvas body
    await (await boardCanvas(page)).focus();

    // Press 'f' to enter Focus mode
    await page.keyboard.press("f");

    // Assert Focus mode
    await expect(page.locator("[data-studio-mode='focus']")).toBeVisible();

    // Press 'f' again to leave Focus (back to Normal)
    await page.keyboard.press("f");

    // Assert Normal mode
    await expect(page.locator("[data-studio-mode='normal']")).toBeVisible();

    // Shift+P enters Presentation mode (plain P is the player tool)
    await page.keyboard.press("Shift+P");

    // Assert Presentation mode (data attribute, since Fullscreen API may be refused in headless)
    await expect(page.locator("[data-studio-mode='presentation']")).toBeVisible();

    // "Exit presentation" button is visible
    await expect(page.getByRole("button", { name: "Exit presentation" })).toBeVisible();

    // Playback bar controls may be visible (presentationBar slot)
    // The toolbar and header are not visible in Presentation mode
    await expect(page.locator("[data-slot='studio-header']")).not.toBeVisible();
    await expect(page.locator("[data-slot='studio-toolbar']")).not.toBeVisible();

    // Click "Exit presentation" to return to Normal
    await page.getByRole("button", { name: "Exit presentation" }).click();

    // Assert Normal mode
    await expect(page.locator("[data-studio-mode='normal']")).toBeVisible();
  });

  test("reload in Focus: mode is restored", async ({ page }) => {
    await createBoard(page);

    // Enter Focus mode
    await page.getByRole("button", { name: "Focus" }).click();
    await expect(page.locator("[data-studio-mode='focus']")).toBeVisible();

    // Reload the page
    await page.reload();

    // Assert Focus mode is restored
    await expect(page.locator("[data-studio-mode='focus']")).toBeVisible();

    // Panels are still hidden
    await expect(page.getByRole("complementary", { name: "Panels" })).not.toBeVisible();
  });

  test("status bar shows zoom and selection count", async ({ page }) => {
    await createBoard(page);

    // Status bar is visible in Normal mode
    const status = studioStatusBar(page);
    await expect(status).toBeVisible();

    // Shows zoom percentage (e.g., "100%")
    await expect(status).toContainText(/\d+%/);

    // Shows "No selection" initially
    await expect(status).toContainText("No selection");

    // Press 'p' to select the player tool (if available in toolbar)
    // Note: The brief mentions "tool key p" but the canvas test id is used
    // For now, we add a player by pressing 'p' and clicking the canvas
    await (await boardCanvas(page)).focus();
    await page.keyboard.press("p");
    await expect(page.locator("[data-studio-mode='normal']")).toBeVisible();

    // Click on the canvas to add a player
    const canvas = page.getByTestId("studio-board-canvas");
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Canvas not found");
    await canvas.click({ position: { x: box.width * 0.3, y: box.height * 0.3 } });

    // Status bar shows "1 selected"
    await expect(status).toContainText("1 selected");
  });
});

test.describe("studio shell (Arabic RTL)", () => {
  test.beforeEach(async ({ page }) => {
    await arabic(page);
  });

  test("RTL: shell mode buttons use Arabic labels, no horizontal overflow", async ({ page }) => {
    await createBoard(page);

    // Assert RTL mode (after the first navigation: about:blank has no dir)
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    // Mode buttons use Arabic labels
    await expect(page.getByRole("button", { name: "عادي" })).toBeVisible();
    await expect(page.getByRole("button", { name: "تركيز" })).toBeVisible();
    await expect(page.getByRole("button", { name: "عرض تقديمي" })).toBeVisible();

    // Click Focus mode in Arabic
    await page.getByRole("button", { name: "تركيز" }).click();
    await expect(page.locator("[data-studio-mode='focus']")).toBeVisible();

    // No horizontal page overflow (LTR content in RTL should not cause overflow)
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(scrollWidth).toBeLessThanOrEqual(0);
  });
});
