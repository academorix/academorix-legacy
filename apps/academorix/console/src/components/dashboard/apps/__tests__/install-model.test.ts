import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { CONNECTORS as CONSOLE_CONNECTORS } from "../../settings/connectors/registry.ts";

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
} from "../install-model.ts";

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
    "../../settings",
    "a".repeat(49),
  ])
    assert.deepEqual(appRoute(bad, CONNECTORS), { kind: "unknown" }, String(bad));
});

test("a store connection opens the console's connector for it, or its own page (ACA-2605 r5)", () => {
  // the console's own connector ids (the registry), as the drawer reads them
  const ids = CONSOLE_CONNECTORS.map((c) => c.id);
  assert.deepEqual(appRoute("google-calendar", ids), { kind: "connector", id: "calendar" });
  assert.deepEqual(appRoute("zapier", ids), { kind: "connector", id: "webhooks" });
  assert.deepEqual(appRoute("webhooks-api", ids), { kind: "connector", id: "webhooks" });
  for (const id of ["stripe", "unifonic", "twilio", "footbar", "resend"])
    assert.deepEqual(appRoute(id, ids), { kind: "connector", id }, id);
  for (const id of ["quickbooks", "xero", "odoo"])
    assert.deepEqual(appRoute(id, ids), { kind: "connector", id: "accounting" }, id);
  assert.deepEqual(appRoute("uae-pass", ids), { kind: "page", path: "/me/security" });
  // a connector the console does not hold is not in the store, whatever the table says
  assert.deepEqual(appRoute("google-calendar", ["stripe"]), { kind: "unknown" });
  assert.deepEqual(appRoute("calendar-x", ids), { kind: "unknown" });
});

test("every connection the store lists somewhere reaches a console page from its hand-off", () => {
  // The store's generated catalogue (apps/academorix/landing), read as data: every app page hands off (r5).
  const file: unknown = JSON.parse(
    readFileSync(
      new URL(
        "../../../../../../landing/src/functions/apps-store/catalogue.generated.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  assert.ok(typeof file === "object" && file !== null && "entries" in file);
  assert.ok(Array.isArray(file.entries));
  const ids = CONSOLE_CONNECTORS.map((c) => c.id);
  let checked = 0;
  for (const entry of file.entries) {
    const { id, ref, availability } = entry;
    if (ref?.kind !== "connection") continue;
    const shown = Object.values(availability ?? {}).some(
      (at) => typeof at === "object" && at !== null && "status" in at && at.status !== "coming",
    );
    if (!shown) continue;
    assert.notEqual(appRoute(id, ids).kind, "unknown", `${id}: the hand-off lands on a page`);
    checked += 1;
  }
  assert.ok(checked > 0);
});

test("the drawer follows a connection's own page and never builds a path from the address", () => {
  const src = readFileSync(new URL("../install-drawer.tsx", import.meta.url), "utf8");
  assert.match(
    src,
    /if \(route\.kind === "page"\) return <Navigate replace to=\{route\.path\} \/>;/,
  );
  assert.match(src, /to=\{`\/settings\/integrations\/\$\{route\.id\}`\}/);
  assert.doesNotMatch(src, /appId\}`/);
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
