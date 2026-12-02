import { describe, expect, it } from "vitest";

import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_IDS,
  academyPlanAnnualMonthlyPrice,
  type AcademyPlanId,
} from "../academy-plans";
import { SIDEKICK_PACKS, VIDEO_PACKS } from "../../ai/ai-top-ups";
import { foundingOffer, offeredPeriodMinor } from "../founding-offers";
import { priceQuote, quotedMonthlyMinor, quotedPeriodMinor } from "../price-books";
import {
  ADD_ONS,
  ADD_ON_IDS,
  CATALOGUE_CURRENCIES,
  METERS,
  PACKS,
  PLAN_CATALOGUE,
  TRIAL_CATALOGUE,
  athleteCrossover,
  athleteTolerance,
  BILLING_CYCLE_ANCHOR_CONFIG,
  billingCycleAnchor,
  cappedMonth,
  seatMonthlyMinor,
  catalogueLookupKey,
  catalogueProblems,
  includedAddOns,
  onboardingClawbackMinor,
  payFeeBreakEvenMinor,
  rateMonth,
  stripeCatalogueObjects,
  type AddOnId,
  type MonthUsage,
} from "../pricing-catalogue";

/*
 * Pins the owner's pricing, D1–D29 (accepted 2026-11-15; pricing-final.md). One row per plan,
 * add-on, meter and pack, as the pack writes it: AED / SAR / USD in minor units. A change to any
 * price fails here first, on purpose: a price change is a new catalogue version.
 */

const PLANS: readonly AcademyPlanId[] = ["starter", "pro", "business", "enterprise"];

describe("plans (§3.1, D1, D2, D3, D23, D24)", () => {
  // plan, AED, USD, yearly AED / month, athletes, tolerance, overage AED, overage USD, academies,
  // branches, staff, AI, storage GB, video hours, SMS, WhatsApp, email, pay fee bps
  type N = number;
  type Row = [
    AcademyPlanId,
    N,
    N,
    N | null,
    N,
    N,
    N,
    N,
    N,
    N | null,
    N | null,
    N,
    N,
    N,
    N,
    N,
    N,
    N,
  ];
  const rows: Row[] = [
    ["starter", 24_900, 7_000, 20_700, 50, 52, 300, 85, 1, 1, 5, 500, 20, 2, 25, 300, 1_000, 150],
    [
      "pro",
      44_900,
      12_600,
      37_400,
      200,
      210,
      200,
      57,
      1,
      2,
      15,
      1_000,
      100,
      4,
      50,
      600,
      3_000,
      100,
    ],
    [
      "business",
      109_900,
      30_900,
      91_500,
      750,
      787,
      200,
      57,
      3,
      5,
      null,
      2_000,
      200,
      8,
      100,
      1_000,
      5_000,
      75,
    ],
    [
      "enterprise",
      329_900,
      92_600,
      null,
      2_000,
      2_100,
      125,
      36,
      5,
      null,
      null,
      6_000,
      500,
      24,
      200,
      2_500,
      25_000,
      50,
    ],
  ];

  it.each(rows)(
    "%s: AED %i, USD %i, yearly %s a month, %i athletes (free to %i), extras AED %i / USD %i",
    (
      plan,
      aed,
      usd,
      yearly,
      athletes,
      tolerance,
      overAed,
      overUsd,
      academies,
      branches,
      staff,
      ai,
      gb,
      hours,
      sms,
      wa,
      email,
      fee,
    ) => {
      const p = PLAN_CATALOGUE[plan];
      expect(p.monthly).toEqual({ AED: aed, SAR: aed, USD: usd });
      expect(ACADEMY_PLANS[plan].monthlyPriceMinor).toBe(aed);
      expect(yearly === null ? null : academyPlanAnnualMonthlyPrice(plan).amountMinor).toBe(yearly);
      expect(p.capacity).toMatchObject({ athletes, academies, branches, staffLogins: staff });
      expect(athleteTolerance(plan)).toBe(tolerance);
      expect(p.athleteOverage).toEqual({ AED: overAed, SAR: overAed, USD: overUsd });
      expect(p.allowances["ai.credits"]).toBe(ai);
      expect(p.allowances["storage.gb_month"]).toBe(gb);
      expect(p.allowances["video.footage_minutes"]).toBe(hours * 60);
      expect(p.allowances.sms).toBe(sms);
      expect(p.allowances.whatsapp).toBe(wa);
      expect(p.allowances["email.bulk"]).toBe(email);
      expect(p.payFeeBps).toBe(fee);
      expect(ACADEMY_PLANS[plan].payFeeBps).toBe(fee);
    },
  );

  it("Enterprise is from AED 3,299, with a 12-month minimum term and a 0.4 % fee floor", () => {
    expect(PLAN_CATALOGUE.enterprise.priceFrom).toBe(true);
    expect(PLAN_CATALOGUE.enterprise.minimumTermMonths).toBe(12);
    expect(PLAN_CATALOGUE.enterprise.payFeeFloorBps).toBe(40);
    expect(PLAN_CATALOGUE.enterprise.allowances).toMatchObject({
      "stream.minutes_stored": 1_000,
      "stream.minutes_delivered": 20_000,
      "api.requests": 1_000_000,
    });
    expect(PLAN_CATALOGUE.business.allowances["api.requests"]).toBe(100_000);
    for (const p of ["starter", "pro", "business"] as const)
      expect(PLAN_CATALOGUE[p].minimumTermMonths).toBe(1);
  });

  it("the trial: 15 days on Pro, no card, 300 AI credits, 2 video hours, 100 GB, messages held", () => {
    expect(TRIAL_CATALOGUE).toEqual({
      days: 15,
      plan: "pro",
      cardNeeded: false,
      messagesHeld: true,
      athletesHardStop: 200,
      allowances: {
        "ai.credits": 300,
        "video.footage_minutes": 120,
        "storage.gb_month": 100,
      },
    });
  });

  it("the price book in force from 2026-11-15 carries the same AED, SAR and USD (version 4)", () => {
    const at = new Date("2026-11-15T00:00:00Z");
    for (const plan of PLANS)
      for (const currency of CATALOGUE_CURRENCIES)
        expect(quotedMonthlyMinor({ book: "high", version: 4, currency }, plan)).toBe(
          PLAN_CATALOGUE[plan].monthly[currency],
        );
    expect(priceQuote("AE", at)).toEqual({ book: "high", version: 4, currency: "AED" });
    // USD yearly follows the pack's table: 59 / 105 / 257 (Starter set by hand; the rule gives 58).
    expect(
      (["starter", "pro", "business"] as const).map(
        (p) => quotedPeriodMinor({ book: "high", version: 4, currency: "USD" }, p, "year")! / 12,
      ),
    ).toEqual([5_900, 10_500, 25_700]);
  });
});

