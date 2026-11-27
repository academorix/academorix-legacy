import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReviewQueueItem } from "@academorix/api";

import {
  requirementBoard,
  requirementState,
  requirementView,
  stripeGroup,
} from "./requirements.ts";

const NOW = Date.parse("2026-11-12T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const ago = (h: number) => new Date(NOW - h * HOUR).toISOString();

const kase = (over: Partial<ReviewQueueItem>): ReviewQueueItem =>
  ({
    id: "c",
    tenantId: "ten_a",
    purpose: "business_payouts",
    country: "AE",
    status: "needs_review",
    reason: null,
    policyVersion: "1",
    attempts: 1,
    escalated: false,
    createdAt: ago(100),
    updatedAt: ago(1),
    ...over,
  }) as ReviewQueueItem;

const tenants = [
  { id: "ten_a", name: "Alpha FC" },
  { id: "ten_b", name: "Bravo SC", noSafeguardingLead: true },
  { id: "ten_c", name: "Charlie", noSafeguardingLead: false },
];

test("an empty board: nothing in the queue, the identity read available", () => {
  const b = requirementBoard({ tenants: [], subscriptions: [], cases: [], now: NOW });
  assert.deepEqual(b.items, []);
  assert.deepEqual(b.counts, { queue: 0, waiting: 0, overdue: 0, escalated: 0 });
  assert.equal(b.identityAvailable, true);
});

test("one queue, oldest first; rows without a waiting time come last", () => {
  const b = requirementBoard({
    tenants,
    subscriptions: [{ tenantId: "ten_c", reviewFlag: "country_mismatch", reviewNote: "card GB" }],
    cases: [
      kase({ id: "1", tenantId: "ten_b", updatedAt: ago(3) }),
      kase({ id: "2", tenantId: "ten_a", updatedAt: ago(30) }),
    ],
    now: NOW,
  });
  assert.deepEqual(
    b.items.map((i) => i.key),
    ["identity:2", "identity:1", "safeguarding:ten_b", "country:ten_c"],
  );
  const country = b.items.find((i) => i.kind === "country")!;
  assert.equal(country.note, "card GB");
  assert.equal(country.source, "academorix");
});

test("on the same wait, safety comes first", () => {
  const b = requirementBoard({
    tenants,
    subscriptions: [],
    cases: [
      kase({ id: "p", tenantId: "ten_a", purpose: "business_payouts", updatedAt: ago(5) }),
      kase({ id: "s", tenantId: "ten_a", purpose: "staff_onboarding", updatedAt: ago(5) }),
    ],
    now: NOW,
  });
  assert.deepEqual(
    b.items.filter((i) => i.kind === "identity").map((i) => [i.caseId, i.source]),
    [
      ["s", "safety"],
      ["p", "provider"],
    ],
  );
});

test("state: past one day is over the target, an escalation wins, unknown time just waits", () => {
  assert.equal(requirementState(ago(23), false, NOW), "waiting");
  assert.equal(requirementState(ago(25), false, NOW), "overdue");
  assert.equal(requirementState(ago(25), true, NOW), "escalated");
  assert.equal(requirementState(null, false, NOW), "waiting");
  assert.equal(requirementState("not a date", false, NOW), "waiting");
});

test("counts and views follow the states", () => {
  const b = requirementBoard({
    tenants,
    subscriptions: [],
    cases: [
      kase({ id: "1", updatedAt: ago(2) }),
      kase({ id: "2", updatedAt: ago(48) }),
      kase({ id: "3", updatedAt: ago(4), escalated: true }),
    ],
    now: NOW,
  });
  assert.deepEqual(b.counts, { queue: 4, waiting: 2, overdue: 1, escalated: 1 });
  assert.deepEqual(
    requirementView(b.items, "overdue").map((i) => i.caseId),
    ["2"],
  );
  assert.deepEqual(
    requirementView(b.items, "escalated").map((i) => i.caseId),
    ["3"],
  );
  assert.equal(requirementView(b.items, "all").length, 4);
});

test("an operator who cannot read the queue still sees the other kinds", () => {
  const b = requirementBoard({
    tenants,
    subscriptions: [{ tenantId: "ten_c", reviewFlag: "country_mismatch" }],
    cases: null,
    now: NOW,
  });
  assert.equal(b.identityAvailable, false);
  assert.deepEqual(
    b.items.map((i) => i.kind),
    ["safeguarding", "country"],
  );
});

test("country needs the exact flag, once per academy; an unknown academy shows its id", () => {
  const b = requirementBoard({
    tenants,
    subscriptions: [
      { tenantId: "ten_a", reviewFlag: "other" },
      { tenantId: "ten_x", reviewFlag: "country_mismatch" },
      { tenantId: "ten_x", reviewFlag: "country_mismatch" },
      { tenantId: "ten_y", name: "Yankee", reviewFlag: "country_mismatch" },
    ],
    cases: [],
    now: NOW,
  });
  assert.deepEqual(
    b.items.filter((i) => i.kind === "country").map((i) => i.name),
    ["ten_x", "Yankee"],
  );
});

test("Stripe's due keys group the way a reviewer reads them; unknown keys are never hidden", () => {
  assert.equal(stripeGroup("external_account"), "bank");
  assert.equal(stripeGroup("tos_acceptance.date"), "terms");
  assert.equal(stripeGroup("company.verification.document"), "document");
  assert.equal(stripeGroup("representative.verification.additional_document"), "document");
  assert.equal(stripeGroup("documents.company_license.files"), "document");
  assert.equal(stripeGroup("company.address.city"), "address");
  assert.equal(stripeGroup("individual.address.line1"), "address");
  assert.equal(stripeGroup("business_profile.url"), "profile");
  assert.equal(stripeGroup("business_type"), "profile");
  assert.equal(stripeGroup("company.tax_id"), "company");
  assert.equal(stripeGroup("representative.dob.day"), "people");
  assert.equal(stripeGroup("person_1AbC.first_name"), "people");
  assert.equal(stripeGroup("owners.email"), "people");
  assert.equal(stripeGroup("settings.payments.statement_descriptor"), "other");
});

test("Stripe Connect due items: one row per group, waiting from the account's last change", () => {
  const b = requirementBoard({
    tenants,
    subscriptions: [],
    cases: [],
    payments: [
      {
        tenantId: "ten_a",
        currentlyDue: ["company.address.city", "external_account", "company.address.line1"],
        connectUpdatedAt: ago(30),
      },
      { tenantId: "ten_c", currentlyDue: [], connectUpdatedAt: ago(2) },
      {
        tenantId: "ten_x",
        name: "X-Ray",
        currentlyDue: ["business_profile.url"],
        available: false,
      },
    ],
    now: NOW,
  });
  const stripe = b.items.filter((i) => i.kind === "stripe");
  assert.deepEqual(
    stripe.map((i) => i.key),
    ["stripe:ten_a:address", "stripe:ten_a:bank"],
  );
  assert.deepEqual(stripe[0]!.due, ["company.address.city", "company.address.line1"]);
  assert.equal(stripe[0]!.source, "stripe");
  assert.equal(stripe[0]!.name, "Alpha FC");
  assert.equal(stripe[0]!.state, "overdue");
  assert.equal(b.stripeAvailable, true);
  // the other kinds carry no Stripe group
  const safety = b.items.find((i) => i.kind === "safeguarding")!;
  assert.equal(safety.group, null);
  assert.deepEqual(safety.due, []);
});

test("a failed Payments read leaves the Stripe rows out and says so; the rest still shows", () => {
  const b = requirementBoard({ tenants, subscriptions: [], cases: [], payments: null, now: NOW });
  assert.equal(b.stripeAvailable, false);
  assert.deepEqual(
    b.items.map((i) => i.key),
    ["safeguarding:ten_b"],
  );
});
