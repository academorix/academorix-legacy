import { describe, expect, it } from "vitest";

import { ACADEMY_PLANS } from "../../billing/academy-plans";
import {
  addOnMonthlyMinor,
  includedFromPlan,
  minimumPlanFindings,
  STACKING_EXCEPTION_MAX_DAYS,
  stackingExceptionDaysOk,
  stackingOffer,
  stackingOffers,
} from "../add-on-stacking";
import { ADD_ONS, type AddOnId } from "../../billing/pricing-catalogue";

const AED = {
  starter: ACADEMY_PLANS.starter.monthlyPriceMinor,
  pro: ACADEMY_PLANS.pro.monthlyPriceMinor,
  business: ACADEMY_PLANS.business.monthlyPriceMinor,
  enterprise: ACADEMY_PLANS.enterprise.monthlyPriceMinor,
};

describe("includedFromPlan", () => {
  it("names the cheapest plan that includes an add-on", () => {
    expect(includedFromPlan("white_label")).toBe("business");
    expect(includedFromPlan("live_streaming")).toBe("enterprise");
    expect(includedFromPlan("basic_look")).toBe("starter");
    expect(includedFromPlan("branded_app")).toBeNull();
  });
});

describe("addOnMonthlyMinor", () => {
  it("prices a flat monthly add-on and nothing else", () => {
    expect(addOnMonthlyMinor("white_label", "pro", "AED")).toBe(29_900);
    expect(addOnMonthlyMinor("white_label", "business", "AED")).toBeNull(); // included
    expect(addOnMonthlyMinor("white_label", "starter", "AED")).toBeNull(); // not sold
    expect(addOnMonthlyMinor("guided_onboarding", "pro", "AED")).toBeNull(); // one-off
    expect(addOnMonthlyMinor("identity_checks", "pro", "AED")).toBeNull(); // per event
    expect(addOnMonthlyMinor("extra_academy", "enterprise", "AED")).toBeNull(); // contract
    expect(addOnMonthlyMinor("branded_app", "business", "AED")).toBe(74_900); // billed yearly
    expect(addOnMonthlyMinor("own_domain", "pro", "USD")).toBe(900);
  });
});

describe("stackingOffers", () => {
  const onPro = (addOns: AddOnId[]) =>
    stackingOffers({ plan: "pro", addOns, currency: "AED", planMonthlyMinor: AED });

  it("compares the add-ons a higher plan includes with how much more it costs", () => {
    const [business, enterprise] = onPro(["white_label", "email_sender", "live_streaming"]);
    expect(business).toEqual({
      plan: "business",
      addOns: ["white_label", "email_sender"],
      stackedMonthlyMinor: 29_900 + 14_900,
      gapMonthlyMinor: AED.business - AED.pro,
      planMonthlyMinor: AED.business,
      passesGap: false,
      currency: "AED",
    });
    expect(enterprise?.plan).toBe("enterprise");
    expect(enterprise?.addOns).toEqual(["white_label", "email_sender", "live_streaming"]);
  });

  it("says the upgrade is the better deal once the add-ons cost at least the step up", () => {
    const cheap = { ...AED, business: AED.pro + 40_000 };
    const [o] = stackingOffers({
      plan: "pro",
      addOns: ["white_label", "email_sender"],
      currency: "AED",
      planMonthlyMinor: cheap,
    });
    expect(o?.passesGap).toBe(true);
    expect(o?.gapMonthlyMinor).toBe(40_000);
  });

  it("ignores unknown ids, repeats, included and non-monthly add-ons", () => {
    const offers = stackingOffers({
      plan: "business",
      addOns: ["white_label", "nope", "live_streaming", "live_streaming", "guided_onboarding"],
      currency: "AED",
      planMonthlyMinor: AED,
    });
    expect(offers).toHaveLength(1);
    expect(offers[0]?.addOns).toEqual(["live_streaming"]);
    expect(offers[0]?.stackedMonthlyMinor).toBe(19_900);
  });

  it("offers only the target plans, and nothing without prices", () => {
    expect(
      stackingOffers({
        plan: "pro",
        addOns: ["live_streaming"],
        currency: "AED",
        planMonthlyMinor: AED,
        targets: ["starter", "pro", "business"],
      }),
    ).toEqual([]);
    expect(
      stackingOffers({
        plan: "pro",
        addOns: ["white_label"],
        currency: "AED",
        planMonthlyMinor: { business: AED.business },
      }),
    ).toEqual([]);
    expect(onPro([])).toEqual([]);
  });
});

describe("stackingOffer", () => {
  it("prefers the cheapest plan that passes the gap, else the cheapest that includes any", () => {
    const input = {
      plan: "pro" as const,
      addOns: ["white_label", "live_streaming"],
      currency: "AED" as const,
      planMonthlyMinor: AED,
    };
    expect(stackingOffer(input)?.plan).toBe("business");
    expect(stackingOffer(input)?.passesGap).toBe(false);
    const passing = stackingOffer({
      ...input,
      planMonthlyMinor: { ...AED, enterprise: AED.pro + 10_000 },
    });
    expect(passing?.plan).toBe("enterprise");
    expect(passing?.passesGap).toBe(true);
    expect(stackingOffer({ ...input, addOns: [] })).toBeNull();
  });
});

describe("minimumPlanFindings", () => {
  it("lists gated add-ons whose minimum plan is not one step below the including plan", () => {
    expect(minimumPlanFindings()).toEqual([
      {
        addOn: "live_streaming",
        minimumPlan: "pro",
        includedFrom: "enterprise",
        kind: "below_step",
      },
      {
        addOn: "developer_api",
        minimumPlan: "business",
        includedFrom: "business",
        kind: "not_before",
      },
      {
        addOn: "ads_connector",
        minimumPlan: "pro",
        includedFrom: "enterprise",
        kind: "below_step",
      },
    ]);
  });

  it("passes white label (from Pro, included on Business) and add-ons sold on every plan", () => {
    const ids = minimumPlanFindings().map((f) => f.addOn);
    expect(ids).not.toContain("white_label");
    expect(ids).not.toContain("own_domain");
  });

  it("reads the catalogue it is given", () => {
    const fixed = {
      ...ADD_ONS,
      developer_api: {
        ...ADD_ONS.developer_api,
        minimumPlan: "pro" as const,
        perPlan: { ...ADD_ONS.developer_api.perPlan, pro: ADD_ONS.white_label.perPlan.pro },
      },
    };
    expect(minimumPlanFindings(fixed).map((f) => f.addOn)).not.toContain("developer_api");
  });
});

describe("stackingExceptionDaysOk (ACA-2492)", () => {
  it("takes a whole number of days from 1 to a year", () => {
    expect(STACKING_EXCEPTION_MAX_DAYS).toBe(365);
    for (const d of [1, 30, 90, 365]) expect(stackingExceptionDaysOk(d)).toBe(true);
  });

  it("refuses zero, negatives, fractions, more than a year and anything not a number", () => {
    for (const d of [0, -1, 1.5, 366, Number.NaN, Number.POSITIVE_INFINITY, "30", null, undefined])
      expect(stackingExceptionDaysOk(d)).toBe(false);
  });
});
