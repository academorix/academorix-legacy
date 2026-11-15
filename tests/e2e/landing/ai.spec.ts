import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * `/ai`, Academorix AI (boards LandAIPageP1 to P3, canvas v43; apps/web/components/land/sections/ai,
 * content in apps/web/lib/marketing/content/docs/land/ai.ts). The night hero with the Assistant's
 * answer, the engine in seven phases with its index, what comes out for each group of people, for
 * coaches, for the office, credits on every plan, consent and data use, the questions in two
 * columns, the previous / next cards and the closing band. Every word is in the HTML: nothing a
 * visitor must read depends on motion or scrolling.
 */

const ANCHORS = [
  "sidekick",
  "data-out",
  "for-coaches",
  "for-the-office",
  "credits",
  "safety-and-privacy",
  "questions",
];

test.describe("/ai", () => {
  test("one h1, and every section the product bar links to has its anchor", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const id of ANCHORS) await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  });

  test("the engine: an index of eight links and seven phase cards, each one addressable", async ({
    page,
  }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    const index = page.getByRole("navigation", { name: "Engine phases" });
    const links = index.getByRole("link");
    await expect(links).toHaveCount(8);
    await expect(page.locator(".ai-phase")).toHaveCount(7);
    // Each of the seven phase links lands on its card; the eighth goes to the questions.
    for (let i = 0; i < 7; i++) {
      const href = await links.nth(i).getAttribute("href");
      expect(href).toMatch(/^#sidekick-phase-\d$/);
      await expect(page.locator(`[id="${href!.slice(1)}"]`)).toHaveClass(/ai-phase/);
    }
    await expect(links.nth(7)).toHaveAttribute("href", "#questions");
    // Each phase card is named by its own h3.
    await expect(page.locator(".ai-phase h3")).toHaveCount(7);
  });

  test("an index link moves to its phase", async ({ page }) => {
    await openLanding(page, "/ai");
    await declineConsent(page);
    const link = page.getByRole("navigation", { name: "Engine phases" }).getByRole("link").nth(3);
    await link.click();
    await expect(page).toHaveURL(/#sidekick-phase-4$/);
    await expect(page.locator("#sidekick-phase-4")).toBeInViewport();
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
    // Every price shows two decimals, from the price book.
    const prices = await table.locator("tbody td").allInnerTexts();
    for (const text of prices.filter((t) => /AED/.test(t)))
      expect(text).toMatch(/AED [\d,]+\.\d{2}/);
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
