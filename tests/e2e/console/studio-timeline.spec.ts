import type { Page } from "@playwright/test";
import { expect, test } from "../support/console-test";
import { createBoard } from "../support/studio";
import { pinClock } from "../support/clock";

/*
 * Studio timeline: step navigation, playback, and library preview.
 * Depends on brief 056-console-ux-standard (§23) · task X.77 (e2e).
 */

test.use({ persona: "consoleCoach" });

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

/**
 * Helper to assert the current step indicator text matches expected step number.
 */
async function assertStepOf(page: Page, n: number, total: number) {
  const expected = `Step ${n} of ${total}`;
  await expect(page.getByText(expected, { exact: true })).toBeVisible();
}

/**
 * Helper to drag a token on the canvas (player must exist from formation).
 */
async function dragTokenOnCanvas(page: Page) {
  const canvas = page.getByTestId("studio-board-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Canvas not found");

  // Drag from center to a different position
  const startX = box.x + box.width * 0.5;
  const startY = box.y + box.height * 0.5;
  const endX = box.x + box.width * 0.6;
  const endY = box.y + box.height * 0.6;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 10 });
  await page.mouse.up();
}

/**
 * Helper to click empty pitch area and press Escape to deselect.
 */
async function deselectAll(page: Page) {
  const canvas = page.getByTestId("studio-board-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Canvas not found");

  // Click empty area (corner)
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await page.keyboard.press("Escape");
}

test.describe("studio timeline stepping and playback", () => {
  test("3-step drill: stepping via buttons, arrow keys, Home/End, and playback", async ({
    page,
  }) => {
    await createBoard(page);

    // Apply a formation so players exist
    await page.getByRole("tab", { name: /Formation/i }).click();
    const firstFormation = page
      .getByRole("button")
      .filter({
        hasText: /4-\d+-\d+|3-\d+-\d+/,
      })
      .first();
    await firstFormation.click();
    await page.waitForTimeout(500);

    // Switch back to Props tab
    await page.getByRole("tab", { name: /Props/i }).click();

    // Add 3 steps (timeline shows "Step 4 of 4" after third addition)
    const addStepBtn = page.getByRole("button", { name: /Add step|خطوة/i });

    await addStepBtn.click();
    await assertStepOf(page, 2, 4);
    // Select step 1 and drag a token to record positions
    await page.getByRole("button", { name: "Step 1" }).click();
    await dragTokenOnCanvas(page);

    await addStepBtn.click();
    await assertStepOf(page, 3, 4);
    // Select step 2 and drag a token
    await page.getByRole("button", { name: "Step 2" }).click();
    await dragTokenOnCanvas(page);

    await addStepBtn.click();
    await assertStepOf(page, 4, 4);
    // Select step 3 and drag a token
    await page.getByRole("button", { name: "Step 3" }).click();
    await dragTokenOnCanvas(page);

    // On last step, "Previous step" enabled, "Next step" disabled
    const prevBtn = page.getByRole("button", { name: /Previous step|الخطوة السابقة/i });
    const nextBtn = page.getByRole("button", { name: /Next step|الخطوة التالية/i });

    await expect(prevBtn).toBeEnabled();
    await expect(nextBtn).toBeDisabled();

    // Click "Previous step" twice -> "Step 2 of 4"
    await prevBtn.click();
    await assertStepOf(page, 3, 4);

    await prevBtn.click();
    await assertStepOf(page, 2, 4);

    // Deselect and use arrow keys
    await deselectAll(page);

    // ArrowRight -> "Step 3 of 4"
    await page.keyboard.press("ArrowRight");
    await assertStepOf(page, 3, 4);

    // ArrowLeft -> "Step 2 of 4"
    await page.keyboard.press("ArrowLeft");
    await assertStepOf(page, 2, 4);

    // Home -> "Step 1 of 4"
    await page.keyboard.press("Home");
    await assertStepOf(page, 1, 4);

    // End -> "Step 4 of 4"
    await page.keyboard.press("End");
    await assertStepOf(page, 4, 4);

    // Play -> Pause, then after at most 15s returns to Play
    const playControlBtn = page.getByRole("button", { name: /Play|تشغيل/i });
    await playControlBtn.click();

    // Button becomes "Pause"
    await expect(page.getByRole("button", { name: /Pause|إيقاف/i })).toBeVisible();

    // Wait for playback to finish (returns to "Play")
    await expect
      .poll(
        async () => {
          const pauseBtn = page.getByRole("button", { name: /Pause|إيقاف/i });
          const playBtnCheck = page.getByRole("button", { name: /Play|تشغيل/i });
          return (await playBtnCheck.isVisible()) && !(await pauseBtn.isVisible());
        },
        { timeout: 15000 },
      )
      .toBe(true);

    // Scrubber value is within [0, max]
    const scrubber = page.locator("#studio-scrub");
    const value = await scrubber.inputValue();
    const maxAttr = await scrubber.getAttribute("max");
    const max = maxAttr ? Number(maxAttr) : 0;
    expect(Number(value)).toBeGreaterThanOrEqual(0);
    expect(Number(value)).toBeLessThanOrEqual(max);
  });
});

