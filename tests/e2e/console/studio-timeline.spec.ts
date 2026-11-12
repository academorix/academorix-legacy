import type { Page } from "@playwright/test";
import { expect, test } from "../support/console-test";
import { applyFirstFormation, createBoard, studioText } from "../support/studio";
import { pinClock } from "../support/clock";

/*
 * Studio timeline: step navigation, playback, and library preview.
 * Depends on brief 056-console-ux-standard (§23) · task X.77 (e2e).
 *
 * The timeline counts the start as a step: a board with N added steps reads "Step k of N+1".
 * Adding a step selects it. Labels come from the page's catalog (studioText), so the RTL test
 * runs the same flow in Arabic.
 */

test.use({ persona: "consoleCoach" });

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

/** The board's timeline region and its controls, named from the page's catalog. */
async function timeline(page: Page) {
  const t = await studioText(page);
  const region = page.getByRole("region", { name: t("console.studio.timeline.timeline") });
  return {
    t,
    region,
    // "Step" + its "K" key hint ("Step K"); exact, or "Step 1" / "Remove step" match too.
    addStep: region.getByRole("button", {
      name: `${t("console.studio.timeline.addStep")} K`,
      exact: true,
    }),
    step: (k: number) =>
      region
        .getByRole("list", { name: t("console.studio.timeline.steps") })
        .getByRole("button", { name: t("console.studio.timeline.step", { n: k }), exact: true }),
    prev: region.getByRole("button", { name: t("console.studio.timeline.prev"), exact: true }),
    next: region.getByRole("button", { name: t("console.studio.timeline.next"), exact: true }),
    play: region.getByRole("button", { name: t("console.studio.timeline.play"), exact: true }),
    pause: region.getByRole("button", { name: t("console.studio.timeline.pause"), exact: true }),
    stepOf: (n: number, total: number) =>
      region.getByText(t("console.studio.timeline.stepOf", { n, total }), { exact: true }),
  };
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
 * Helper to click empty pitch area and press Escape to deselect (arrow keys nudge a
 * selection; they step through the timeline only with nothing selected).
 */
async function deselectAll(page: Page) {
  const canvas = page.getByTestId("studio-board-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Canvas not found");

  // Click empty area (corner)
  await page.mouse.click(box.x + box.width * 0.02, box.y + box.height * 0.02);
  await page.keyboard.press("Escape");
}

test.describe("studio timeline stepping and playback", () => {
  test("3-step drill: stepping via buttons, arrow keys, Home/End, and playback", async ({
    page,
  }) => {
    await createBoard(page);

    // Apply a formation so players exist
    await applyFirstFormation(page);

    const tl = await timeline(page);
    await expect(tl.stepOf(1, 1)).toBeVisible();

    // Add 3 steps; each new step is selected, then a token moves in it
    for (const k of [1, 2, 3]) {
      await tl.addStep.click();
      await expect(tl.stepOf(k + 1, k + 1)).toBeVisible();
      await tl.step(k).click();
      await dragTokenOnCanvas(page);
    }
    await expect(tl.stepOf(4, 4)).toBeVisible();

    // On the last step, "Previous step" enabled, "Next step" disabled
    await expect(tl.prev).toBeEnabled();
    await expect(tl.next).toBeDisabled();

    // Click "Previous step" twice -> "Step 2 of 4"
    await tl.prev.click();
    await expect(tl.stepOf(3, 4)).toBeVisible();
    await tl.prev.click();
    await expect(tl.stepOf(2, 4)).toBeVisible();

    // Deselect and use arrow keys
    await deselectAll(page);

    // ArrowRight -> "Step 3 of 4"
    await page.keyboard.press("ArrowRight");
    await expect(tl.stepOf(3, 4)).toBeVisible();

    // ArrowLeft -> "Step 2 of 4"
    await page.keyboard.press("ArrowLeft");
    await expect(tl.stepOf(2, 4)).toBeVisible();

    // Home -> "Step 1 of 4"
    await page.keyboard.press("Home");
    await expect(tl.stepOf(1, 4)).toBeVisible();

    // End -> "Step 4 of 4"
    await page.keyboard.press("End");
    await expect(tl.stepOf(4, 4)).toBeVisible();

    // Play -> Pause, then (3 steps × 1.5 s) back to Play
    await tl.play.click();
    await expect(tl.pause).toBeVisible();
    await expect(tl.play).toBeVisible({ timeout: 15_000 });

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

    await applyFirstFormation(page);

    // Add 2 steps (3 with the start), moving a token in each
    const tl = await timeline(page);
    for (const k of [1, 2]) {
      await tl.addStep.click();
      await tl.step(k).click();
      await dragTokenOnCanvas(page);
    }
    await expect(tl.stepOf(3, 3)).toBeVisible();

    // Back to the start, then step with the arrows (direction flips in RTL)
    await deselectAll(page);
    await page.keyboard.press("Home");
    await expect(tl.stepOf(1, 3)).toBeVisible();

    // In RTL, ArrowLeft moves to the NEXT step
    await page.keyboard.press("ArrowLeft");
    await expect(tl.stepOf(2, 3)).toBeVisible();

    // …and ArrowRight back to the previous one
    await page.keyboard.press("ArrowRight");
    await expect(tl.stepOf(1, 3)).toBeVisible();
  });
});

test.describe("library preview playback", () => {
  test("library preview plays and steps through drill diagram", async ({ page }) => {
    // The drill library lives under Development (Studio links to it).
    await page.goto("/development/drills");
    const t = await studioText(page);

    await expect(
      page.getByRole("heading", { name: t("console.studio.kit.drillLibrary"), level: 1 }),
    ).toBeVisible();

    // A drill card with a diagram says "· Diagram"
    const drills = page.getByRole("list", { name: t("console.studio.plan.drills"), exact: true });
    await expect(drills.getByRole("listitem").first()).toBeVisible();
    const withDiagram = drills.getByRole("listitem").filter({
      has: page.getByText(`· ${t("console.studio.drills.diagram")}`, { exact: true }),
    });
    if ((await withDiagram.count()) === 0) {
      test.skip(true, "no seeded drill with a diagram");
      return;
    }

    // Open the drill: the detail shows its diagram ("Diagram: <title>")
    await withDiagram.first().getByRole("button").click();
    const detail = page.getByRole("complementary", { name: t("console.studio.drills.detail") });
    const labelStart = t("console.studio.drills.diagramLabel", { title: "" });
    await expect(
      detail.getByRole("img", { name: new RegExp(`^${escape(labelStart)}`) }),
    ).toBeVisible();

    // Playback controls exist only for a diagram with steps
    const controls = detail.getByRole("group", { name: t("console.studio.player.controls") });
    if (!(await controls.isVisible())) {
      test.skip(true, "the seeded diagram has no steps to play");
      return;
    }

    const play = controls.getByRole("button", { name: t("console.studio.timeline.play") });
    const pause = controls.getByRole("button", { name: t("console.studio.timeline.pause") });
    const next = controls.getByRole("button", { name: t("console.studio.timeline.next") });
    const stepText = controls.getByText(/\d+.*\d+/);

    await play.click();
    await expect(pause).toBeVisible();

    // Playback finishes and returns to "Play"
    await expect(play).toBeVisible({ timeout: 15_000 });

    // "Next step" moves the counter on from the start
    await controls.getByRole("button", { name: t("console.studio.timeline.prev") }).click();
    const before = Number(/\d+/.exec((await stepText.textContent()) ?? "")?.[0] ?? 0);
    await next.click();
    await expect
      .poll(async () => Number(/\d+/.exec((await stepText.textContent()) ?? "")?.[0] ?? 0))
      .toBeGreaterThan(before);
  });
});
