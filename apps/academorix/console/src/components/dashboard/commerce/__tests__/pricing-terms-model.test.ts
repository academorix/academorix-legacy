import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  badPolicyNumbers,
  firstCyclePreview,
  hiddenForMode,
  numberInRange,
  planTermsProblem,
  policyVersionOn,
  sentTermsFor,
  versionInEffectOn,
} from "../pricing-terms-model";

const v = (
  from: string,
  price: number,
  until: string | null = null,
  archivedAt: string | null = null,
) => ({
  priceMinor: price,
  currency: "AED",
  effectiveFrom: from,
  effectiveUntil: until,
  archivedAt,
});

describe("sentTermsFor", () => {
  const values = { sessionsPerCycle: 8, reserveOnBooking: true, credits: 10, validityDays: null };
  it("a fixed-cycle plan sends its sessions per cycle and clears the weekly fields", () => {
    assert.deepEqual(
      sentTermsFor("plan", { sessionsPerWeek: 2, allowedDays: [1, 3], carryoverMax: 2 }, values),
      {
        sessionsPerWeek: null,
        allowedDays: [],
        carryoverMax: 2,
        allowanceMode: "fixed_cycle",
        sessionsPerCycle: 8,
        cycleAnchor: "calendar_month",
        graceDays: 0,
        reserveOnBooking: true,
      },
    );
  });
  it("a weekly plan sends sessions a week and its days, never a cycle count", () => {
    assert.deepEqual(
      sentTermsFor(
        "plan",
        { allowanceMode: "fixed_cycle", sessionsPerCycle: 8, graceDays: 3 },
        {
          ...values,
          allowanceMode: "weekly_frequency",
          sessionsPerWeek: 2,
          allowedDays: [3, 1, 3],
          cycleAnchor: "subscription_start",
        },
      ),
      {
        allowanceMode: "weekly_frequency",
        sessionsPerCycle: null,
        sessionsPerWeek: 2,
        allowedDays: [1, 3],
        cycleAnchor: "subscription_start",
        graceDays: 3,
        reserveOnBooking: true,
      },
    );
  });
  it("keeps the current version's mode when the form does not name one", () => {
    const sent = sentTermsFor(
      "plan",
      { allowanceMode: "weekly_frequency", sessionsPerWeek: 3 },
      { ...values, sessionsPerCycle: null },
    );
    assert.equal(sent?.allowanceMode, "weekly_frequency");
    assert.equal(sent?.sessionsPerWeek, 3);
    assert.equal(sent?.sessionsPerCycle, null);
  });
  it("a blank grace is none", () => {
    assert.equal(
      sentTermsFor("plan", { graceDays: 5 }, { ...values, graceDays: null })?.graceDays,
      0,
    );
  });
  it("a pack sends credits and a validity only when typed", () => {
    assert.deepEqual(sentTermsFor("pack", null, values), { credits: 10 });
    assert.deepEqual(sentTermsFor("pack", null, { ...values, validityDays: 90 }), {
      credits: 10,
      validityDays: 90,
    });
  });
  it("pay as you go sends none", () => assert.equal(sentTermsFor("payg", null, values), null));
});

describe("allowance mode fields", () => {
  it("hides the other mode's fields only", () => {
    assert.equal(hiddenForMode("sessionsPerCycle", "weekly_frequency"), true);
    assert.equal(hiddenForMode("sessionsPerWeek", "fixed_cycle"), true);
    assert.equal(hiddenForMode("allowedDays", "fixed_cycle"), true);
    assert.equal(hiddenForMode("sessionsPerWeek", "weekly_frequency"), false);
    assert.equal(hiddenForMode("graceDays", "fixed_cycle"), false);
    assert.equal(hiddenForMode("cycleAnchor", "weekly_frequency"), false);
  });
});

describe("planTermsProblem", () => {
  it("passes complete terms of either mode", () => {
    assert.equal(planTermsProblem({ allowanceMode: "fixed_cycle", sessionsPerCycle: 8 }), null);
    assert.equal(
      planTermsProblem({ allowanceMode: "weekly_frequency", sessionsPerWeek: 2, allowedDays: [1] }),
      null,
    );
  });
  it("names the chosen mode's missing field with offerTerms' message", () => {
    assert.deepEqual(planTermsProblem({ allowanceMode: "fixed_cycle", sessionsPerCycle: null }), {
      field: "sessionsPerCycle",
      message: "sessionsPerCycle is required (≥ 1) for fixed_cycle",
    });
    assert.equal(
      planTermsProblem({ allowanceMode: "weekly_frequency", sessionsPerWeek: null })?.field,
      "sessionsPerWeek",
    );
    assert.equal(
      planTermsProblem({ allowanceMode: "fixed_cycle", sessionsPerCycle: 4, graceDays: 1.5 })
        ?.field,
      "graceDays",
    );
  });
});