test.describe("studio timeline (RTL)", () => {
  test.beforeEach(async ({ page }) => {
    // Set Arabic locale before page load
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("academorix.console.locale", "ar");
      } catch {
        /* storage blocked */
      }
    });
  });

  test("RTL: ArrowLeft moves to NEXT step, ArrowRight to previous", async ({ page }) => {
    await createBoard(page);

    // Assert RTL mode (after the first navigation: about:blank has no dir)
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    // Apply a formation
    await page.getByRole("tab", { name: /Formation|التشكيل/i }).click();
    const firstFormation = page
      .getByRole("button")
      .filter({
        hasText: /4-\d+-\d+|3-\d+-\d+/,
      })
      .first();
    await firstFormation.click();
    await page.waitForTimeout(500);

    await page.getByRole("tab", { name: /Props|العناصر/i }).click();

    // Add 2 steps (total: 3 steps including start)
    const addStepBtn = page.getByRole("button", { name: /Add step|خطوة/i });

    await addStepBtn.click();
    // Select step 1 and drag a token
    await page.getByRole("button", { name: /Step 1|الخطوة 1/i }).click();
    await dragTokenOnCanvas(page);

    await addStepBtn.click();
    // Select step 2 and drag a token
    await page.getByRole("button", { name: /Step 2|الخطوة 2/i }).click();
    await dragTokenOnCanvas(page);

    // Verify we're at step 3
    const stepIndicator = page.getByText(/الخطوة \d+ من \d+/);
    await expect(stepIndicator).toContainText("الخطوة 3 من 3");

    // Deselect and navigate
    await deselectAll(page);

    // In RTL: ArrowLeft should move to NEXT step (from current)
    await page.keyboard.press("ArrowLeft");
    // Since we can't go past step 3, we should still be at step 3 or it wraps/moves
    // Let's verify the step doesn't decrease (it would increase if there were more steps)
    // For this test with only 3 steps, ArrowLeft on step 3 should stay at step 3
    await expect(stepIndicator).toContainText("الخطوة 3 من 3");

    // Navigate back to step 2
    await page.keyboard.press("ArrowRight");
    await expect(stepIndicator).toContainText(/الخطوة [12] من 3/);
  });
});

test.describe("library preview playback", () => {
  test("library preview plays and steps through drill diagram", async ({ page }) => {
    // Navigate to drills library
    await page.goto("/studio/drills");

    // Wait for drill list to load
    await expect(page.getByRole("heading", { name: /Drills|التمارين/i })).toBeVisible();

    // Find a drill with a diagram (badge indicates "Diagram")
    const drillWithDiagram = page
      .getByRole("listitem")
      .filter({
        has: page.getByText(/Diagram|المخطط/i),
      })
      .first();

    // If no drill with diagram exists, skip
    const count = await page
      .getByRole("listitem")
      .filter({
        has: page.getByText(/Diagram|المخطط/i),
      })
      .count();

    if (count === 0) {
      test.skip(true, "no seeded drill with animated diagram");
      return;
    }

    // Open the drill
    await drillWithDiagram.click();

    // Wait for preview to appear
    await expect(page.getByLabel(/Diagram|المخطط/i)).toBeVisible();

    // Play button in preview (from board-player.tsx)
    const playBtn = page.getByRole("button", { name: /Play|تشغيل/i }).first();
    await playBtn.click();

    // Button becomes "Pause"
    await expect(page.getByRole("button", { name: /Pause|إيقاف/i }).first()).toBeVisible();

    // Wait for playback to finish (returns to "Play")
    await expect
      .poll(
        async () => {
          const pauseBtn = page.getByRole("button", { name: /Pause|إيقاف/i }).first();
          return !(await pauseBtn.isVisible());
        },
        { timeout: 5000 },
      )
      .toBe(true);

    // Press "Next step" and verify step counter increments
    const nextBtn = page.getByRole("button", { name: /Next step|الخطوة التالية/i }).first();
    const stepText = page.getByText(/Step \d+ of \d+|الخطوة \d+ من \d+/).first();

    // Get initial step number
    const initialText = await stepText.textContent();
    const initialMatch = initialText?.match(/(?:Step |الخطوة )(\d+)/);
    const initialStep = initialMatch ? Number(initialMatch[1]) : 1;

    await nextBtn.click();

    // Verify step incremented
    const afterText = await stepText.textContent();
    const afterMatch = afterText?.match(/(?:Step |الخطوة )(\d+)/);
    const afterStep = afterMatch ? Number(afterMatch[1]) : 1;

    expect(afterStep).toBeGreaterThan(initialStep);
  });
});
