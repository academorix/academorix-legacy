import { expect, test, type Locator, type Page } from "@playwright/test";

import { currencyExponent } from "../../../../../packages/academorix/domain/src/core/billing/billing";
import {
  ADD_ONS,
  PLAN_CATALOGUE,
  type AddOnId,
} from "../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue";
import {
  quotableVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
} from "../../../../../packages/academorix/domain/src/core/billing/price-books";
import { declineConsent, openLanding } from "../support/landing";
import { setChecked } from "../support/ui";

/**
 * The estimator (on /pricing/add-ons, PAGE-TYPES 19) picks the cheapest plan of Starter, Pro and
 * Business that fits the athletes, branches and staff logins and sells every chosen add-on; beyond
 * that it says Enterprise-sized. Plans sell capacity only, so athletes past a plan's tolerance are
 * billed at its overage price and extra athletes never beat moving up a plan. Money prints its
 * currency code and every decimal the currency is charged in ("USD 126.00", "KWD 38.000").
 *
 * No price, capacity or limit is typed in this file. The page is built once and quotes the price
 * book in force on the build day, so every expected number is read at the time of the run from the
 * same sources the page reads: the price book (`price-books.ts`, the version in force today) for
 * plan prices, the pricing catalogue (`pricing-catalogue.ts`) for capacity, tolerance, overage and
 * add-on prices.
 */

type Plan = "starter" | "pro" | "business" | "enterprise";
type Currency = "USD" | "AED" | "SAR" | "KWD";
/** The currencies that carry add-on and overage prices in the catalogue. */
type CatalogueCurrency = "USD" | "AED" | "SAR";

/** The estimator's add-ons, in the page's order: the catalogue id and the switch's label. */
const ESTIMATOR_ADD_ONS: readonly { id: AddOnId; label: string; from?: boolean }[] = [
  { id: "own_domain", label: "Your own domain" },
  { id: "email_sender", label: "Own email sender" },
  { id: "payroll", label: "Payroll and WPS", from: true },
  { id: "white_label", label: "White label" },
];

/** The plan's monthly price on the price book in force today, in minor units. */
function bookMonthlyMinor(plan: Plan, currency: Currency): number {
  const version = quotableVersionAt(new Date(), "high", currency);
  if (!version) throw new Error(`no quotable price book for ${currency}`);
  const minor = quotedMonthlyMinor({ book: "high", version: version.version, currency }, plan);
  if (minor === null) throw new Error(`no ${currency} price for ${plan}`);
  return minor;
}

/** The plan's per-month price on yearly billing, in minor units (the page's `yearly` rule). */
function bookYearlyPerMonthMinor(plan: Plan, currency: Currency): number {
  const version = quotableVersionAt(new Date(), "high", currency);
  if (!version) throw new Error(`no quotable price book for ${currency}`);
  const minor = quotedPeriodMinor(
    { book: "high", version: version.version, currency },
    plan,
    "year",
  );
  if (minor === null) throw new Error(`no yearly ${currency} price for ${plan}`);
  return minor / 12;
}

/**
 * An add-on's monthly price on a plan, in minor units: 0 where the plan includes it, null where
 * the plan does not sell it (the plan then does not fit). The page prices "Your own domain" at
 * the same price on every plan, the catalogue's Starter price (owner rule, 15 Nov).
 */
function addOnMinor(id: AddOnId, plan: Plan, currency: CatalogueCurrency): number | null {
  const on = id === "own_domain" ? ADD_ONS.own_domain.perPlan.starter : ADD_ONS[id].perPlan[plan];
  if (on.kind === "included") return 0;
  if (on.kind === "price") return on.amount[currency];
  return null;
}

/** The add-on's lowest price over the plans that sell it for a price (the switch's own figure). */
function addOnLowestMinor(id: AddOnId, currency: CatalogueCurrency): number {
  const prices = (["starter", "pro", "business", "enterprise"] as const)
    .map((plan) => {
      const on =
        id === "own_domain" ? ADD_ONS.own_domain.perPlan.starter : ADD_ONS[id].perPlan[plan];
      return on.kind === "price" ? on.amount[currency] : null;
    })
    .filter((v): v is number => v !== null);
  return Math.min(...prices);
}

