#!/usr/bin/env node
/* Spec 054 B7 (Req 9.3): a signed-in console honours `?workspace=` only for the caller's own academies. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  hintSwitchTarget,
  withoutWorkspaceHint,
} from "../../src/functions/workspace-hint.function.ts";

const falcons = { tenant: { id: "ten_1", slug: "falcons", name: "Falcons Academy" } };
const eagles = { tenant: { id: "ten_2", slug: "eagles", name: "Eagles FC" } };
const mine = [falcons, eagles];

test("a hint naming another of my academies offers that academy", () => {
  assert.deepEqual(hintSwitchTarget("eagles", mine, "ten_1"), eagles.tenant);
  assert.deepEqual(hintSwitchTarget("  EAGLES ", mine, "ten_1"), eagles.tenant);
});

test("the active academy, an empty hint or no hint asks nothing", () => {
  assert.equal(hintSwitchTarget("falcons", mine, "ten_1"), null);
  assert.equal(hintSwitchTarget("", mine, "ten_1"), null);
  assert.equal(hintSwitchTarget(null, mine, "ten_1"), null);
});

test("an academy I don't belong to is ignored, the same as one that doesn't exist", () => {
  assert.equal(hintSwitchTarget("sharks", mine, "ten_1"), null);
  assert.equal(hintSwitchTarget("eagles", [falcons], "ten_1"), null);
  // A tenant id is never accepted in place of a slug.
  assert.equal(hintSwitchTarget("ten_2", mine, "ten_1"), null);
});

test("dropping the hint keeps every other param", () => {
  assert.equal(
    withoutWorkspaceHint("?refund=ref_9&workspace=eagles&x=1").toString(),
    "refund=ref_9&x=1",
  );
  assert.equal(withoutWorkspaceHint("workspace=eagles").toString(), "");
});
