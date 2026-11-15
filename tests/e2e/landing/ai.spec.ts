import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * `/ai`, Academorix AI (apps/web/components/land/sections/ai). The hero rotates through sports and
 * the cases play on their own; both follow the carousel rules of docs/standards/ui.md (at most six
 * slides, progress tied to tabs, pause on hover / focus / Pause, reduced motion = first slide with
 * manual tabs), and every case keeps its own address.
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

test.describe("cases: Academorix AI at work", () => {
  test("six cases, each with its words in the page", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    const cases = page.getByRole("tablist", { name: "Cases" }).getByRole("tab");
    await expect(cases).toHaveCount(6);
    await cases.filter({ hasText: "Vision" }).click();
    await expect(page.getByRole("heading", { name: /read from the video/ })).toBeVisible();
    // A step can be chosen; its words open.
    await page.getByRole("button", { name: /Highlight clips with everyone else blurred/ }).click();
    await expect(page.getByText(/keeps only that player in view/)).toBeVisible();
  });

  test("a case's address opens that case, and older anchors still land", async ({ page }) => {
    await openLanding(page, "/ai#vision");
    await expect(
      page.getByRole("tablist", { name: "Cases" }).getByRole("tab", { selected: true }),
    ).toContainText("Vision");
    await openLanding(page, "/ai#principles");
    await expect(
      page.getByRole("tablist", { name: "Cases" }).getByRole("tab", { selected: true }),
    ).toContainText("Safety");
  });

  test("the steps play one after another", async ({ page }) => {
    await openLanding(page, "/ai#how-it-works");
    await declineConsent(page);
    await pointerAway(page);
    const current = page.locator('.aj-case-panel:not([data-inert]) [aria-current="step"]');
    const first = await current.textContent();
    await expect(current).not.toHaveText(first ?? "", { timeout: 12_000 });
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
  test("mirrors the stage and opens a case by its address", async ({ page }) => {
    await openLanding(page, "/ar/ai#vision");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const mirrored = await page
      .locator(".aj-canvas")
      .first()
      .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a < 0);
    expect(mirrored).toBe(true);
    await expect(page.locator(".aj-case[data-selected]")).toHaveCount(1);
  });
});