describe("included add-ons by plan (§3.1, D13–D16, D26)", () => {
  it.each([
    ["starter", ["basic_look", "e_signatures", "planner"]],
    ["pro", ["basic_look", "e_signatures", "planner"]],
    [
      "business",
      [
        "basic_look",
        "e_signatures",
        "own_domain",
        "white_label",
        "email_sender",
        "whatsapp_number",
        "payroll",
        "developer_api",
        "extra_staff_login",
        "planner",
      ],
    ],
    [
      "enterprise",
      [
        "basic_look",
        "e_signatures",
        "own_domain",
        "white_label",
        "email_sender",
        "whatsapp_number",
        "payroll",
        "live_streaming",
        "developer_api",
        "ads_connector",
        "extra_branch",
        "extra_staff_login",
        "premium_support",
        "guided_onboarding",
        "wearables",
        "planner",
      ],
    ],
  ] as const)("%s includes %j", (plan, ids) => {
    expect(includedAddOns(plan)).toEqual(ids);
    expect(PLAN_CATALOGUE[plan].includedAddOns).toEqual(ids);
  });

  it("includes payroll for 25 / 100 employees, API 100k / 1M, wearables for 100 on Enterprise", () => {
    expect(ADD_ONS.payroll.perPlan.business).toMatchObject({ kind: "included", quantity: 25 });
    expect(ADD_ONS.payroll.perPlan.enterprise).toMatchObject({ kind: "included", quantity: 100 });
    expect(ADD_ONS.developer_api.perPlan.business).toMatchObject({ quantity: 100_000 });
    expect(ADD_ONS.developer_api.perPlan.enterprise).toMatchObject({ quantity: 1_000_000 });
    expect(ADD_ONS.wearables.perPlan.enterprise).toMatchObject({ kind: "included", quantity: 100 });
  });
});

