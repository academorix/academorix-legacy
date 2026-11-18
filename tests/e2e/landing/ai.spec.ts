import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * `/ai`, Academorix AI (apps/web/components/land/sections/ai, notes in JOURNEY-NOTES.md; content in
 * apps/web/lib/marketing/content/docs/land/ai.ts). The hero rotates through sports
 * (docs/standards/ui.md carousel rules: at most six slides, progress tied to tabs, pause on keyboard
 * focus / Pause / off screen, reduced motion = first sport with manual tabs; owner 15 Nov: the mouse
 * does not pause it) on the page's own ground, so the product bar over it is never a grey band.
 * Below it the journey is one scroll over a pinned stage, the page's one inverse stage: every chapter
 * has its own address and a link in the rail, and every step's words are in the page. After it come
 * what comes out, for coaches, for the office, credits, consent and data use, and the questions.
 * Every word is in the HTML: nothing a visitor must read depends on motion or scrolling.
 */

/** Every anchor the product bar links to, plus the journey's own and the sections after it. */
const ANCHORS = [
  "sidekick",
  "how-it-works",
  "agents",
  "vision",
  "controls",
  "safety",
  "data-out",
  "for-coaches",
  "for-the-office",
  "credits",
  "safety-and-privacy",
  "questions",
];

/** Moves the pointer off the carousels (onto the header's empty edge), so hovering does not pause them. */
async function pointerAway(page: import("@playwright/test").Page) {
  await page.mouse.move(2, 4);
}