/** "USD 1,234.00": the code, then the amount with the currency's own decimals. */
const money = (code: Currency, minor: number) => {
  const digits = currencyExponent(code);
  return `${code} ${(minor / 10 ** digits).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
};
/** "1,234.00": the amount alone (a bill line after the first amount named the currency). */
const amountOnly = (code: Currency, minor: number) => money(code, minor).slice(code.length + 1);
const planName = (p: Plan) => p[0]!.toUpperCase() + p.slice(1);

interface Fit {
  plan: Plan;
  /** Athletes the plan includes (before its tolerance). */
  cap: number;
  /** Athletes billed at the plan's overage price. */
  extra: number;
  /** Each chosen add-on's price on the plan. */
  addOns: { id: AddOnId; minor: number }[];
  /** The plan with its extra athletes, before add-ons. */
  planMinor: number;
  /** The bill: the plan, its extra athletes and the add-ons. */
  totalMinor: number;
}

/**
 * The plan the estimator should pick, from the catalogue and the price book: the cheapest of
 * Starter, Pro and Business that fits the branches and staff logins and sells every chosen
 * add-on, counting athletes past the plan's tolerance at its overage price. Null (Enterprise)
 * when that plan with its extra athletes (add-ons aside, as on the page) reaches Enterprise's
 * "from" price.
 */
function expectedFit(
  currency: Currency,
  athletes: number,
  branches: number,
  staff: number,
  addOns: readonly AddOnId[] = [],
): Fit | null {
  let best: Fit | null = null;
  let cheapestPlanMinor: number | null = null;
  for (const plan of ["starter", "pro", "business"] as const) {
    const c = PLAN_CATALOGUE[plan].capacity;
    if (c.branches !== null && branches > c.branches) continue;
    if (c.staffLogins !== null && staff > c.staffLogins) continue;
    const extra = Math.max(
      0,
      athletes - Math.floor((c.athletes * (100 + c.athleteTolerancePct)) / 100),
    );
    const overage = (PLAN_CATALOGUE[plan].athleteOverage as Record<string, number>)[currency];
    if (extra > 0 && overage === undefined) continue; // the page never adds across currencies
    const priced: Fit["addOns"] = [];
    let sells = true;
    for (const id of addOns) {
      const minor = addOnMinor(id, plan, currency as CatalogueCurrency);
      if (minor === null) sells = false;
      else priced.push({ id, minor });
    }
    if (!sells) continue;
    const planMinor = bookMonthlyMinor(plan, currency) + extra * (overage ?? 0);
    const totalMinor = planMinor + priced.reduce((n, a) => n + a.minor, 0);
    if (!best || totalMinor < best.totalMinor) {
      best = { plan, cap: c.athletes, extra, addOns: priced, planMinor, totalMinor };
      cheapestPlanMinor = planMinor;
    }
  }
  if (
    best &&
    cheapestPlanMinor !== null &&
    cheapestPlanMinor >= bookMonthlyMinor("enterprise", currency)
  )
    return null;
  return best;
}

/** A regular expression for `text`, its spaces matching any space (the page prints a no-break one). */
const asText = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s"));

/**
 * The result's estimate line: the screen-reader word, then the amount (money, every decimal). The
 * word is its own visually hidden element (`<span class="sr-only">Estimate:</span>`) and the amount
 * is the price line after it (`<p class="ld-price">`), so the rendered text breaks the line between
 * them ("Estimate:\n\nUSD 126.00" in a browser's innerText, checked on 30 Nov) while the DOM text
 * joins them with no space ("Estimate:USD 126.00"). Any space or none may sit between the two.
 */
const estimate = (amount: string) => new RegExp(`Estimate:\\s*${asText(amount).source}`);

/** The result's headline for a fit: "Pro plan, 180 of 200 athletes". */
const planLine = (fit: Fit, athletes: number) =>
  `${planName(fit.plan)} plan, ${athletes.toLocaleString("en-US")} of ${fit.cap.toLocaleString("en-US")} athletes`;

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

/**
 * A stepper's value: the number field's input sits between the Fewer and More buttons. The stepper
 * is the library NumberField (bea4341168), whose input React Aria leaves without a role
 * (`useNumberField` sets `role: null`), so it is a textbox named by the stepper's label.
 */
async function setStepper(estimator: Locator, label: string, value: number) {
  const output = estimator.getByRole("textbox", { name: label });
  const fewer = estimator.getByRole("button", { name: `Fewer: ${label}` });
  const more = estimator.getByRole("button", { name: `More: ${label}` });
  for (let i = 0; i < 80; i++) {
    const now = Number(await output.inputValue());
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
    athletes: (n: number) => setSlider(estimator.getByRole("slider", { name: "Athletes" }), n),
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

    // Opens on the page's own starting size (180 athletes, 2 branches, 12 staff logins). English
    // pages default to USD.
    const opening = expectedFit("USD", 180, 2, 12)!;
    await expect(result).toContainText(planLine(opening, 180));
    await expect(result).toContainText(estimate(money("USD", opening.totalMinor)));
    await expect(estimator).toContainText("Prices in US dollars");

    // Each size, from the catalogue's rules: athletes up to the tolerance over a plan's cap are
    // free, past that each is billed at the plan's overage price, and extra athletes never beat
    // moving up.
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
        await expect(result).toContainText(
          `From ${money("USD", bookMonthlyMinor("enterprise", "USD"))} / month`,
        );
        continue;
      }
      await expect(result).toContainText(planLine(want, n));
      await expect(result).toContainText(estimate(money("USD", want.totalMinor)));
      const extraLine = result.locator("dl > div").filter({ hasText: "Extra athletes" });
      if (want.extra === 0) await expect(extraLine).toContainText(amountOnly("USD", 0));
      else await expect(extraLine).not.toContainText(asText(`${amountOnly("USD", 0)}$`));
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

  test("more branches than the largest plan allows is Enterprise", async ({ page }) => {
    const { result, branches, noAddOns } = await openEstimator(page);
    await noAddOns();
    const most = PLAN_CATALOGUE.business.capacity.branches!;
    await branches(most);
    await expect(result).toContainText(`${planName("business")} plan`);
    await branches(most + 1);
    await expect(result).toContainText("You're Enterprise-sized");
    await expect(result).toContainText(
      `From ${money("USD", bookMonthlyMinor("enterprise", "USD"))} / month`,
    );
  });

  test("more staff logins than a plan includes moves up a plan", async ({ page }) => {
    const { result, athletes, branches, staff, noAddOns } = await openEstimator(page);
    await noAddOns();
    await branches(1);
    await athletes(30);
    // One step past each plan's staff logins moves the estimate to the next plan that fits.
    for (const staffLogins of [
      PLAN_CATALOGUE.starter.capacity.staffLogins!,
      PLAN_CATALOGUE.starter.capacity.staffLogins! + 1,
      PLAN_CATALOGUE.pro.capacity.staffLogins! + 1,
    ]) {
      await staff(staffLogins);
      const want = expectedFit("USD", 30, 1, staffLogins)!;
      await expect(result).toContainText(`${planName(want.plan)} plan`);
    }
  });

  test("the bill adds up: the plan, the add-on, the extra athletes, excluding VAT", async ({
    page,
  }) => {
    const { result, noAddOns, estimator } = await openEstimator(page);
    await noAddOns();
    const withoutAddOn = Number(
      amountIn((await result.textContent()) ?? "").replace(/[^\d.]/g, ""),
    );
    await setChecked(estimator.getByRole("switch", { name: /Your own domain/ }));
    await expect(result.getByText("Your own domain")).toBeVisible();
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

  for (const addOn of ESTIMATOR_ADD_ONS) {
    test(`${addOn.label}: its switch and its bill line are the catalogue's price`, async ({
      page,
    }) => {
      const { estimator, result, athletes, branches, staff, noAddOns } = await openEstimator(page);
      await noAddOns();
      await branches(1);
      await staff(5);
      await athletes(30);

      // The switch shows the lowest price the catalogue sells it at ("from" where the page says so).
      const shown = `${addOn.from ? "from " : ""}${money("USD", addOnLowestMinor(addOn.id, "USD"))}`;
      await expect(estimator.getByRole("group", { name: "Add-ons" })).toContainText(
        new RegExp(`${addOn.label}\\s*${asText(shown).source}`),
      );

      // Chosen: the cheapest plan that sells it, and its price on that plan as a bill line.
      await setChecked(estimator.getByRole("switch", { name: new RegExp(addOn.label) }));
      const want = expectedFit("USD", 30, 1, 5, [addOn.id])!;
      await expect(result).toContainText(planLine(want, 30));
      await expect(result).toContainText(estimate(money("USD", want.totalMinor)));
      const line = result.locator("dl > div").filter({ hasText: addOn.label });
      await expect(line).toContainText(amountOnly("USD", want.addOns[0]!.minor));
      // A plan that does not sell the add-on does not fit.
      if (addOnMinor(addOn.id, "starter", "USD") === null)
        await expect(result).not.toContainText("Starter plan");
    });
  }

  test("every add-on at once is priced together on the plan that sells them all", async ({
    page,
  }) => {
    const { estimator, result, athletes, branches, staff, noAddOns } = await openEstimator(page);
    await noAddOns();
    await branches(1);
    await staff(5);
    await athletes(30);
    for (const a of ESTIMATOR_ADD_ONS)
      await setChecked(estimator.getByRole("switch", { name: new RegExp(a.label) }));
    const want = expectedFit(
      "USD",
      30,
      1,
      5,
      ESTIMATOR_ADD_ONS.map((a) => a.id),
    )!;
    await expect(result).toContainText(planLine(want, 30));
    await expect(result).toContainText(estimate(money("USD", want.totalMinor)));
    for (const a of ESTIMATOR_ADD_ONS) {
      const line = result.locator("dl > div").filter({ hasText: a.label });
      await expect(line).toContainText(
        amountOnly("USD", want.addOns.find((x) => x.id === a.id)!.minor),
      );
    }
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
    await expect(result).toContainText(planLine(want, 250));
    await expect(result).toContainText(estimate(money("AED", want.totalMinor)));

    // The add-ons are priced in dirhams too: the switch and the total.
    const own = ESTIMATOR_ADD_ONS[0]!;
    await expect(estimator.getByRole("group", { name: "Add-ons" })).toContainText(
      new RegExp(`${own.label}\\s*${asText(money("AED", addOnLowestMinor(own.id, "AED"))).source}`),
    );
    await setChecked(estimator.getByRole("switch", { name: new RegExp(own.label) }));
    const withDomain = expectedFit("AED", 250, 2, 12, [own.id])!;
    await expect(result).toContainText(estimate(money("AED", withDomain.totalMinor)));

    // The choice is a site-wide preference: it survives a reload.
    await page.reload();
    await expect(page.getByRole("region", { name: "Estimate your monthly price" })).toContainText(
      "Prices in UAE dirhams",
    );
  });

  test("a currency without add-on prices prices the plan alone, with its own decimals", async ({
    page,
  }) => {
    const { estimator, result, athletes, branches, staff } = await openEstimator(page);
    await branches(2);
    await staff(12);
    await athletes(100);

    await declineConsent(page);
    const picker = page.locator("footer").getByRole("button", { name: /Currency/ });
    await picker.scrollIntoViewIfNeeded();
    await picker.click();
    await page.getByRole("option", { name: /KWD/ }).click();
    await expect(estimator).toContainText("Prices in Kuwaiti dinars");
    // The catalogue prices add-ons in AED, SAR and USD only: no switches, the plan's own price.
    await expect(estimator.getByRole("switch")).toHaveCount(0);
    const want = expectedFit("KWD", 100, 2, 12)!;
    await expect(result).toContainText(planLine(want, 100));
    await expect(result).toContainText(estimate(money("KWD", want.totalMinor)));
  });

  test("the yearly toggle shows per-month prices billed yearly", async ({ page }) => {
    const { estimator, result, noAddOns } = await openEstimator(page);
    await noAddOns();
    const month = bookMonthlyMinor("pro", "USD");
    const perMonthYearly = bookYearlyPerMonthMinor("pro", "USD");
    await expect(result).toContainText(estimate(money("USD", month)));

    await setChecked(estimator.getByRole("radio", { name: /Yearly/ }));
    await expect(result).toContainText(estimate(money("USD", perMonthYearly)));
    await expect(result).toContainText("/ month, billed yearly");

    // The plan cards on /pricing have the same switch (the billing period is page-local):
    // yearly shows the per-month price billed yearly, and says what monthly would cost.
    await openLanding(page, "/pricing");
    const plans = page.locator("#plans");
    await setChecked(plans.getByRole("radio", { name: /Yearly/ }));
    for (const plan of ["starter", "pro", "business"] as const) {
      const card = plans
        .getByRole("listitem")
        .filter({ has: page.getByRole("heading", { name: planName(plan), exact: true }) });
      await expect(card).toContainText(money("USD", bookYearlyPerMonthMinor(plan, "USD")));
      await expect(card).toContainText(
        `${money("USD", bookMonthlyMinor(plan, "USD"))} a month if billed monthly`,
      );
    }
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
    await expect(teaser).toContainText(
      "Prices exclude VAT; VAT is added where the law requires it",
    );

    await openLanding(page, "/ar");
    const ar = page.locator("#pricing");
    await expect(ar.getByRole("heading", { level: 3 })).toHaveCount(4);
    await expect(ar).toContainText(/AED\s[\d,]+\.\d{2}/);
    await expect(ar.getByRole("link").first()).toHaveAttribute("href", "/ar/pricing");
  });
});