describe("add-on prices by plan (table 2.4)", () => {
  // AED a month per plan ("incl" included, "—" not sold, "contract"), USD of the lowest price,
  // minimum plan, setup AED.
  type Cell = number | "incl" | "—" | "contract";
  const rows: readonly [
    AddOnId,
    Cell,
    Cell,
    Cell,
    Cell,
    number | null,
    AcademyPlanId | null,
    number | null,
  ][] = [
    ["own_domain", 2_900, 2_900, "incl", "incl", 900, "starter", null],
    ["white_label", "—", 29_900, "incl", "incl", 8_400, "pro", null],
    ["email_sender", 14_900, 14_900, "incl", "incl", 4_200, "starter", null],
    ["whatsapp_number", 14_900, 9_900, "incl", "incl", 2_800, "starter", 39_900],
    ["payroll", 7_900, 5_900, "incl", "incl", 1_700, "starter", null],
    ["live_streaming", "—", 24_900, 19_900, "incl", 5_600, "pro", null],
    ["developer_api", "—", "—", "incl", "incl", null, "business", null],
    ["branded_app", "—", "—", 74_900, 54_900, 15_400, "business", 290_000],
    ["ads_connector", "—", 19_900, 16_900, "incl", 4_800, "pro", null],
    ["extra_academy", "—", 34_900, 32_900, "contract", 9_300, "pro", null],
    ["extra_branch", 9_900, 9_900, 7_900, "incl", 2_300, "starter", null],
    ["extra_staff_login", 1_500, 1_200, "incl", "incl", 400, "starter", null],
    ["premium_support", 44_900, 44_900, 41_900, "incl", 11_800, "starter", null],
    ["guided_onboarding", 190_000, 290_000, 290_000, "incl", 53_300, "starter", null],
  ];

  it.each(rows)("%s: %s / %s / %s / %s", (id, s, p, b, e, usdLowest, minimumPlan, setup) => {
    const a = ADD_ONS[id];
    expect(a.minimumPlan).toBe(minimumPlan);
    const cells = [s, p, b, e];
    const wanted = cells.map((want) => {
      if (want === "incl") return { kind: "included" };
      if (want === "—") return { kind: "not_sold" };
      if (want === "contract") return { kind: "contract" };
      return {
        kind: "price",
        amount: { AED: want, SAR: want },
        ...(setup === null ? {} : { setup: { AED: setup, SAR: setup } }),
      };
    });
    expect(PLANS.map((plan) => a.perPlan[plan])).toMatchObject(wanted);
    const usd = PLANS.map((plan) => a.perPlan[plan])
      .filter((on) => on.kind === "price")
      .map((on) => (on.kind === "price" ? on.amount.USD : 0));
    expect(usdLowest === null ? null : Math.min(...usd)).toBe(usdLowest);
  });

  it("per-unit and per-check prices: payroll +9 / 9 / 7 / 5, wearables 6 / 5 / 4 / 3, checks 5 and 235", () => {
    const perUnit = (id: AddOnId, plan: AcademyPlanId) => {
      const on = ADD_ONS[id].perPlan[plan];
      return on.kind === "price" || on.kind === "included" ? on.perUnit?.AED : undefined;
    };
    expect(PLANS.map((p) => perUnit("payroll", p))).toEqual([900, 900, 700, 500]);
    expect(PLANS.map((p) => perUnit("wearables", p))).toEqual([600, 500, 400, 300]);
    expect(PLANS.map((p) => perUnit("identity_checks", p))).toEqual([500, 500, 500, 500]);
    expect(PLANS.map((p) => perUnit("background_checks", p))).toEqual([
      23_500, 23_500, 23_500, 23_500,
    ]);
    expect(ADD_ONS.payroll.perPlan.starter).toMatchObject({ includedUnits: 5 });
  });

  it("live streaming carries 500 stored / 10,000 delivered minutes and needs the DPIA (D15, D25)", () => {
    expect(ADD_ONS.live_streaming.includedUnits).toEqual({
      "stream.minutes_stored": 500,
      "stream.minutes_delivered": 10_000,
    });
    expect(ADD_ONS.live_streaming.needsDpia).toBe(true);
  });

  it("the branded app is billed yearly; sender IDs are Live at price on request (D4, D14)", () => {
    expect(ADD_ONS.branded_app.billing).toBe("year");
    expect(ADD_ONS.sms_sender_ae.launchState).toBe("live");
    expect(ADD_ONS.sms_sender_sa.launchState).toBe("live");
    // CTO 28 Nov: the Ads connector is off sale until it connects something.
    expect(ADD_ONS.ads_connector.launchState).toBe("soon");
  });

  it("every amount is a non-negative integer in every currency", () => {
    const amounts = ADD_ON_IDS.flatMap((id) =>
      Object.values(ADD_ONS[id].perPlan).flatMap((on) =>
        on.kind === "price"
          ? CATALOGUE_CURRENCIES.flatMap((c) => [on.amount[c], on.setup?.[c] ?? 0])
          : [],
      ),
    );
    expect(amounts.length).toBeGreaterThan(0);
    expect(amounts.filter((n) => !Number.isInteger(n) || n < 0)).toEqual([]);
  });
});

