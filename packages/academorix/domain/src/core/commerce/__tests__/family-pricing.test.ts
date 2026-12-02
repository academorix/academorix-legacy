import { describe, expect, it } from "vitest";

import {
  familyInvoices,
  priceFundedOffer,
  promotionBlocker,
  siblingOrder,
  type Promotion,
  type SiblingPolicy,
} from "../family-pricing";
import { ANY_ELIGIBILITY, type SessionFacts } from "../price-book";

const sibling: SiblingPolicy = {
  rule: { secondChildBps: 1000, thirdPlusBps: 1500 },
  appliesTo: ["plan", "pack", "payg"],
};

const promo: Promotion = {
  id: "dsc_1",
  name: "Autumn",
  code: "AUTUMN",
  kind: "percent",
  value: 2000,
  currency: null,
  targets: ["pack", "payg"],
  eligibility: { ...ANY_ELIGIBILITY, kinds: ["training"] },
  stacksWithSibling: true,
  validFrom: "2026-10-01",
  validUntil: "2026-10-31",
  maxRedemptions: null,
  redemptions: 0,
  perPayerLimit: null,
  minSubtotalMinor: 0,
  active: true,
  createdAt: "2026-09-01T00:00:00.000Z",
};

const session: SessionFacts = {
  kind: "training",
  scopePath: "acad.branch1.u10",
  resourceIds: [],
  coachIds: [],
  date: "2026-10-12",
  athleteDob: null,
};

const ctx = { today: "2026-10-10", payerRedemptions: 0, session };

describe("E.34 sibling rule on plans, packs and PAYG", () => {
  it("orders children by enrolment date, then id", () => {
    const o = siblingOrder([
      { athleteId: "ath_c", enrolledOn: "2026-02-01" },
      { athleteId: "ath_b", enrolledOn: "2026-01-01" },
      { athleteId: "ath_a", enrolledOn: "2026-02-01" },
    ]);
    expect([...o.entries()]).toEqual([
      ["ath_b", 0],
      ["ath_a", 1],
      ["ath_c", 2],
    ]);
  });

  it("takes the sibling discount off a pack for the second child, nothing for the first", () => {
    const base = {
      offer: "pack" as const,
      listMinor: 50_000,
      currency: "AED",
      sibling,
      promotion: null,
      promotionCtx: ctx,
    };
    expect(priceFundedOffer({ ...base, childIndex: 0 }).amountMinor).toBe(50_000);
    const second = priceFundedOffer({ ...base, childIndex: 1 });
    expect(second).toMatchObject({ siblingBps: 1000, siblingMinor: 5_000, amountMinor: 45_000 });
  });

  it("skips offers the policy does not cover", () => {
    const r = priceFundedOffer({
      offer: "payg",
      listMinor: 8_000,
      currency: "AED",
      childIndex: 2,
      sibling: { ...sibling, appliesTo: ["plan"] },
      promotion: null,
      promotionCtx: ctx,
    });
    expect(r).toMatchObject({ siblingMinor: 0, amountMinor: 8_000 });
  });
});

describe("E.35 promotions locked on the funding", () => {
  const base = {
    offer: "payg" as const,
    listMinor: 10_000,
    currency: "AED",
    childIndex: 1,
    sibling,
  };

  it("stacks a promotion on the sibling price", () => {
    const r = priceFundedOffer({ ...base, promotion: promo, promotionCtx: ctx });
    expect(r).toEqual({
      listMinor: 10_000,
      currency: "AED",
      siblingBps: 1000,
      siblingMinor: 1_000,
      promotionId: "dsc_1",
      promotionMinor: 1_800,
      amountMinor: 7_200,
    });
  });

  it("gives the larger of the two when the promotion does not stack", () => {
    const r = priceFundedOffer({
      ...base,
      promotion: { ...promo, stacksWithSibling: false },
      promotionCtx: ctx,
    });
    expect(r).toMatchObject({ siblingMinor: 0, promotionMinor: 2_000, amountMinor: 8_000 });
    const small = priceFundedOffer({
      ...base,
      promotion: { ...promo, value: 500, stacksWithSibling: false },
      promotionCtx: ctx,
    });
    expect(small).toMatchObject({ siblingMinor: 1_000, promotionId: null, amountMinor: 9_000 });
  });

  it("ignores a promotion for an ineligible session, offer or date", () => {
    expect(
      promotionBlocker(promo, {
        ...ctx,
        offer: "payg",
        subtotalMinor: 1,
        currency: "AED",
        session: { ...session, kind: "camp" },
      }),
    ).toBe("This code doesn't apply to this session");
    expect(
      promotionBlocker(promo, { ...ctx, offer: "plan", subtotalMinor: 1, currency: "AED" }),
    ).toBe("This code doesn't apply to these items");
    expect(
      promotionBlocker(promo, {
        ...ctx,
        today: "2026-11-01",
        offer: "pack",
        subtotalMinor: 1,
        currency: "AED",
        session: null,
      }),
    ).toBe("This code has expired");
    const r = priceFundedOffer({
      ...base,
      promotion: promo,
      promotionCtx: { ...ctx, today: "2026-11-01" },
    });
    expect(r.promotionId).toBeNull();
  });
});

describe("E.34 consolidated family invoice", () => {
  const charges = [
    {
      athleteId: "ath_a",
      description: "Plan",
      amountMinor: 40_000,
      currency: "AED",
      sourceId: "inv_1",
    },
    {
      athleteId: "ath_b",
      description: "Pack",
      amountMinor: 45_000,
      currency: "AED",
      sourceId: "ord_1",
    },
    {
      athleteId: "ath_b",
      description: "PAYG",
      amountMinor: 7_200,
      currency: "AED",
      sourceId: "chg_1",
    },
  ];

  it("keeps one invoice per child when off", () => {
    const r = familyInvoices({ payerId: "per_1", period: "2026-10", consolidate: false, charges });
    expect(r.map((i) => [i.key, i.totalMinor])).toEqual([
      ["family:per_1:2026-10:ath_a:AED", 40_000],
      ["family:per_1:2026-10:ath_b:AED", 52_200],
    ]);
  });

  it("gathers every child into one invoice per currency when on", () => {
    const r = familyInvoices({
      payerId: "per_1",
      period: "2026-10",
      consolidate: true,
      charges: [
        ...charges,
        {
          athleteId: "ath_a",
          description: "Kit",
          amountMinor: 3_000,
          currency: "SAR",
          sourceId: "ord_2",
        },
      ],
    });
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({
      currency: "AED",
      athleteIds: ["ath_a", "ath_b"],
      totalMinor: 92_200,
    });
    expect(r[0]!.lines).toHaveLength(3);
    expect(r[1]).toMatchObject({ currency: "SAR", totalMinor: 3_000 });
  });
});
