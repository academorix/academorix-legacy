import assert from "node:assert/strict";
import { test } from "node:test";

import {
  appRoute,
  includedPlans,
  priceParts,
  primaryAction,
  shownRole,
  shownStep,
  stepStatuses,
  type OfferFacts,
  type QuoteFacts,
} from "./install-model.ts";

const CONNECTORS = ["stripe", "unifonic", "footbar"];

test("the address names an add-on, a connection or nothing, and nothing else is read from it", () => {
  assert.deepEqual(appRoute("own-domain", CONNECTORS), { kind: "addOn", addOn: "own_domain" });
  assert.deepEqual(appRoute("stripe", CONNECTORS), { kind: "connector", id: "stripe" });
  for (const bad of [
    undefined,
    "",
    "own_domain",
    "Own-Domain",
    "own-domain?tenant=ten_1",
    "zoom",
    "../settings",
    "a".repeat(49),
  ])
    assert.deepEqual(appRoute(bad, CONNECTORS), { kind: "unknown" }, String(bad));
});

test("steps: those before the current one are done; on the last step all are", () => {
  assert.deepEqual(stepStatuses("academy"), ["in-progress", "not-started", "not-started"]);
  assert.deepEqual(stepStatuses("access"), ["completed", "in-progress", "not-started"]);
  assert.deepEqual(stepStatuses("on"), ["completed", "completed", "completed"]);
});

const quote = (over: Partial<QuoteFacts> = {}): QuoteFacts => ({
  decision: "install",
  canManage: true,
  pendingRequest: null,
  ...over,
});

test("the primary follows the server's decision, never a role", () => {
  assert.equal(primaryAction(quote(), "academy"), "continue");
  assert.equal(primaryAction(quote(), "access"), "install");
  assert.equal(
    primaryAction(quote({ decision: "request", canManage: false }), "access"),
    "request",
  );
  assert.equal(
    primaryAction(
      quote({
        decision: "request",
        canManage: false,
        pendingRequest: { id: "aor_1", createdAt: "2026-11-29T08:00:00Z" },
      }),
      "access",
    ),
    "none",
  );
  // A refused app offers nothing, on any step; "install" without canManage is never offered.
  for (const step of ["academy", "access", "on"] as const)
    assert.equal(primaryAction(quote({ decision: "refused" }), step), "none");
  assert.equal(primaryAction(quote({ canManage: false }), "access"), "none");
  assert.equal(primaryAction(quote(), "on"), "none");
});

const offer = (over: Partial<OfferFacts> = {}): OfferFacts => ({
  kind: "price",
  currency: "AED",
  amountMinor: 2_900,
  perUnitMinor: null,
  includedUnits: null,
  billing: "plan_interval",
  setupMinor: null,
  ...over,
});

test("the price is the server's integer minor units, with the first partial month it computed", () => {
  assert.deepEqual(priceParts(offer(), 193), {
    amount: { amountMinor: 2_900, currency: "AED" },
    period: "month",
    unit: null,
    includedUnits: null,
    setup: null,
    firstPartial: { amountMinor: 193, currency: "AED" },
  });
  assert.equal(priceParts(offer({ billing: "year" }), null)?.period, "year");
  const metered = priceParts(offer({ amountMinor: 0, perUnitMinor: 500 }), null);
  assert.equal(metered?.amount, null);
  assert.equal(metered?.period, "use");
  assert.deepEqual(metered?.unit, { amountMinor: 500, currency: "AED" });
});

test("no price is shown for a Coming, included, unsold or unpriced app, or a broken amount", () => {
  for (const kind of ["included", "unpriced", "not_sold"] as const)
    assert.equal(priceParts(offer({ kind, amountMinor: null, currency: null }), null), null);
  assert.equal(priceParts(offer({ amountMinor: 0 }), null), null);
  assert.equal(priceParts(offer({ amountMinor: 29.5 }), null), null);
  assert.equal(priceParts(offer({ amountMinor: -100 }), null), null);
});

test("the line under the academy names the most senior role; plans that include it, at most three", () => {
  assert.equal(shownRole(["coach", "owner"]), "owner");
  assert.equal(shownRole(["coach"]), "coach");
  assert.equal(shownRole(["something_new"]), null);
  assert.deepEqual(includedPlans(["business", "enterprise"]), ["business", "enterprise"]);
});

test("the address's step shows, except a refused app stays on Academy and On needs a finished install", () => {
  assert.equal(shownStep("academy", "install", false), "academy");
  assert.equal(shownStep("access", "install", false), "access");
  assert.equal(shownStep("access", "request", false), "access");
  // A reload or a link can't jump to "is on", nor past a refusal to the price.
  assert.equal(shownStep("on", "install", false), "access");
  assert.equal(shownStep("access", "refused", false), "academy");
  assert.equal(shownStep("on", "refused", false), "academy");
  // Once this drawer added it (the quote then says running), the last step stays.
  assert.equal(shownStep("on", "refused", true), "on");
  assert.equal(shownStep("academy", "install", true), "on");
});
