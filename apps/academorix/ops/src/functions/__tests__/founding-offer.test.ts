import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canChangeOffer,
  CLEAR_OFFER,
  grantableKeys,
  offerChoices,
  offerFormProblem,
  offerNoticeKey,
  offerResultOf,
  offerStatus,
  offerValue,
  placesLine,
  type OfferStatusInput,
} from "../founding-offer.function.ts";

const base: OfferStatusInput = {
  key: "founding_2026",
  applies: true,
  notApplicable: null,
  lockedUntil: "2027-11-11T08:00:00.000Z",
  monthly: { amountMinor: 24_900, currency: "AED" },
  firstCheckoutDone: false,
};

test("no offer from the server reads as none", () => {
  assert.deepEqual(offerStatus(null, 12), { kind: "none" });
});

test("an offer that applies carries the server's price and lock date unchanged", () => {
  assert.deepEqual(offerStatus(base, 12), {
    kind: "applies",
    key: "founding_2026",
    monthly: { amountMinor: 24_900, currency: "AED" },
    heldUntil: "2027-11-11T08:00:00.000Z",
  });
  // A Saudi academy: the server's SAR amount, never recomputed here.
  const sar = offerStatus({ ...base, monthly: { amountMinor: 24_900, currency: "SAR" } }, 12);
  assert.equal(sar.kind === "applies" && sar.monthly?.currency, "SAR");
});

test("no founding price for the market names that reason and has no price", () => {
  const s = offerStatus(
    { ...base, applies: false, notApplicable: "no_price_for_market", monthly: null },
    12,
  );
  assert.deepEqual(s, {
    kind: "notApplicable",
    key: "founding_2026",
    reasonKey: "ops.detail.offer.reason.noPrice",
    months: null,
    monthly: null,
    endedAt: null,
  });
});

test("an ended lock names the promised months and when it ended", () => {
  const s = offerStatus(
    { ...base, applies: false, notApplicable: "lock_ended", lockedUntil: "2026-01-01T00:00:00Z" },
    12,
  );
  assert.equal(s.kind, "notApplicable");
  if (s.kind !== "notApplicable") return;
  assert.equal(s.reasonKey, "ops.detail.offer.reason.lockEnded");
  assert.equal(s.months, 12);
  assert.equal(s.endedAt, "2026-01-01T00:00:00Z");
  // A key the catalogue no longer has: the sentence without a number, never a guessed one.
  const plain = offerStatus({ ...base, applies: false, notApplicable: "lock_ended" }, null);
  assert.equal(
    plain.kind === "notApplicable" && plain.reasonKey,
    "ops.detail.offer.reason.lockEndedPlain",
  );
});

test("not applying without a reason the page knows falls back to a plain line", () => {
  const s = offerStatus({ ...base, applies: false, notApplicable: null }, 12);
  assert.equal(s.kind === "notApplicable" && s.reasonKey, "ops.detail.offer.reason.other");
});

test("the action is hidden only once the server says the academy checked out", () => {
  assert.equal(canChangeOffer(base), true);
  assert.equal(canChangeOffer({ firstCheckoutDone: true }), false);
  // No offer (or tenancy could not say): offered, and the server's refusal is shown if it comes.
  assert.equal(canChangeOffer(null), true);
});

test("the choices leave out the held key and add clearing only when one is held", () => {
  assert.deepEqual(offerChoices(["founding_2026"], null), ["founding_2026"]);
  assert.deepEqual(offerChoices(["founding_2026"], "founding_2026"), [CLEAR_OFFER]);
  assert.deepEqual(offerChoices(["a", "b"], "a"), ["b", CLEAR_OFFER]);
  // A retired key still held: every catalogue key, and clearing.
  assert.deepEqual(offerChoices(["founding_2026"], "retired"), ["founding_2026", CLEAR_OFFER]);
});

test("the form needs a choice, a change and a 10 to 500 character reason", () => {
  const reason = "Pilot academy agreed in the founding call";
  assert.equal(offerFormProblem({ choice: null, current: null, reason }), "choice");
  assert.equal(offerFormProblem({ choice: "", current: null, reason }), "choice");
  assert.equal(
    offerFormProblem({ choice: "founding_2026", current: "founding_2026", reason }),
    "unchanged",
  );
  assert.equal(offerFormProblem({ choice: CLEAR_OFFER, current: null, reason }), "unchanged");
  assert.equal(
    offerFormProblem({ choice: "founding_2026", current: null, reason: "short" }),
    "reason",
  );
  assert.equal(
    offerFormProblem({ choice: "founding_2026", current: null, reason: "x".repeat(501) }),
    "reason",
  );
  assert.equal(
    offerFormProblem({ choice: "founding_2026", current: null, reason: `   ${"x".repeat(9)}   ` }),
    "reason",
  );
  assert.equal(offerFormProblem({ choice: "founding_2026", current: null, reason }), null);
  assert.equal(offerFormProblem({ choice: CLEAR_OFFER, current: "founding_2026", reason }), null);
});

test("the request carries a key or null, never a price", () => {
  assert.equal(offerValue("founding_2026"), "founding_2026");
  assert.equal(offerValue(CLEAR_OFFER), null);
});

test("the server's answer is read safely and picks the notice", () => {
  assert.deepEqual(offerResultOf({ offer: { ...base }, changed: true }), {
    offer: { key: "founding_2026" },
    changed: true,
  });
  assert.deepEqual(offerResultOf({ offer: null, changed: true }), { offer: null, changed: true });
  assert.equal(offerResultOf(undefined), null);
  assert.equal(offerResultOf({ offer: null }), null);
  assert.equal(offerResultOf({ offer: { key: 1 }, changed: true }), null);

  assert.equal(
    offerNoticeKey({ offer: { key: "founding_2026" }, changed: true }),
    "ops.detail.offer.notice.set",
  );
  assert.equal(offerNoticeKey({ offer: null, changed: true }), "ops.detail.offer.notice.cleared");
  assert.equal(
    offerNoticeKey({ offer: { key: "founding_2026" }, changed: false }),
    "ops.detail.offer.notice.unchanged",
  );
});

test("ACA-2135: no offer key to grant while every place is taken; unknown places leave them", () => {
  assert.deepEqual(grantableKeys(["founding_2026"], { full: true }), []);
  assert.deepEqual(grantableKeys(["founding_2026"], { full: false }), ["founding_2026"]);
  assert.deepEqual(grantableKeys(["founding_2026"], null), ["founding_2026"]);
  // An academy holding the offer can still have it removed when the places are full.
  assert.deepEqual(
    offerChoices(grantableKeys(["founding_2026"], { full: true }), "founding_2026"),
    [CLEAR_OFFER],
  );
});

test("ACA-2135: the places line says used of total, and full when no place remains", () => {
  assert.deepEqual(placesLine({ used: 3, total: 10, full: false }), {
    key: "ops.offer.places",
    used: 3,
    total: 10,
  });
  assert.deepEqual(placesLine({ used: 10, total: 10, full: true }), {
    key: "ops.offer.placesFull",
    used: 10,
    total: 10,
  });
  assert.equal(placesLine(null), null);
});
