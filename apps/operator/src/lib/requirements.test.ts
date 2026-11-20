import assert from "node:assert/strict";
import { test } from "node:test";

import type { ReviewQueueItem } from "@academorix/api";

import { requirementReviews } from "./requirements.ts";

const kase = (over: Partial<ReviewQueueItem>): ReviewQueueItem =>
  ({
    id: "c",
    tenantId: "ten_a",
    purpose: "staff",
    country: "AE",
    status: "needs_review",
    reason: null,
    policyVersion: "1",
    attempts: 1,
    escalated: false,
    createdAt: "2026-11-10T00:00:00.000Z",
    updatedAt: "2026-11-10T00:00:00.000Z",
    ...over,
  }) as ReviewQueueItem;

const tenants = [
  { id: "ten_a", name: "Alpha FC" },
  { id: "ten_b", name: "Bravo SC", noSafeguardingLead: true },
  { id: "ten_c", name: "Charlie", noSafeguardingLead: false },
];

test("the three kinds always come in the same order", () => {
  const out = requirementReviews({ tenants: [], subscriptions: [], cases: [] });
  assert.deepEqual(
    out.map((s) => s.kind),
    ["identity", "country", "safeguarding"],
  );
  assert.ok(out.every((s) => s.rows.length === 0 && s.available));
});

test("identity cases group per academy: counts, escalations, the oldest waiting first", () => {
  const out = requirementReviews({
    tenants,
    subscriptions: [],
    cases: [
      kase({ id: "1", tenantId: "ten_b", createdAt: "2026-11-12T00:00:00.000Z" }),
      kase({ id: "2", tenantId: "ten_a", createdAt: "2026-11-11T00:00:00.000Z", escalated: true }),
      kase({ id: "3", tenantId: "ten_a", createdAt: "2026-11-09T00:00:00.000Z" }),
    ],
  });
  const rows = out[0]!.rows;
  assert.deepEqual(
    rows.map((r) => [r.name, r.cases, r.escalated, r.since]),
    [
      ["Alpha FC", 2, 1, "2026-11-09T00:00:00.000Z"],
      ["Bravo SC", 1, 0, "2026-11-12T00:00:00.000Z"],
    ],
  );
});

test("an operator who cannot read the queue sees the other kinds and a marked-out identity section", () => {
  const out = requirementReviews({
    tenants,
    subscriptions: [{ tenantId: "ten_c", reviewFlag: "country_mismatch" }],
    cases: null,
  });
  assert.equal(out[0]!.available, false);
  assert.deepEqual(out[0]!.rows, []);
  assert.deepEqual(
    out[1]!.rows.map((r) => r.name),
    ["Charlie"],
  );
});

test("country needs the exact review flag; safeguarding needs a plain yes; an unknown academy shows its id", () => {
  const out = requirementReviews({
    tenants,
    subscriptions: [
      { tenantId: "ten_a", reviewFlag: "other" },
      { tenantId: "ten_x", reviewFlag: "country_mismatch" },
    ],
    cases: [],
  });
  assert.deepEqual(
    out[1]!.rows.map((r) => r.name),
    ["ten_x"],
  );
  assert.deepEqual(
    out[2]!.rows.map((r) => r.name),
    ["Bravo SC"],
  );
});