describe("usage prices (table 2.2, D3, D5, D6, D9, D10)", () => {
  it.each([
    ["ai.credits", 1, 10, 11, 3],
    ["storage.gb_month", 1, 60, 64, 17],
    ["video.footage_minutes", 60, 2_900, 3_050, 814],
    ["sms.segments.ae", 1, 82, 87, 23],
    ["sms.segments.sa", 1, 135, 145, 38],
    ["whatsapp.utility.ae", 1, 12, 13, 4],
    ["whatsapp.utility.sa", 1, 8, 9, 3],
    ["whatsapp.service.ae", 1, 12, 13, 4],
    ["whatsapp.authentication.sa", 1, 8, 9, 3],
    ["whatsapp.marketing", 1, 40, 43, 12],
    ["email.bulk", 1_000, 650, 684, 183],
    ["stream.minutes_delivered", 1_000, 700, 737, 197],
    ["stream.minutes_stored", 1_000, 3_500, 3_681, 982],
    ["api.requests", 10_000, 500, 526, 141],
    ["checks.identity", 1, 500, 526, 141],
    ["checks.background", 1, 23_500, 23_500, 6_600],
  ] as const)("%s: per %i units AED %i, SAR %i, USD %i", (key, per, aed, sar, usd) => {
    expect(METERS[key].per).toBe(per);
    expect(METERS[key].overage).toEqual({ AED: aed, SAR: sar, USD: usd });
  });

  it("names the background-check exception, frees required identity checks, weights KSA SMS 1.65", () => {
    expect(METERS["checks.background"].exception?.name).toBe("Background checks at cost");
    expect(METERS["checks.identity"].freeWhenRequired).toBe(true);
    expect(METERS["sms.segments.sa"].weightPermille).toBe(1_650);
    expect(METERS["whatsapp.marketing"].allowance).toBeNull();
    expect(METERS["video.footage_minutes"].rounding).toBe("ceil_minute_min10");
    expect(METERS["storage.gb_month"].stripe.formula).toBe("last");
    expect(METERS["athletes.active"].aggregation).toBe("peak");
  });
});

describe("packs (§2.3, D5, D6)", () => {
  it.each([
    ["sms_ae_500", 500, { AED: 35_900, USD: 10_100 }],
    ["sms_ae_2000", 2_000, { AED: 137_900, USD: 38_700 }],
    ["sms_sa_500", 500, { SAR: 59_900, USD: 16_500 }],
    ["sms_sa_2000", 2_000, { SAR: 239_900, USD: 65_900 }],
    ["whatsapp_2000", 2_000, { AED: 21_900, SAR: 21_900, USD: 6_200 }],
    ["whatsapp_10000", 10_000, { AED: 99_900, SAR: 99_900, USD: 28_100 }],
    ["stream_delivered_10000", 10_000, { AED: 6_500, SAR: 6_500, USD: 1_900 }],
    ["storage_50", 50, { AED: 2_900, SAR: 2_900, USD: 900 }],
    ["storage_250", 250, { AED: 12_900, SAR: 12_900, USD: 3_700 }],
    ["storage_1tb", 1_024, { AED: 49_900, SAR: 49_900, USD: 14_000 }],
  ] as const)("%s: %i units at %j", (id, units, prices) => {
    expect(PACKS[id].units).toBe(units);
    expect(PACKS[id].prices).toEqual(prices);
  });

  it("AI and video packs: Sidekick 49 / 169 / 699 (USD 14 / 48 / 197), one 10-hour video pack at 269", () => {
    expect(Object.values(SIDEKICK_PACKS).map((p) => [p.credits, p.prices])).toEqual([
      [500, { AED: 4_900, SAR: 4_900, USD: 1_400 }],
      [2_000, { AED: 16_900, SAR: 16_900, USD: 4_800 }],
      [10_000, { AED: 69_900, SAR: 69_900, USD: 19_700 }],
    ]);
    expect(Object.values(VIDEO_PACKS)).toEqual([
      {
        id: "video_10h",
        footageHours: 10,
        videos: 5,
        prices: { AED: 26_900, SAR: 26_900, USD: 7_600 },
      },
    ]);
  });
});

