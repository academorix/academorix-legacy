import assert from "node:assert/strict";
import { test } from "node:test";

import { planAnswers, planStepView } from "../src/components/onboarding/plan-offer.ts";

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
