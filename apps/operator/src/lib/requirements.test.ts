import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReviewQueueItem } from "@academorix/api";

import { requirementBoard, requirementState, requirementView } from "./requirements.ts";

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
