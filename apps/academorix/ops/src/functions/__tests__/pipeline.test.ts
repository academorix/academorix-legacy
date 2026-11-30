import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperatorLead } from "@academorix/api";

import { parseLeadsView, pipelineColumns } from "../pipeline.function.ts";

const lead = (
  tenantId: string,
  stage: string,
  createdAt: string,
  trialEndsAt: string | null = null,
) => ({ tenantId, stage, createdAt, trialEndsAt }) as unknown as OperatorLead;

test("the board keeps the funnel order with every stage present", () => {
  assert.deepEqual(
    pipelineColumns([]).map((c) => c.stage),
    ["setup", "exploring", "activated", "lapsed"],
  );
});

test("the soonest trial end leads a column, then newest sign-ups without one", () => {
  const cols = pipelineColumns([
    lead("a", "activated", "2026-10-01T00:00:00Z"),
    lead("b", "activated", "2026-09-01T00:00:00Z", "2026-12-10T00:00:00Z"),
    lead("c", "activated", "2026-09-02T00:00:00Z", "2026-12-01T00:00:00Z"),
    lead("d", "activated", "2026-11-01T00:00:00Z"),
  ]);
  assert.deepEqual(
    cols[2]!.leads.map((l) => l.tenantId),
    ["c", "b", "d", "a"],
  );
});

test("a stage this build does not know is left off the board", () => {
  const cols = pipelineColumns([lead("x", "won", "2026-10-01T00:00:00Z")]);
  assert.ok(cols.every((c) => c.leads.length === 0));
});

test("a saved view word reads board, anything else the list", () => {
  assert.equal(parseLeadsView("board"), "board");
  assert.equal(parseLeadsView("grid"), "list");
  assert.equal(parseLeadsView(null), "list");
});
