import { expect, test, type Locator, type Page } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";
import { setChecked } from "../support/ui";

/**
 * Owner-approved pricing (2026-09-29): Free, Starter, Pro, Business, Enterprise. The estimator
 * picks the cheapest plan that fits, counting extra athletes; more than 5 branches is Enterprise.
 */

/** Moves a slider to `value` with the keyboard: Home, then one arrow press per step. */
async function setSlider(page: Page, slider: Locator, value: number, min: number, step: number) {
  await slider.focus();
  await page.keyboard.press("Home");
  const presses = Math.round((value - min) / step);
  for (let i = 0; i < presses; i++) await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue(String(value));
}

async function openEstimator(page: Page) {
  await openLanding(page, "/pricing");
  const estimator = page.getByRole("region", { name: "Estimate your monthly price" });
  return {
    estimator,
    result: estimator.getByRole("group", { name: "Your monthly price" }),
    athletes: (n: number) =>
      setSlider(page, estimator.getByRole("slider", { name: "Athletes" }), n, 5, 5),
    branches: (n: number) =>
      setSlider(page, estimator.getByRole("slider", { name: "Branches" }), n, 1, 1),
  };
}

test.describe("pricing estimator", () => {
  test("picks the cheapest fitting plan for 5, 50, 180 and 400 athletes", async ({ page }) => {
    const { estimator, result, athletes, branches } = await openEstimator(page);

    // Opens on 180 athletes and 1 branch. English pages default to USD.
    await expect(result).toContainText("180 athletes · 1 branch");
    await expect(result).toContainText("Pro plan");
    await expect(estimator).toContainText("Prices in USD");

    await branches(1);
    await athletes(5);
    await expect(result).toContainText("Free plan");
    await expect(result).toContainText("Estimate: $0");

    await athletes(50);
    await expect(result).toContainText("Starter plan");
    await expect(result).toContainText("Estimate: $29");

    await athletes(180);
    await expect(result).toContainText("Pro plan");
    await expect(result).toContainText("Estimate: $79");
    await expect(result).not.toContainText("Extra athletes");

    // 400 athletes: Pro plus 200 extra athletes at $0.50 costs less than Business.
    await athletes(400);
    await expect(result).toContainText("Pro plan");
    await expect(result).toContainText("Extra athletes: 200 × $0.50");
    await expect(result).toContainText("Estimate: $179");
  });

  test("more than 5 branches is Enterprise", async ({ page }) => {
    const { result, branches } = await openEstimator(page);
    await branches(5);
    await expect(result).toContainText("Business plan");
    await branches(6);
    await expect(result).toContainText("You're Enterprise-sized");
    await expect(result).toContainText("From $699 / month");
  });

  test("follows the currency picked in the footer", async ({ page }) => {
    const { estimator, result, athletes } = await openEstimator(page);
    await athletes(400);

    // The hint moves focus to the footer's currency picker; choosing AED re-prices the page.
    await declineConsent(page);
    await estimator.getByRole("link", { name: "change currency in the footer" }).click();
    const picker = page.locator("footer").getByRole("button", { name: /Currency/ });
    await expect(picker).toBeFocused();
    await picker.click();
    await page.getByRole("option", { name: /AED/ }).click();
    await expect(estimator).toContainText("Prices in AED");
    await expect(result).toContainText("Prices in UAE dirhams");
    // Pro AED 299 + 200 extra athletes × AED 2.
    await expect(result).toContainText(/Extra athletes: 200 × AED\s2/);
    await expect(result).toContainText(/Estimate: AED\s699/);

    // The choice is a site-wide preference: it survives a reload.
    await page.reload();
    await expect(page.getByRole("region", { name: "Estimate your monthly price" })).toContainText(
      "Prices in AED",
    );
  });

  test("the yearly toggle shows per-month prices billed yearly", async ({ page }) => {
    const { result } = await openEstimator(page);
    const hero = page.getByRole("region", { name: "Pay for the academy you run" });
    const pro = hero
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Pro" }) });
    await expect(pro).toContainText("$79");
    await expect(result).toContainText("Estimate: $79");

    await setChecked(hero.getByRole("radio", { name: /Yearly/ }));
    await expect(hero.getByRole("status")).toContainText(/yearly/i);
    await expect(pro).toContainText("$69");
    await expect(pro).toContainText("Billed yearly: $828 · you save $120");
    await expect(result).toContainText("Estimate: $69");
    await expect(result).toContainText("/ month, billed yearly");
  });

  test("“Get an exact quote” carries the plan to the demo form", async ({ page }) => {
    await openLanding(page, "/pricing");
    await page.getByRole("link", { name: "Get an exact quote" }).click();
    await expect(page).toHaveURL(/\/demo\?plan=pro/);
    await expect(page.getByRole("button", { name: "Book my demo" })).toBeVisible();
    await expect(page.getByText("You're asking about the Pro plan.")).toBeVisible();
  });
});

test.describe("plan layout", () => {
  const paid = ["Starter", "Pro", "Business", "Enterprise"];

  test("four paid plans in one row, Pro highlighted, Free as a band below", async ({ page }) => {
    await openLanding(page, "/pricing");
    const hero = page.getByRole("region", { name: "Pay for the academy you run" });
    const cards = hero
      .getByRole("list")
      .filter({ has: page.getByRole("heading", { name: "Pro" }) });
    await expect(cards.getByRole("heading", { level: 2 })).toHaveText(paid);
    // One row at 1440px: every card's top edge lines up.
    const plans = cards.locator(":scope > li");
    await expect(plans).toHaveCount(4);
    const tops = await plans.evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().top)),
    );
    // Pro is lifted a little; the others share one top edge.
    expect(new Set(tops.filter((_, i) => i !== 1)).size).toBe(1);
    expect(Math.abs(tops[1]! - tops[0]!)).toBeLessThan(40);
    await expect(plans.nth(1)).toContainText("Recommended");

    const band = hero.locator("[data-free-band]");
    await expect(band).toContainText("Just starting?");
    await expect(band).toContainText("Free for up to 5 athletes and 1 branch.");
    await expect(band.getByRole("link", { name: /Get started free/ })).toHaveAttribute(
      "href",
      /(\/sign-up\?plan=free|\/demo\?plan=free)$/,
    );
    // Business and Enterprise keep their sales actions.
    await expect(hero.getByRole("link", { name: /Book a demo — Business plan/ })).toBeVisible();
    await expect(hero.getByRole("link", { name: /Talk to us — Enterprise plan/ })).toBeVisible();
  });

  test("the band stacks on phones", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openLanding(page, "/pricing");
    const band = page.locator("[data-free-band]").first();
    await band.scrollIntoViewIfNeeded();
    const text = await band.locator("p").boundingBox();
    const cta = await band.getByRole("link").boundingBox();
    expect(cta!.y).toBeGreaterThanOrEqual(text!.y + text!.height - 1);
    expect(cta!.width).toBeGreaterThan(300);
  });

  test("the home teaser shows the same row and band, in English and Arabic", async ({ page }) => {
    await openLanding(page, "/");
    const teaser = page.locator("#pricing");
    await expect(teaser.getByRole("heading", { level: 3 })).toHaveText(paid);
    await expect(teaser.locator("[data-free-band]")).toContainText("Just starting?");

    await openLanding(page, "/ar");
    const ar = page.locator("#pricing");
    await expect(ar.getByRole("heading", { level: 3 })).toHaveCount(4);
    await expect(ar.locator("[data-free-band]")).toContainText("في البداية؟");
  });
});