describe("governance (§4.1, D7)", () => {
  it("the catalogue passes G2, G3 and G4, and agrees with ACADEMY_PLANS", () => {
    expect(catalogueProblems()).toEqual([]);
  });

  it("G4: athlete overage reaches the next plan's price at 119 / 535 / 1,887 athletes", () => {
    expect(ACADEMY_PLAN_IDS.map(athleteCrossover)).toEqual([119, 535, 1_887, null]);
  });

  it("G7: the Pay-fee break-even is AED 40,000 / 260,000 / 880,000 of card payments a month", () => {
    expect(ACADEMY_PLAN_IDS.map(payFeeBreakEvenMinor)).toEqual([
      4_000_000,
      26_000_000,
      88_000_000,
      null,
    ]);
  });
});

/** The worked bills of §3.3, rated by `rateMonth` and capped by `cappedMonth` (G6). */
describe("worked bills (§3.3)", () => {
  const usage = (u: Partial<MonthUsage>): MonthUsage => ({
    athletesPeak: 0,
    academies: 1,
    branches: 1,
    staffLogins: 1,
    addOns: [],
    meters: {},
    ...u,
  });
  const A = usage({ athletesPeak: 50, staffLogins: 4, addOns: [{ id: "own_domain" }] });
  const A2 = usage({
    athletesPeak: 50,
    branches: 2,
    staffLogins: 4,
    addOns: [{ id: "own_domain" }, { id: "whatsapp_number" }, { id: "email_sender" }],
  });
  const B = usage({
    athletesPeak: 150,
    branches: 2,
    staffLogins: 10,
    addOns: [{ id: "own_domain" }, { id: "whatsapp_number" }, { id: "payroll", units: 8 }],
    meters: {
      "ai.credits": 800,
      "video.footage_minutes": 240,
      "storage.gb_month": 50,
      "sms.segments.ae": 60,
      "whatsapp.utility.ae": 900,
      "email.bulk": 4_000,
    },
  });
  const C = usage({
    athletesPeak: 400,
    branches: 3,
    staffLogins: 25,
    addOns: [
      { id: "white_label" },
      { id: "email_sender" },
      { id: "live_streaming" },
      { id: "payroll", units: 20 },
    ],
    meters: {
      "ai.credits": 2_500,
      "video.footage_minutes": 600,
      "storage.gb_month": 150,
      "sms.segments.ae": 120,
      "whatsapp.utility.ae": 1_500,
      "email.bulk": 8_000,
      "stream.minutes_delivered": 8_000,
      "stream.minutes_stored": 400,
    },
  });
  const D = usage({
    athletesPeak: 1_000,
    academies: 2,
    branches: 6,
    staffLogins: 60,
    addOns: [
      { id: "white_label" },
      { id: "email_sender" },
      { id: "live_streaming" },
      { id: "premium_support" },
      { id: "whatsapp_number" },
      { id: "payroll", units: 50 },
      { id: "wearables", units: 60 },
    ],
    meters: {
      "ai.credits": 8_000,
      "video.footage_minutes": 1_800,
      "storage.gb_month": 600,
      "sms.segments.ae": 400,
      "whatsapp.utility.ae": 4_000,
      "email.bulk": 40_000,
      "stream.minutes_delivered": 25_000,
      "stream.minutes_stored": 800,
    },
  });

  it.each([
    ["A", A, "starter", 27_800, 27_800],
    ["A", A, "pro", 47_800, 47_800],
    ["A", A, "business", 109_900, 109_900],
    ["A2", A2, "starter", 67_500, 67_500],
    ["A2", A2, "pro", 72_600, 72_600],
    ["B", B, "starter", 122_720, 71_370],
    ["B", B, "pro", 71_370, 71_370],
    ["B", B, "business", 109_900, 109_900],
    ["C", C, "pro", 249_090, 150_190],
    ["C", C, "business", 150_190, 150_190],
    ["C", C, "enterprise", 329_900, 329_900],
    ["D", D, "pro", 812_800, 506_400],
    ["D", D, "business", 506_400, 506_400],
    ["D", D, "enterprise", 420_950, 420_950],
  ] as const)("bill %s on %s: %i before the cap, %i after", (_, u, plan, before, after) => {
    const bill = cappedMonth(plan, u);
    expect(bill.unavailable).toEqual([]);
    expect(bill.uncappedMinor).toBe(before);
    expect(bill.totalMinor).toBe(after);
  });

  it("bill B on Starter itemises the pack's lines, then the best-price adjustment", () => {
    const lines = Object.fromEntries(
      cappedMonth("starter", B).lines.map((l) => [l.key, l.amountMinor]),
    );
    expect(lines).toEqual({
      plan: 24_900,
      athletes: 29_400,
      "add_on:extra_branch": 9_900,
      "add_on:extra_staff_login": 7_500,
      "add_on:own_domain": 2_900,
      "add_on:whatsapp_number": 14_900,
      "add_on:payroll": 10_600,
      "meter:ai.credits": 3_000,
      "meter:storage.gb_month": 1_800,
      "meter:video.footage_minutes": 5_800,
      "meter:sms.segments.ae": 2_870,
      "meter:whatsapp.utility.ae": 7_200,
      "meter:email.bulk": 1_950,
      best_price_adjustment: 71_370 - 122_720,
    });
  });

  it("bill D on Business flags Ops that Enterprise bills less (4,209.50), and never caps", () => {
    const bill = cappedMonth("business", D);
    expect(bill.opsFlag).toEqual({ cheaperPlan: "enterprise", totalMinor: 420_950 });
    expect(bill.totalMinor).toBe(506_400);
  });

  it("D2 (lean, 1,000 athletes): Business 1,525 stays the right plan", () => {
    const lean = usage({ athletesPeak: 1_000, branches: 4, staffLogins: 30 });
    expect(cappedMonth("business", lean)).toMatchObject({ totalMinor: 152_500, opsFlag: null });
  });

  it("an add-on below its minimum plan, or a second academy on Starter, is unavailable there", () => {
    expect(rateMonth("starter", usage({ addOns: [{ id: "white_label" }] })).unavailable).toEqual([
      "add_on:white_label",
    ]);
    expect(rateMonth("starter", usage({ academies: 2 })).unavailable).toEqual([
      "add_on:extra_academy",
    ]);
  });

  it("KSA SMS segments count 1.65 in the shared allowance, then bill at the KSA price", () => {
    // Starter: 25 segments. 10 UAE leave 15, which cover floor(15 / 1.65) = 9 KSA segments.
    const bill = rateMonth(
      "starter",
      usage({ meters: { "sms.segments.ae": 10, "sms.segments.sa": 12 } }),
    );
    expect(bill.lines.find((l) => l.key === "meter:sms.segments.sa")?.amountMinor).toBe(3 * 135);
    expect(bill.lines.find((l) => l.key === "meter:sms.segments.ae")).toBeUndefined();
  });

  it("rates in SAR and USD from the same table", () => {
    expect(rateMonth("starter", A, "SAR").totalMinor).toBe(27_800);
    expect(rateMonth("starter", A, "USD").totalMinor).toBe(7_000 + 900);
  });
});