describe("firstCyclePreview", () => {
  it("a calendar-month plan joined mid-month has a partial first period", () => {
    assert.deepEqual(
      firstCyclePreview({
        startsOn: "2026-12-10",
        anchor: "calendar_month",
        months: 1,
        prorateFirstPeriod: true,
      }),
      {
        cycleStart: "2026-12-01",
        partial: true,
        prorated: true,
        periodEnd: "2026-12-31",
        nextBillOn: "2027-01-01",
        days: 22,
        ofDays: 31,
      },
    );
  });
  it("charges the whole first cycle when the academy does not prorate", () => {
    const p = firstCyclePreview({
      startsOn: "2026-12-10",
      anchor: "calendar_month",
      months: 3,
      prorateFirstPeriod: false,
    });
    assert.equal(p?.partial, true);
    assert.equal(p?.prorated, false);
    assert.equal(p?.nextBillOn, "2027-03-01");
  });
  it("a subscription-start plan rolls from the join day", () => {
    const p = firstCyclePreview({
      startsOn: "2026-12-10",
      anchor: "subscription_start",
      months: null,
      prorateFirstPeriod: true,
    });
    assert.deepEqual(p, {
      cycleStart: "2026-12-10",
      partial: false,
      prorated: false,
      periodEnd: null,
      nextBillOn: null,
      days: null,
      ofDays: null,
    });
  });
  it("is null without a date", () => {
    assert.equal(
      firstCyclePreview({
        startsOn: "",
        anchor: "calendar_month",
        months: 1,
        prorateFirstPeriod: true,
      }),
      null,
    );
  });
});

describe("policyVersionOn", () => {
  const p = (version: number, from: string, until: string | null = null, archivedAt?: string) => ({
    version,
    effectiveFrom: from,
    effectiveUntil: until,
    archivedAt: archivedAt ?? null,
  });
  it("is the newest version started on the day, the higher one on a tie", () => {
    const versions = [
      p(1, "2026-01-01"),
      p(2, "2026-12-01"),
      p(3, "2026-12-01"),
      p(4, "2027-02-01"),
    ];
    assert.equal(policyVersionOn(versions, "2026-12-15")?.version, 3);
    assert.equal(policyVersionOn(versions, "2026-11-30")?.version, 1);
  });
  it("skips archived and ended versions", () => {
    assert.equal(policyVersionOn([p(1, "2026-01-01", null, "x")], "2026-12-15"), null);
    assert.equal(policyVersionOn([p(1, "2026-01-01", "2026-06-01")], "2026-12-15"), null);
  });
});

describe("versionInEffectOn", () => {
  const cur = v("2026-01-01", 100);
  const next = v("2026-12-01", 150);
  it("is today's version before a scheduled one starts", () => {
    assert.equal(versionInEffectOn(cur, [next], "2026-11-20")?.priceMinor, 100);
  });
  it("is the scheduled version once it has started", () => {
    assert.equal(versionInEffectOn(cur, [next], "2026-12-05")?.priceMinor, 150);
  });
  it("ignores archived versions and ended ones", () => {
    assert.equal(
      versionInEffectOn(cur, [v("2026-12-01", 150, null, "x")], "2026-12-05")?.priceMinor,
      100,
    );
    assert.equal(versionInEffectOn(v("2026-01-01", 100, "2026-06-01"), [], "2026-07-01"), null);
  });
});

describe("policy numbers", () => {
  it("accepts whole numbers inside the bounds only", () => {
    assert.equal(numberInRange(24, 0, 168), true);
    assert.equal(numberInRange(null, 0, 168), false);
    assert.equal(numberInRange(1.5, 0, 168), false);
    assert.equal(numberInRange(169, 0, 168), false);
  });
  it("lists the blank or out-of-range fields", () => {
    assert.deepEqual(
      badPolicyNumbers({ cancelWindowHours: 24, holdMinutes: null, creditExpiryDays: 900 }),
      ["holdMinutes", "creditExpiryDays"],
    );
  });
});