test.describe("page", () => {
  test("one h1, and every section the product bar links to has its anchor", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const id of ANCHORS) await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  });

  test("the hero sits on the page's ground, so the product bar is not a grey band", async ({
    page,
  }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    const hero = page.locator(".aj-hero");
    await expect(hero).not.toHaveClass(/\bdark\b/);
    const ground = await page
      .locator(".ld-page")
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(hero).toHaveCSS("background-color", ground);
    // The bar lies over the hero's top padding: nothing of the hero is hidden under it.
    const bar = await page.locator(".lk-pbar").boundingBox();
    const h1 = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(h1!.y).toBeGreaterThan(bar!.y + bar!.height);
  });

  test("the journey is the page's one inverse stage: a Night panel with its ground around it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLanding(page, "/ai");
    const section = page.locator("section.sj-section");
    await expect(section).toHaveClass(/\bdark\b/);
    const box = await section.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(23);
    await expect(section).toHaveCSS("border-top-left-radius", "24px");
  });

  test("credits: a table with a column per plan, AI credits and video hours as rows", async ({
    page,
  }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    const table = page.locator("#credits table.ai-table");
    await expect(table).toHaveCount(1);
    // The empty corner header plus the four plans.
    await expect(table.locator("thead th")).toHaveCount(5);
    for (const plan of ["Starter", "Pro", "Business", "Enterprise"])
      await expect(table.getByRole("columnheader", { name: plan })).toHaveCount(1);
    await expect(table.getByRole("rowheader", { name: /AI credits a month/ })).toHaveCount(1);
    await expect(table.getByRole("rowheader", { name: /Video hours a month/ })).toHaveCount(1);
    // Every price shows two decimals, from the price book. formatMoney puts a no-break space (U+00A0)
    // between the currency and the amount, so the pattern takes any space.
    const prices = await table.locator("tbody td").allInnerTexts();
    for (const text of prices.filter((t) => /AED/.test(t)))
      expect(text).toMatch(/AED\s[\d,]+\.\d{2}/);
  });

  test("questions: two columns on a desktop, one question open at a time", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLanding(page, "/ai");
    await declineConsent(page);
    const columns = page.locator("#questions .ld-faq");
    await expect(columns).toHaveCount(2);
    const first = await columns.nth(0).boundingBox();
    const second = await columns.nth(1).boundingBox();
    expect(second!.x).not.toBe(first!.x);

    const questions = page.locator("#questions details");
    expect(await questions.count()).toBeGreaterThanOrEqual(2);
    const q = questions.first();
    await q.locator("summary").click();
    await expect(q).toHaveAttribute("open", "");
  });

  test("never claims zero retention; says data is not used to train models", async ({ page }) => {
    await openLanding(page, "/ai");
    const text = await page.locator("main").innerText();
    expect(text.toLowerCase()).not.toContain("zero retention");
    expect(text).toMatch(/not used to train/i);
  });
});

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
    // Headings run h2 (the journey) → h3 (a chapter) → h4 (a step).
    await expect(page.locator(".sj h3.sj-chapter-title")).toHaveCount(6);
    await expect(page.locator(".sj .sj-step h4")).toHaveCount(23);
  });

  test("scrolling moves the story, and back again", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await page.evaluate(() => document.getElementById("vision")!.scrollIntoView());
    await page.mouse.wheel(0, 900);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Vision");
    await page.evaluate(() => document.getElementById("how-it-works")!.scrollIntoView());
    await page.mouse.wheel(0, 400);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("The data engine");
  });

  test("the pin holds under the stuck product bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLanding(page, "/ai");
    await declineConsent(page);
    await page.evaluate(() => document.getElementById("agents")!.scrollIntoView());
    await page.mouse.wheel(0, 300);
    const bar = await page.locator(".lk-pbar").boundingBox();
    const pin = await page.locator(".sj-pin").boundingBox();
    expect(pin!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);
    expect(pin!.y + pin!.height).toBeLessThanOrEqual(900 + 1);
  });

  test("a chapter's address and the older anchors land on their chapter", async ({ page }) => {
    await openLanding(page, "/ai#vision");
    await page.mouse.wheel(0, 300);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Vision");
    await openLanding(page, "/ai#principles");
    await page.mouse.wheel(0, 300);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Safety");
    // The product bar's topics are the six chapters, one each.
    await openLanding(page, "/ai#sidekick");
    await page.mouse.wheel(0, 300);
    await expect(page.locator(".sj-rail-link[data-current]")).toContainText("Sidekick");
  });

  // The product bar's topics are the six chapters, in the order of the scroll, then the sections after.
  test("the product bar's first six topics are the chapters, in order", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLanding(page, "/ai");
    const topics = await page.locator(".lk-pbar .lk-pbar-topics .lk-pbar-tl").allTextContents();
    expect(topics.slice(0, 6)).toEqual([
      "How it works",
      "Sidekick",
      "Agents",
      "Vision",
      "Controls",
      "Safety",
    ]);
  });

  // One test per chapter, not one loop over five: on the CI runner every Playwright action on this
  // page took about 4.6 s (measured in the train 9 traces: 20 s per chapter, so five chapters in one
  // test ran past the 60 s test timeout while each step was fine). Each chapter is opened by a fresh
  // load of its address (a hash-only goto from the previous chapter is no reload and races the
  // scroll-spy), the wheel wakes the spy, and the checks are the fewest that say it: the rail marks
  // the chapter, and exactly ONE topic of the bar is lit, with the chapter's name.
  // [address, the product bar's topic, the rail's link text for the same chapter]
  const chapters: [string, string, string][] = [
    ["sidekick", "Sidekick", "Sidekick"],
    ["agents", "Agents", "Agents"],
    ["vision", "Vision", "Vision"],
    ["controls", "Controls", "Your controls"],
    ["safety", "Safety", "Safety"],
  ];
  for (const [id, label, railText] of chapters) {
    test(`the product bar lights ${label} on its stage, and no other`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openLanding(page, `/ai#${id}`);
      await page.mouse.wheel(0, 300);
      await expect(page.locator(".sj-rail-link[data-current]")).toContainText(railText);
      // toHaveText with a list asserts the count too: one lit topic, the chapter's.
      await expect(
        page.locator(".lk-pbar .lk-pbar-topics [aria-current=location] .lk-pbar-tl"),
      ).toHaveText([label]);
    });
  }
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the first sport with manual tabs only", async ({ page }) => {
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

  test("the journey reads as a plain article: every block shown, no pin", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLanding(page, "/ai#vision");
    await expect(page.locator(".sj-pin")).toHaveCSS("position", "static");
    const blocks = page.locator(".sj-block");
    await expect(blocks).toHaveCount(1 + 6 + 23);
    for (const i of [0, 9, 29]) await expect(blocks.nth(i)).toHaveCSS("opacity", "1");
    await expect(page.locator("#vision-title")).toBeInViewport();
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
  });
});