describe("Enterprise terms and Stripe (D8, D19, D20, D21)", () => {
  it("onboarding is clawed back pro rata inside the 12-month term", () => {
    expect(onboardingClawbackMinor(0)).toBe(290_000);
    expect(onboardingClawbackMinor(3)).toBe(217_500);
    expect(onboardingClawbackMinor(12)).toBe(0);
    expect(onboardingClawbackMinor(20)).toBe(0);
  });

  it("a monthly subscription without a trial renews on the 1st, 00:00 UTC", () => {
    expect(billingCycleAnchor(new Date("2026-11-15T21:30:00+04:00")).toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
    expect(billingCycleAnchor(new Date("2026-12-31T23:59:59Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });

  it("lookup keys follow ax_{kind}_{id}_{plan}_{interval}_v{version}_{currency}", () => {
    expect(
      catalogueLookupKey({
        kind: "addon",
        id: "white_label",
        plan: "pro",
        interval: "month",
        currency: "AED",
      }),
    ).toBe("ax_addon_white_label_pro_month_v1_aed");
    expect(
      catalogueLookupKey({
        kind: "meter",
        id: "ai.credits",
        plan: "all",
        interval: "month",
        currency: "USD",
      }),
    ).toBe("ax_meter_ai_credits_all_month_v1_usd");
  });

  it("lists one Stripe object per meter, metered price, add-on price, setup fee and pack — unique keys", () => {
    const objects = stripeCatalogueObjects();
    const keys = objects.map((o) => o.lookupKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(objects.filter((o) => o.object === "meter")).toHaveLength(Object.keys(METERS).length);
    // Yearly flat add-ons charge 10 months (D20); the branded app 12 × its monthly price.
    const find = (k: string) => objects.find((o) => o.lookupKey === k)?.unitAmountMinor;
    expect(find("ax_addon_white_label_pro_year_v1_aed")).toBe(299_000);
    expect(find("ax_addon_branded_app_business_year_v1_aed")).toBe(898_800);
    expect(find("ax_addon_branded_app_business_month_v1_aed")).toBeUndefined();
    expect(find("ax_setup_whatsapp_number_pro_once_v1_usd")).toBe(11_200);
    expect(find("ax_meter_athletes_active_enterprise_month_v1_aed")).toBe(125);
    expect(find("ax_meter_payroll_employees_business_month_v1_aed")).toBe(700);
    expect(find("ax_pack_storage_1tb_all_month_v1_aed")).toBe(49_900);
    expect(keys.some((k) => k.includes("sms_sender"))).toBe(false);
    // Every price is a whole number of minor units.
    expect(
      objects.filter((o) => o.object === "price" && !Number.isInteger(o.unitAmountMinor)),
    ).toEqual([]);
  });
});

describe("the founding offer is 12 months free on Pro (ACA-2135), the list price after", () => {
  it("sets no paid price: Pro is charged at list in every market, after the free months", () => {
    const offer = foundingOffer("founding_2026");
    expect(offer).toMatchObject({
      plan: "pro",
      monthlyPriceMinor: 0,
      lockMonths: 12,
      maxGrants: 10,
    });
    expect(offeredPeriodMinor(offer, "pro", "month", { book: "high", currency: "AED" })).toBeNull();
    expect(offeredPeriodMinor(offer, "pro", "year", { book: "high", currency: "USD" })).toBeNull();
    expect(
      offeredPeriodMinor(offer, "business", "month", { book: "high", currency: "AED" }),
    ).toBeNull();
  });
});

describe("fix round (review 2026-11-14)", () => {
  it("organization seats are priced in the academy's currency, not AED digits (L4)", () => {
    expect(seatMonthlyMinor("pro", "academy", "AED")).toBe(34_900);
    expect(seatMonthlyMinor("pro", "academy", "usd")).toBe(9_800);
    expect(seatMonthlyMinor("business", "branch", "USD")).toBe(2_300);
    expect(seatMonthlyMinor("business", "branch", "QAR")).toBe(7_900);
    expect(seatMonthlyMinor("pro", "branch", "KWD")).toBeNull();
    expect(seatMonthlyMinor("starter", "academy", "AED")).toBeNull();
  });

  it("anchors renewals on the 1st at 00:00:00 UTC through Stripe's anchor config (M3)", () => {
    expect(BILLING_CYCLE_ANCHOR_CONFIG).toEqual({ day_of_month: 1, hour: 0, minute: 0, second: 0 });
  });
});

describe("launch state: every add-on is Live (owner, 2026-11-16; ACA-1542) unless named Coming", () => {
  /** An add-on that is not Live, with the reason. Add one here, or it fails. */
  const COMING_ADD_ONS: Readonly<Record<string, string>> = {
    ads_connector:
      "CTO 28 Nov: off sale until it connects something (ACA-1416 runs on local fakes until its DPIA is signed)",
    shop: "ACA-3030: AED 99 a month on every plan, owner-approved 2 Dec; off sale (money off) until a later change makes it live",
    showcase:
      "ACA-3030: AED 79 a month on every plan, owner-approved 2 Dec; off sale (money off) until a later change makes it live",
    operations:
      "ACA-3030: Workforce at AED 149 a month from Pro, owner-approved 2 Dec; off sale (money off) until a later change makes it live",
    video_analysis:
      "ACA-3030: sold only as credit packs (billing.packs.video, off everywhere) until the video runner is real; no monthly fee",
  };

  it("ACA-3030: the owner-approved add-on amounts (integer minor units, AED; 2 Dec 2026)", () => {
    const flat = (
      id: "shop" | "showcase" | "operations",
      plans: readonly AcademyPlanId[],
      aed: number,
      usd: number,
    ) => {
      for (const p of ACADEMY_PLAN_IDS) {
        const on = ADD_ONS[id].perPlan[p];
        if (!plans.includes(p)) expect(on.kind).toBe("not_sold");
        else {
          expect(on.kind).toBe("price");
          if (on.kind === "price")
            expect(on.amount).toEqual({ AED: aed * 100, SAR: aed * 100, USD: usd });
        }
      }
    };
    flat("shop", ["starter", "pro", "business", "enterprise"], 99, 2_800);
    flat("showcase", ["starter", "pro", "business", "enterprise"], 79, 2_300);
    flat("operations", ["pro", "business", "enterprise"], 149, 4_200);
    expect(ADD_ONS.shop.minimumPlan).toBe("starter");
    expect(ADD_ONS.showcase.minimumPlan).toBe("starter");
    expect(ADD_ONS.operations.minimumPlan).toBe("pro");
    // Video analysis: credit packs only, a zero monthly amount (no invented price).
    expect(ADD_ONS.video_analysis.billing).toBe("per_event");
    for (const p of ACADEMY_PLAN_IDS) {
      const on = ADD_ONS.video_analysis.perPlan[p];
      expect(on.kind === "price" && Object.values(on.amount).every((n) => n === 0)).toBe(true);
    }
    // Money stays off: every one of the four is Coming (not sold).
    for (const id of ["shop", "showcase", "operations", "video_analysis"] as const)
      expect(ADD_ONS[id].launchState).toBe("soon");
  });

  it("no add-on is left Coming unless the plan says so", () => {
    const notLive = ADD_ON_IDS.filter((id) => ADD_ONS[id].launchState !== "live");
    expect(notLive.filter((id) => !(id in COMING_ADD_ONS))).toEqual([]);
    expect(notLive.length).toBe(Object.keys(COMING_ADD_ONS).length);
  });

  it("no add-on is unlisted, and the SMS sender IDs carry no invented price (D4: price on request)", () => {
    expect(ADD_ON_IDS.filter((id) => ADD_ONS[id].launchState === "unlisted")).toEqual([]);
    for (const id of ["sms_sender_ae", "sms_sender_sa"] as const)
      expect(Object.values(ADD_ONS[id].perPlan).every((on) => on.kind === "contract")).toBe(true);
  });

  it("the Planner is included at no extra charge on every plan from Starter up, with no price (ACA-1334)", () => {
    const planner = ADD_ONS.planner;
    expect(planner.launchState).toBe("live");
    expect(planner.minimumPlan).toBe("starter");
    expect(planner.rule).toBeNull();
    for (const p of PLANS) {
      // `included` with no quantity and no per-unit amount: nothing to charge on any plan.
      expect(planner.perPlan[p], p).toEqual({ kind: "included" });
      expect(includedAddOns(p), p).toContain("planner");
    }
    // No Stripe price or meter exists for it, so nothing can bill it, and the governance rules pass.
    expect(stripeCatalogueObjects().some((o) => o.lookupKey.includes("_planner_"))).toBe(false);
    expect(catalogueProblems()).toEqual([]);
  });

  it("the priced add-ons are Live, except the ones named Coming above", () => {
    const priced = ADD_ON_IDS.filter((id) =>
      Object.values(ADD_ONS[id].perPlan).some((on) => on.kind === "price"),
    );
    expect(priced.length).toBeGreaterThan(0);
    expect(
      priced.filter((id) => ADD_ONS[id].launchState !== "live" && !(id in COMING_ADD_ONS)),
    ).toEqual([]);
    for (const id of Object.keys(COMING_ADD_ONS))
      expect(ADD_ON_IDS.find((x) => x === id && ADD_ONS[x].launchState === "soon")).toBe(id);
  });
});
