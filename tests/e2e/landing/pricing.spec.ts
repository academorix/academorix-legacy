import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  quotableVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
} from "../../../packages/academorix/domain/src/price-books";
import { declineConsent, openLanding } from "../support/landing";
import { setChecked } from "../support/ui";

/**
 * Plans sell capacity only (price book v4, owner decisions D1-D29; extra athletes are not on
 * sale). Athletes: Starter 50, Pro 200, Business 750, each up to 5 % over (52, 210, 787); branches:
 * 1, 2, 5. The estimator picks the cheapest plan that fits both; beyond Business it says
 * Enterprise-sized. The page is built once, quoting the price book in force on the build day
 * (v3 before 2026-11-15 00:00 UTC, v4 from then), so the expected prices are read from the same
 * book here, at the time of the run, instead of being typed in.
 */

type Plan = "starter" | "pro" | "business" | "enterprise";
type Currency = "USD" | "AED";

/**
 * What the page authors for USD when the book in force has no USD column yet (the content's own
 * fallback, apps/web/lib/marketing/content/docs/pricing.ts): the v3 list. Price book v3 authors
 * AED only; v4 (from 2026-11-15 00:00 UTC) adds USD, and the page then quotes the book.
 */
const USD_BEFORE_V4 = {
  monthly: { starter: 68, pro: 122, business: 218, enterprise: 681 },
  yearlyPerMonth: { starter: 56, pro: 101, business: 181, enterprise: 0 },
} as const;

/** The plan's monthly price on the book in force today (whole currency units). */
function bookMonthly(plan: Plan, currency: Currency): number {
  const version = quotableVersionAt(new Date(), "high", currency);
  if (!version) {
    if (currency === "USD") return USD_BEFORE_V4.monthly[plan];
    throw new Error(`no quotable price book for ${currency}`);
  }
  const minor = quotedMonthlyMinor({ book: "high", version: version.version, currency }, plan);
  if (minor === null) throw new Error(`no ${currency} price for ${plan}`);
  return minor / 100;
}

/** The plan's per-month price on yearly billing, whole USD (the page's `yearly` rule). */
function bookYearlyUsd(plan: Plan): number {
  const version = quotableVersionAt(new Date(), "high", "USD");
  if (!version) return USD_BEFORE_V4.yearlyPerMonth[plan];
  const minor = quotedPeriodMinor(
    { book: "high", version: version.version, currency: "USD" },
    plan,
    "year",
  );
  if (minor === null) throw new Error(`no yearly USD price for ${plan}`);
  return minor / 12 / 100;
}

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

