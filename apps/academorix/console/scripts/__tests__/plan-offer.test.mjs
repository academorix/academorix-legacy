import assert from "node:assert/strict";
import { test } from "node:test";

import { planAnswers, planStepView } from "../../src/components/onboarding/plan-offer.ts";

const PLANS = {
  starter: { name: "Starter", limits: { athletes: 60, branches: 1 } },
  pro: { name: "Pro", limits: { athletes: 400, branches: 2 } },
};
const offer = {
  key: "founding_2026",
  plan: "pro",
  monthly: { amountMinor: 24_900, currency: "AED" },
  lockMonths: 12,
  applies: true,
};

test("no offer shows the plan cards", () => {
  assert.deepEqual(planStepView(null, PLANS), { kind: "cards" });
  assert.deepEqual(planStepView(undefined, PLANS), { kind: "cards" });
});

test("an offer that does not apply (another currency) shows the plan cards", () => {
  assert.deepEqual(planStepView({ ...offer, applies: false }, PLANS), { kind: "cards" });
});

test("an offer for a plan the console does not know shows the plan cards", () => {
  assert.deepEqual(planStepView({ ...offer, plan: "platinum" }, PLANS), { kind: "cards" });
});

test("a bad amount never reaches the card", () => {
  assert.deepEqual(
    planStepView({ ...offer, monthly: { amountMinor: 249.5, currency: "AED" } }, PLANS),
    { kind: "cards" },
  );
  assert.deepEqual(
    planStepView({ ...offer, monthly: { amountMinor: -1, currency: "AED" } }, PLANS),
    { kind: "cards" },
  );
});

test("an applying offer is one card with the server's price, lock and the plan's limits", () => {
  const v = planStepView(offer, PLANS);
  assert.equal(v.kind, "offer");
  assert.equal(v.planName, "Pro");
  assert.equal(v.amountMinor, 24_900);
  assert.equal(v.currency, "AED");
  assert.equal(v.lockMonths, 12);
  assert.equal(v.athletes, 400);
  assert.equal(v.branches, 2);
});

test("the price comes from the offer, not a constant", () => {
  const v = planStepView({ ...offer, monthly: { amountMinor: 19_900, currency: "AED" } }, PLANS);
  assert.equal(v.amountMinor, 19_900);
});

test("continue records the plan and the offer key; the cards record the plan only", () => {
  assert.deepEqual(planAnswers(planStepView(offer, PLANS), "starter"), {
    plan: "pro",
    offer: "founding_2026",
  });
  assert.deepEqual(planAnswers({ kind: "cards" }, "starter"), { plan: "starter" });
});

test("the card carries the server's yearly figure and lock end, never a computed one", () => {
  const v = planStepView(
    {
      ...offer,
      yearly: { amountMinor: 298_800, currency: "AED" },
      lockedUntil: "2027-11-11T10:00:00.000Z",
    },
    PLANS,
  );
  assert.equal(v.kind, "offer");
  assert.equal(v.yearlyAmountMinor, 298_800);
  assert.equal(v.lockedUntil, "2027-11-11T10:00:00.000Z");
});

test("no yearly from the server (or a bad one, or another currency) shows no yearly figure", () => {
  assert.equal(planStepView(offer, PLANS).yearlyAmountMinor, null);
  assert.equal(planStepView(offer, PLANS).lockedUntil, null);
  const bad = planStepView({ ...offer, yearly: { amountMinor: 1.5, currency: "AED" } }, PLANS);
  assert.equal(bad.yearlyAmountMinor, null);
  const other = planStepView(
    { ...offer, yearly: { amountMinor: 298_800, currency: "SAR" } },
    PLANS,
  );
  assert.equal(other.yearlyAmountMinor, null);
});

test("an offer with no founding price for the market shows the plan cards", () => {
  assert.deepEqual(
    planStepView(
      {
        ...offer,
        monthly: null,
        yearly: null,
        applies: false,
        notApplicable: "no_price_for_market",
      },
      PLANS,
    ),
    { kind: "cards" },
  );
});

test("ACA-2135: a free founding offer is a card that reads free, with the first charge's notice", () => {
  const v = planStepView(
    {
      ...offer,
      monthly: { amountMinor: 0, currency: "AED" },
      yearly: { amountMinor: 0, currency: "AED" },
      free: true,
      firstChargeAt: "2027-12-14T00:00:00.000Z",
      noticeDays: 30,
    },
    PLANS,
  );
  assert.equal(v.kind, "offer");
  assert.equal(v.free, true);
  assert.equal(v.amountMinor, 0);
  assert.equal(v.firstChargeAt, "2027-12-14T00:00:00.000Z");
  assert.equal(v.noticeDays, 30);
  // A paid offer (or an older answer without `free`) is never shown as free.
  assert.equal(planStepView(offer, PLANS).free, false);
});
