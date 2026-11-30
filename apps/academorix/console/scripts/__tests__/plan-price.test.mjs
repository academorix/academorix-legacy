#!/usr/bin/env node
/* Backlog L13, review finding 4: which price Settings, the billing card and onboarding show. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  firstChargeKind,
  heldUntilLabel,
  offerPricesPlan,
  planPrice,
  serverListPrice,
} from "../../src/functions/plan-price.function.ts";

// Server-shaped offer (GET /tenancy/plan): every amount is the server's, nothing computed here.
const offer = {
  key: "founding_2026",
  plan: "pro",
  monthly: { amountMinor: 24_900, currency: "AED" },
  yearly: { amountMinor: 298_800, currency: "AED" },
  lockMonths: 12,
  lockedUntil: "2027-11-11T10:00:00.000Z",
  applies: true,
  notApplicable: null,
};
// List prices as the caller reads them from the academy's price book (any whole numbers do).
const LIST_PRO_MONTH = 44_900;
const LIST_PRO_YEAR = 448_800;
const LIST_STARTER_MONTH = 19_900;

test("an applying offer prices its own plan monthly with the server's figure", () => {
  assert.deepEqual(planPrice(offer, "pro", "month", LIST_PRO_MONTH, "AED"), {
    source: "offer",
    amountMinor: 24_900,
    currency: "AED",
    lockedUntil: "2027-11-11T10:00:00.000Z",
  });
});

test("yearly is the server's yearly figure, never computed from monthly or the list", () => {
  const odd = { ...offer, yearly: { amountMinor: 123_400, currency: "AED" } };
  const p = planPrice(odd, "pro", "year", LIST_PRO_YEAR, "AED");
  assert.equal(p?.source, "offer");
  assert.equal(p?.amountMinor, 123_400);
});

test("another plan shows its list price while the offer applies", () => {
  assert.deepEqual(planPrice(offer, "starter", "month", LIST_STARTER_MONTH, "AED"), {
    source: "list",
    amountMinor: LIST_STARTER_MONTH,
    currency: "AED",
  });
});

test("an offer that does not apply shows list price exactly", () => {
  const ended = { ...offer, applies: false, notApplicable: "lock_ended" };
  assert.deepEqual(planPrice(ended, "pro", "month", LIST_PRO_MONTH, "AED"), {
    source: "list",
    amountMinor: LIST_PRO_MONTH,
    currency: "AED",
  });
  const noPrice = {
    ...offer,
    monthly: null,
    yearly: null,
    applies: false,
    notApplicable: "no_price_for_market",
  };
  assert.deepEqual(planPrice(noPrice, "pro", "year", 1_234_000, "XYZ"), {
    source: "list",
    amountMinor: 1_234_000,
    currency: "XYZ",
  });
});

test("no offer shows list price; no list price shows nothing", () => {
  assert.equal(planPrice(null, "pro", "month", LIST_PRO_MONTH, "AED")?.source, "list");
  assert.equal(planPrice(undefined, "pro", "month", LIST_PRO_MONTH, "AED")?.source, "list");
  assert.equal(planPrice(null, "pro", "month", null, "AED"), null);
  assert.equal(planPrice(null, "pro", "month", 449.5, "AED"), null);
  assert.equal(planPrice(null, "pro", "month", LIST_PRO_MONTH, ""), null);
});

test("only a literal true applies: a truthy value is not enough", () => {
  assert.equal(planPrice({ ...offer, applies: "yes" }, "pro", "month", 1, "AED")?.source, "list");
  assert.equal(offerPricesPlan({ ...offer, applies: 1 }, "pro"), false);
});

test("an applying offer with a bad figure shows nothing, never the list price", () => {
  for (const bad of [
    null,
    undefined,
    { amountMinor: 249.5, currency: "AED" },
    { amountMinor: -1, currency: "AED" },
    { amountMinor: "24900", currency: "AED" },
    { amountMinor: 24_900, currency: "" },
  ]) {
    assert.equal(
      planPrice({ ...offer, yearly: bad }, "pro", "year", LIST_PRO_YEAR, "AED"),
      null,
      JSON.stringify(bad),
    );
  }
});

test("the currency is the offer's, not the caller's list currency", () => {
  const sar = {
    ...offer,
    monthly: { amountMinor: 24_900, currency: "SAR" },
    yearly: { amountMinor: 298_800, currency: "SAR" },
  };
  assert.equal(planPrice(sar, "pro", "month", LIST_PRO_MONTH, "SAR")?.currency, "SAR");
});

test("no plan (custom academy) never matches the offer", () => {
  assert.equal(offerPricesPlan(offer, null), false);
  assert.equal(planPrice(offer, null, "month", null, "AED"), null);
});

test("a missing lockedUntil stays null", () => {
  const p = planPrice({ ...offer, lockedUntil: undefined }, "pro", "month", 1, "AED");
  assert.equal(p?.source, "offer");
  assert.equal(p?.source === "offer" ? p.lockedUntil : "x", null);
});

test("heldUntilLabel formats by locale and refuses junk", () => {
  assert.equal(heldUntilLabel("2027-11-11T10:00:00.000Z", "en-GB"), "11 November 2027");
  assert.notEqual(heldUntilLabel("2027-11-11T10:00:00.000Z", "ar"), null);
  assert.equal(heldUntilLabel(null, "en"), null);
  assert.equal(heldUntilLabel("", "en"), null);
  assert.equal(heldUntilLabel("not a date", "en"), null);
});

// H1 (pricing review 2026-11-14): Settings → Plan shows the server's charge per plan (`prices`),
// so a version-3 Pro academy choosing Business sees today's AED 1,099, not its pinned 799.
const prices = [
  { plan: "pro", interval: "month", amountMinor: 44_900, currency: "AED", held: false },
  { plan: "business", interval: "month", amountMinor: 109_900, currency: "AED", held: false },
  { plan: "business", interval: "year", amountMinor: 1_098_000, currency: "AED", held: false },
];

test("the list price is the server's charge for that plan and interval", () => {
  const b = serverListPrice(prices, "business", "month");
  assert.deepEqual(planPrice(null, "business", "month", b?.amountMinor, b?.currency ?? ""), {
    source: "list",
    amountMinor: 109_900,
    currency: "AED",
  });
  assert.equal(serverListPrice(prices, "business", "year")?.amountMinor, 1_098_000);
  assert.equal(serverListPrice(prices, "starter", "month"), null);
  assert.equal(serverListPrice(undefined, "pro", "month"), null);
});

test("a grandfathered plan carries held, and an applying offer still wins", () => {
  const kept = [
    { plan: "business", interval: "month", amountMinor: 79_900, currency: "AED", held: true },
  ];
  assert.equal(serverListPrice(kept, "business", "month")?.held, true);
  const p = serverListPrice(prices, "pro", "month");
  assert.equal(
    planPrice(offer, "pro", "month", p?.amountMinor, p?.currency ?? "")?.source,
    "offer",
  );
});

// Review 2026-11-14 (M1): the first-charge sentence follows what Checkout does.
test("a trial with more than 2 days left converts on its last day, whatever the interval", () => {
  assert.equal(firstChargeKind("trialing", 3, "month"), "trial");
  assert.equal(firstChargeKind("trialing", 10, "year"), "trial");
});

test("2 days or less of trial, or no trial: monthly is anchored on the 1st, yearly starts today", () => {
  assert.equal(firstChargeKind("trialing", 2, "month"), "monthly");
  assert.equal(firstChargeKind("trialing", 1, "year"), "yearly");
  assert.equal(firstChargeKind("read_only", null, "month"), "monthly");
  assert.equal(firstChargeKind("active", null, "year"), "yearly");
});
