import { expect, test, type Locator, type Page } from "@playwright/test";

import { PLAN_CATALOGUE } from "../../../packages/academorix/domain/src/pricing-catalogue";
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
 * 1, 2, 5; staff logins 5, 15, unlimited. The estimator (on /pricing/add-ons, PAGE-TYPES 19) picks
 * the cheapest plan that fits all three and the chosen add-ons; beyond Business it says
 * Enterprise-sized. Money prints its currency code and two decimals ("USD 126.00"). The page is built once, quoting the price book in force on the build day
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

/** "USD 1,234.00": the code, then the amount with two decimals (docs: money has two decimals). */
const usd = (n: number) =>
  `USD ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The plan the estimator should pick, from the catalogue and the price book: the cheapest of
 * Starter, Pro and Business that fits the branches and staff logins, counting athletes past the
 * plan's 5 % tolerance at its overage price; none (Enterprise) when the cheapest reaches
 * Enterprise's "from" price. Amounts in minor units.
 */
function expectedFit(
  currency: Currency,
  athletes: number,
  branches: number,
  staff: number,
): { plan: Plan; cap: number; extra: number; totalMinor: number } | null {
  let best: { plan: Plan; cap: number; extra: number; totalMinor: number } | null = null;
  for (const plan of ["starter", "pro", "business"] as const) {
    const c = PLAN_CATALOGUE[plan].capacity;
    if (c.branches !== null && branches > c.branches) continue;
    if (c.staffLogins !== null && staff > c.staffLogins) continue;
    const extra = Math.max(
      0,
      athletes - Math.floor((c.athletes * (100 + c.athleteTolerancePct)) / 100),
    );
    const totalMinor =
      Math.round(bookMonthly(plan, currency) * 100) +
      extra * PLAN_CATALOGUE[plan].athleteOverage[currency];
    if (!best || totalMinor < best.totalMinor) best = { plan, cap: c.athletes, extra, totalMinor };
  }
  if (best && best.totalMinor >= Math.round(bookMonthly("enterprise", currency) * 100)) return null;
  return best;
}

const money2 = (code: Currency, minor: number) =>
  `${code} ${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const planName = (p: Plan) => p[0]!.toUpperCase() + p.slice(1);

/** The result's estimate line: the screen-reader word, then the amount (money, two decimals). */
const estimate = (amount: string) =>
  new RegExp(`Estimate:\\s*${amount.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s")}`);

/** "AED 1,099.00": the code, then the amount with two decimals. */
const aed = (n: number) =>
  `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The trial sign-up: the console, or the demo form when the build has no console URL. */
const START_TRIAL = /(\/sign-up|\/demo)$/;

/**
 * Moves a slider to `value` in ONE step: the native value setter plus the `input` and `change`
 * events React Aria's thumb listens to. The sweep below sets the athletes slider ten times, up to
 * 2,000 (400 steps of 5); one key press per step was about 800 sequential presses, each re-rendering
 * the estimator, which on a loaded runner ran into the 60 s test timeout (it passed on retry). The
 * keyboard itself has its own short test ("the athletes slider moves by the keyboard").
 */
async function setSlider(slider: Locator, value: number) {
  await slider.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, String(v));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  await expect(slider).toHaveValue(String(value));
}

/** A stepper's value: its output sits between the Fewer and More buttons. */
async function setStepper(estimator: Locator, label: string, value: number) {
  const output = estimator.getByRole("group", { name: label }).getByRole("status");
  const fewer = estimator.getByRole("button", { name: `Fewer: ${label}` });
  const more = estimator.getByRole("button", { name: `More: ${label}` });
  for (let i = 0; i < 80; i++) {
    const now = Number(await output.textContent());
    if (now === value) return;
    await (now > value ? fewer : more).click();
  }
  throw new Error(`could not set ${label} to ${value}`);
}

/** The money in a bill's total: the first "USD 1,234.00" in the result. */
const amountIn = (text: string) => text.match(/(USD|AED)\s[\d,]+\.\d{2}/)![0];

async function openEstimator(page: Page) {
  await openLanding(page, "/pricing/add-ons");
  const estimator = page.getByRole("region", { name: "Estimate your monthly price" });
  const result = estimator.getByTestId("estimator-result");
  return {
    estimator,
    result,
    athletes: (n: number) =>
      setSlider(estimator.getByRole("slider", { name: "Athletes" }), n),
    branches: (n: number) => setStepper(estimator, "Branches", n),
    staff: (n: number) => setStepper(estimator, "Staff logins", n),
    /** Own domain is on by default; the plan-only tests switch it off to compare book prices. */
    noAddOns: async () => {
      await setChecked(estimator.getByRole("switch", { name: /Your own domain/ }), false);
    },
  };
}

test.describe("pricing estimator", () => {
  test("picks the cheapest fitting plan for 5 to 2,000 athletes", async ({ page }) => {
    const { estimator, result, athletes, branches, staff, noAddOns } = await openEstimator(page);
    await noAddOns();

    // Opens on 180 athletes, 2 branches and 12 staff logins: Pro. English pages default to USD.
    await expect(result).toContainText("Pro plan, 180 of 200 athletes");
    await expect(result).toContainText(estimate(usd(bookMonthly("pro", "USD"))));
    await expect(estimator).toContainText("Prices in US dollars");

    // Each size, from the catalogue's rules: athletes up to 5 % over a plan's cap are free, past
    // that each is billed at the plan's overage price, and extra athletes never beat moving up.
    const cases: [athletes: number, branches: number, staff: number][] = [
      [5, 1, 5],
      [50, 1, 5],
      [60, 1, 5], // Starter with a few extra athletes is still cheaper than Pro
      [60, 2, 12], // two branches: Starter does not fit
      [180, 2, 12],
      [210, 2, 12], // inside Pro's tolerance
      [250, 2, 12], // past it: Pro with extra athletes, or Business, whichever is cheaper
      [400, 2, 12],
      [790, 2, 12],
      [2000, 2, 12],
    ];
    for (const [n, b, st] of cases) {
      await branches(b);
      await staff(st);
      await athletes(n);
      const want = expectedFit("USD", n, b, st);
      if (!want) {
        await expect(result).toContainText("You're Enterprise-sized");
        await expect(result).toContainText(`From ${usd(bookMonthly("enterprise", "USD"))} / month`);
        continue;
      }
      await expect(result).toContainText(
        `${planName(want.plan)} plan, ${n.toLocaleString("en-US")} of ${want.cap} athletes`,
      );
      await expect(result).toContainText(estimate(money2("USD", want.totalMinor)));
      const extraLine = result.locator("dl > div").filter({ hasText: "Extra athletes" });
      if (want.extra === 0) await expect(extraLine).toContainText("0.00");
      else await expect(extraLine).not.toContainText(/\s0\.00$/);
    }
  });

  test("the athletes slider moves by the keyboard", async ({ page }) => {
    const { estimator } = await openEstimator(page);
    const slider = estimator.getByRole("slider", { name: "Athletes" });
    await slider.focus();
    await page.keyboard.press("Home");
    await expect(slider).toHaveValue("5");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("20");
    await page.keyboard.press("End");
    await expect(slider).toHaveValue("2000");
    await page.keyboard.press("ArrowLeft");
    await expect(slider).toHaveValue("1995");
  });

  test("more than 5 branches is Enterprise", async ({ page }) => {
    const { result, branches, noAddOns } = await openEstimator(page);
    await noAddOns();
    await branches(5);
    await expect(result).toContainText("Business plan");
    await branches(6);
    await expect(result).toContainText("You're Enterprise-sized");
    await expect(result).toContainText(`From ${usd(bookMonthly("enterprise", "USD"))} / month`);
  });

  test("more staff logins than a plan includes moves up a plan", async ({ page }) => {
    const { result, athletes, branches, staff, noAddOns } = await openEstimator(page);
    await noAddOns();
    await branches(1);
    await athletes(30);
    await staff(5);
    await expect(result).toContainText("Starter plan");
    await staff(6);
    await expect(result).toContainText("Pro plan");
    await staff(16);
    await expect(result).toContainText("Business plan");
  });

  test("an add-on is priced from the catalogue and added to the bill", async ({ page }) => {
    const { result, noAddOns, estimator } = await openEstimator(page);
    await noAddOns();
    const withoutAddOn = Number(
      amountIn((await result.textContent()) ?? "").replace(/[^\d.]/g, ""),
    );
    await setChecked(estimator.getByRole("switch", { name: /Your own domain/ }));
    await expect(result.getByText("Your own domain")).toBeVisible();
    // The bill adds up: the plan, the add-on, no extra athletes, and no VAT charged.
    await expect(result).toContainText("None charged");
    const rows = await result.locator("dl > div").allInnerTexts();
    const amounts = rows
      .map((r) => r.split("\n").pop()!.trim())
      .filter((v) => /^[\d,]+\.\d{2}$/.test(v))
      .map((v) => Number(v.replace(/,/g, "")));
    const total = amounts.pop()!;
    expect(amounts.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 2);
    expect(total).toBeGreaterThan(withoutAddOn);
  });

  test("follows the currency picked in the footer", async ({ page }) => {
    const { estimator, result, athletes, branches, staff, noAddOns } = await openEstimator(page);
    await noAddOns();
    await branches(2);
    await staff(12);
    await athletes(250);

    // Choosing AED in the footer's currency picker re-prices the page.
    await declineConsent(page);
    const picker = page.locator("footer").getByRole("button", { name: /Currency/ });
    await picker.scrollIntoViewIfNeeded();
    await picker.click();
    await page.getByRole("option", { name: /AED/ }).click();
    await expect(estimator).toContainText("Prices in UAE dirhams");
    const want = expectedFit("AED", 250, 2, 12)!;
    await expect(result).toContainText(`${planName(want.plan)} plan, 250 of ${want.cap} athletes`);
    await expect(result).toContainText(estimate(money2("AED", want.totalMinor)));

    // The choice is a site-wide preference: it survives a reload.
    await page.reload();
    await expect(page.getByRole("region", { name: "Estimate your monthly price" })).toContainText(
      "Prices in UAE dirhams",
    );
  });

  test("the yearly toggle shows per-month prices billed yearly", async ({ page }) => {
    const { estimator, result, noAddOns } = await openEstimator(page);
    await noAddOns();
    const month = bookMonthly("pro", "USD");
    const perMonthYearly = bookYearlyUsd("pro");
    await expect(result).toContainText(estimate(usd(month)));

    await setChecked(estimator.getByRole("radio", { name: /Yearly/ }));
    await expect(result).toContainText(estimate(usd(perMonthYearly)));
    await expect(result).toContainText("/ month, billed yearly");

    // The plan cards on /pricing have the same switch (the billing period is page-local):
    // yearly shows the per-month price billed yearly, and says what monthly would cost.
    await openLanding(page, "/pricing");
    const plans = page.locator("#plans");
    await setChecked(plans.getByRole("radio", { name: /Yearly/ }));
    const pro = plans
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Pro" }) });
    await expect(pro).toContainText(usd(perMonthYearly));
    await expect(pro).toContainText(`${usd(month)} a month if billed monthly`);
  });

  test("“Get an exact quote” carries the plan to the demo form", async ({ page }) => {
    await openLanding(page, "/pricing/add-ons");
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
    const plansSection = page.locator("#plans");
    const cards = plansSection
      .getByRole("list")
      .filter({ has: page.getByRole("heading", { name: "Pro" }) });
    await expect(cards.getByRole("heading", { level: 3 })).toHaveText(paid);
    // One row at 1440px: every card's top edge lines up (Pro carries the founding callout above).
    const plans = cards.locator(":scope > li");
    await expect(plans).toHaveCount(4);
    const tops = await plans.evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().top)),
    );
    expect(Math.abs(tops[1]! - tops[0]!)).toBeLessThan(40);
    expect(new Set(tops.filter((_, i) => i !== 1)).size).toBe(1);
    await expect(plans.nth(1)).toContainText("Most popular");
    await expect(plansSection).not.toContainText("Free forever");

    // Two decimals everywhere, the currency code first.
    await expect(plans.nth(1)).toContainText(/USD\s[\d,]+\.\d{2}/);

    // The trial is a band below the cards: what it is, and what it asks (no card, no fee).
    const band = plansSection.getByText("15 days free, on Pro").locator("xpath=ancestor::div[3]");
    await expect(band).toContainText("No card needed");
    await expect(band).toContainText("No setup fee");
    // Each paid card starts the trial with the plan as a preference; Enterprise is sales.
    for (const plan of ["Starter", "Pro", "Business"]) {
      await expect(
        plansSection.getByRole("link", { name: new RegExp(`Start free trial.*${plan} plan`) }),
      ).toHaveAttribute("href", new RegExp(`(/sign-up|/demo)\\?plan=${plan.toLowerCase()}$`));
    }
    await expect(
      plansSection.getByRole("link", { name: /Talk to sales.*Enterprise plan/ }),
    ).toBeVisible();
    // The trial action is never lime: no plan card carries the page's lime action.
    await expect(plans.locator("[data-volt]")).toHaveCount(0);
  });

  test("the band stacks on phones", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openLanding(page, "/pricing");
    const title = page.getByText("15 days free, on Pro");
    await title.scrollIntoViewIfNeeded();
    const band = title.locator("xpath=ancestor::div[3]");
    const box = await band.boundingBox();
    const lead = await title.boundingBox();
    const checks = await band.getByRole("listitem").first().boundingBox();
    // The assurances sit under the words, and the band fills the phone's width.
    expect(checks!.y).toBeGreaterThanOrEqual(lead!.y + lead!.height - 1);
    expect(box!.width).toBeGreaterThan(300);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });

  test("the home teaser shows the same four plans, in English and Arabic", async ({ page }) => {
    await openLanding(page, "/");
    const teaser = page.locator("#pricing");
    await expect(teaser.getByRole("heading", { level: 3 })).toHaveText(paid);
    await expect(teaser).toContainText(/USD\s[\d,]+\.\d{2}/);
    await expect(
      teaser.getByRole("link", { name: /See pricing and compare plans/ }),
    ).toHaveAttribute("href", "/pricing");
    await expect(teaser).toContainText("No VAT charged on Academorix prices");

    await openLanding(page, "/ar");
    const ar = page.locator("#pricing");
    await expect(ar.getByRole("heading", { level: 3 })).toHaveCount(4);
    await expect(ar).toContainText(/AED\s[\d,]+\.\d{2}/);
    await expect(ar.getByRole("link").first()).toHaveAttribute("href", "/ar/pricing");
  });
});