/** The trial sign-up: the console, or the demo form when the build has no console URL (this one). */
const START_TRIAL = /(\/sign-up|\/demo)$/;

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
  test("picks the cheapest fitting plan for 5, 50, 60, 180, 210, 250, 400 and 790 athletes", async ({
    page,
  }) => {
    const { estimator, result, athletes, branches } = await openEstimator(page);
    const starter = usd(bookMonthly("starter", "USD"));
    const pro = usd(bookMonthly("pro", "USD"));
    const business = usd(bookMonthly("business", "USD"));

    // Opens on 180 athletes and 1 branch. English pages default to USD.
    await expect(result).toContainText("180 athletes · 1 branch");
    await expect(result).toContainText("Pro plan (200 athletes included)");
    await expect(estimator).toContainText("Prices in USD");

    // A small squad lands on Starter: there is no free plan to fall back to.
    await branches(1);
    await athletes(5);
    await expect(result).toContainText("Starter plan (50 athletes included)");
    await expect(result).toContainText(`Estimate: ${starter}`);

    await athletes(50);
    await expect(result).toContainText("Starter plan");
    await expect(result).toContainText(`Estimate: ${starter}`);
    await expect(result).not.toContainText("Extra athletes");

    // 60 athletes is past Starter (50, 52 with the 5 % tolerance): Pro, with no extra-athlete line.
    await athletes(60);
    await expect(result).toContainText("Pro plan (200 athletes included)");
    await expect(result).toContainText(`Estimate: ${pro}`);
    await expect(result).not.toContainText("Extra athletes");

    await athletes(180);
    await expect(result).toContainText("Pro plan");
    await expect(result).toContainText(`Estimate: ${pro}`);

    // 210 is still inside Pro's 5 % tolerance; 250 needs Business.
    await athletes(210);
    await expect(result).toContainText("Pro plan");
    await athletes(250);
    await expect(result).toContainText("Business plan (750 athletes included)");
    await expect(result).toContainText(`Estimate: ${business}`);
    await expect(result).not.toContainText("Extra athletes");

    await athletes(400);
    await expect(result).toContainText("Business plan");
    await expect(result).toContainText(`Estimate: ${business}`);

    // Past Business (787 with the tolerance) there is no self-serve plan: Enterprise, by quote.
    await athletes(790);
    await expect(result).toContainText("You're Enterprise-sized");
    await expect(result).toContainText(`From ${usd(bookMonthly("enterprise", "USD"))} / month`);
  });

  test("more than 5 branches is Enterprise", async ({ page }) => {
    const { result, branches } = await openEstimator(page);
    await branches(5);
    await expect(result).toContainText("Business plan");
    await branches(6);
    await expect(result).toContainText("You're Enterprise-sized");
    await expect(result).toContainText(`From ${usd(bookMonthly("enterprise", "USD"))} / month`);
  });

  test("follows the currency picked in the footer", async ({ page }) => {
    const { estimator, result, athletes } = await openEstimator(page);
    await athletes(250);

    // The hint moves focus to the footer's currency picker; choosing AED re-prices the page.
    await declineConsent(page);
    await estimator.getByRole("link", { name: "change currency in the footer" }).click();
    const picker = page.locator("footer").getByRole("button", { name: /Currency/ });
    await expect(picker).toBeFocused();
    await picker.click();
    await page.getByRole("option", { name: /AED/ }).click();
    await expect(estimator).toContainText("Prices in AED");
    await expect(result).toContainText("Prices in UAE dirhams");
    // 250 athletes is Business, priced in dirhams on the book in force; no extra-athlete line.
    await expect(result).toContainText("Business plan");
    await expect(result).not.toContainText("Extra athletes");
    const aed = bookMonthly("business", "AED").toLocaleString("en-US");
    await expect(result).toContainText(new RegExp(`Estimate: AED\\s${aed}`));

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
    const month = bookMonthly("pro", "USD");
    const perMonthYearly = bookYearlyUsd("pro");
    await expect(pro).toContainText(usd(month));
    await expect(result).toContainText(`Estimate: ${usd(month)}`);

    await setChecked(hero.getByRole("radio", { name: /Yearly/ }));
    await expect(hero.getByRole("status")).toContainText(/yearly/i);
    await expect(pro).toContainText(usd(perMonthYearly));
    await expect(pro).toContainText(
      `Billed yearly: ${usd(perMonthYearly * 12)} · you save ${usd((month - perMonthYearly) * 12)}`,
    );
    await expect(result).toContainText(`Estimate: ${usd(perMonthYearly)}`);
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

  test("four plans in one row, Pro most popular, the free trial as a band below", async ({
    page,
  }) => {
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
    await expect(plans.nth(1)).toContainText("Most popular");
    await expect(hero).not.toContainText("Free forever");

    const band = hero.locator("[data-trial-band]");
    await expect(band).toContainText("Not sure yet?");
    await expect(band).toContainText("Try every Pro feature free for 15 days. No card needed.");
    await expect(band.getByRole("link", { name: "Start 15-day free trial" })).toHaveAttribute(
      "href",
      START_TRIAL,
    );
    // Starter, Pro and Business start the trial with the plan as a preference; Enterprise is sales.
    for (const plan of ["Starter", "Pro", "Business"]) {
      await expect(
        hero.getByRole("link", { name: new RegExp(`Start free trial — ${plan} plan`) }),
      ).toHaveAttribute("href", new RegExp(`(/sign-up|/demo)\\?plan=${plan.toLowerCase()}$`));
    }
    await expect(hero.getByRole("link", { name: /Contact sales — Enterprise plan/ })).toBeVisible();
  });

  test("the band stacks on phones", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openLanding(page, "/pricing");
    const band = page.locator("[data-trial-band]").first();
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
    await expect(teaser.locator("[data-trial-band]")).toContainText("Not sure yet?");
    await expect(
      teaser.locator("[data-trial-band]").getByRole("link", { name: "Start 15-day free trial" }),
    ).toHaveAttribute("href", START_TRIAL);

    await openLanding(page, "/ar");
    const ar = page.locator("#pricing");
    await expect(ar.getByRole("heading", { level: 3 })).toHaveCount(4);
    await expect(ar.locator("[data-trial-band]")).toContainText("لم تقرّر بعد؟");
    await expect(
      ar.locator("[data-trial-band]").getByRole("link", { name: "ابدأ تجربة مجانية لمدة 15 يومًا" }),
    ).toHaveAttribute("href", START_TRIAL);
  });
});
