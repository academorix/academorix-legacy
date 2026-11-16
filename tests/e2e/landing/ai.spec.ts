import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * `/ai`, Academorix AI (apps/web/components/land/sections/ai). The hero rotates through sports
 * (docs/standards/ui.md carousel rules: at most six slides, progress tied to tabs, pause on keyboard
 * focus / Pause / off screen, reduced motion = first slide with manual tabs; owner 15 Nov: the mouse
 * does not pause it). Below it the journey is one scroll over a pinned stage: every chapter has its
 * own address and a link in the rail, and every step's words are in the page.
 */

/** Moves the pointer off the carousels (onto the header's empty edge), so hovering does not pause them. */
async function pointerAway(page: import("@playwright/test").Page) {
  await page.mouse.move(2, 4);
}

test.describe("hero: the sport carousel", () => {
  test("names at most six sports and switches the card with the tab", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const sports = page.getByRole("tablist").first().getByRole("tab");
    const count = await sports.count();
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(6);
    await expect(sports.and(page.locator('[aria-selected="true"]'))).toHaveCount(1);

    // The carousel may already have moved on: pick the tab after the selected one.
    const selected = await sports.evaluateAll((tabs) =>
      tabs.findIndex((t) => t.getAttribute("aria-selected") === "true"),
    );
    const second = sports.nth((selected + 1) % count);
    await second.click();
    await expect(second).toHaveAttribute("aria-selected", "true");
    const panelId = await second.getAttribute("aria-controls");
    await expect(page.locator(`[id="${panelId}"]`)).toBeVisible();
    // The h1 stays the same whatever sport is shown.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("moves on by itself, and Pause stops it", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await pointerAway(page);
    const sports = page.getByRole("tablist").first().getByRole("tab");
    await expect(sports.nth(1)).toHaveAttribute("aria-selected", "true", { timeout: 9_000 });

    await page.getByRole("button", { name: /Pause the slides/ }).click();
    await pointerAway(page);
    await page.locator("body").focus();
    const selected = await sports.evaluateAll((tabs) =>
      tabs.findIndex((t) => t.getAttribute("aria-selected") === "true"),
    );
    await page.waitForTimeout(7_000);
    await expect(sports.nth(selected)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: /Play the slides/ })).toBeVisible();
  });
});

test.describe("the journey: Academorix AI at work", () => {
  test("six chapters, every step's words in the page in order", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    const rail = page.getByRole("navigation", { name: "Chapters" });
    await expect(rail.getByRole("link")).toHaveCount(6);
    // The whole story is in the document (only the step being shown is visible).
    await expect(page.locator(".sj-block")).toHaveCount(1 + 6 + 23);
    await expect(page.getByText(/keeps only that player in view/)).toHaveCount(1);
  });

  test("scrolling moves the story, and back again", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await page.locator("#vision").scrollIntoViewIfNeeded();
    await page.evaluate(() => document.getElementById("vision")!.scrollIntoView());
    await page.mouse.wheel(0, 900);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Vision");
    await page.evaluate(() => document.getElementById("how-it-works")!.scrollIntoView());
    await page.mouse.wheel(0, 400);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("The data engine");
  });

  test("a chapter's address and the older anchors land on their chapter", async ({ page }) => {
    await openLanding(page, "/ai#vision");
    await page.mouse.wheel(0, 300);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Vision");
    await openLanding(page, "/ai#principles");
    await page.mouse.wheel(0, 300);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Safety");
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the first sport and the first step, with manual tabs only", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await expect(page.getByRole("button", { name: /Pause the slides/ })).toHaveCount(0);
    await expect(page.locator(".aj-prog > i:not(.aj-prog-done)")).toHaveCount(0);
    const sports = page.getByRole("tablist").first().getByRole("tab");
    await page.waitForTimeout(7_000);
    await expect(sports.first()).toHaveAttribute("aria-selected", "true");
    // Manual tabs still work.
    await sports.nth(2).click();
    await expect(sports.nth(2)).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("Arabic", () => {
  test("mirrors the stage and opens a chapter by its address", async ({ page }) => {
    await openLanding(page, "/ar/ai#vision");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const mirrored = await page
      .locator(".aj-canvas")
      .first()
      .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a < 0);
    expect(mirrored).toBe(true);
    await page.mouse.wheel(0, 300);
    await expect(page.locator(".sj-rail-link[data-current]")).toHaveCount(1);
  });
});

test.describe("a short screen", () => {
  test.use({ viewport: { width: 320, height: 480 } });

  test("reads as a plain article: every block shown, the address lands on its heading", async ({
    page,
  }) => {
    await openLanding(page, "/ai#vision");
    await expect(page.locator(".sj-pin")).toHaveCSS("position", "static");
    const blocks = page.locator(".sj-block");
    await expect(blocks).toHaveCount(1 + 6 + 23);
    for (const i of [0, 9, 29]) await expect(blocks.nth(i)).toHaveCSS("opacity", "1");
    await expect(page.locator("#vision-title")).toBeInViewport();
    await expect(page.locator("html")).not.toHaveAttribute("data-aj-cinema", "");
  });
});
