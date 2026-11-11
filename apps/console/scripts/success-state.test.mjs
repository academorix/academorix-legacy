#!/usr/bin/env node
/* T14: the shared success state's outcome, counts and countdown are pure. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  autoDismisses,
  shownCounts,
  successOutcome,
  tick,
} from "../src/components/platform/success-state-model.ts";

test("the outcome reads from the failures", () => {
  assert.equal(successOutcome(undefined), "done");
  assert.equal(successOutcome({ created: 3, failed: 0 }), "done");
  assert.equal(successOutcome({ created: 3, failed: 1 }), "partial");
  assert.equal(successOutcome({ updated: 2, failed: 1 }), "partial");
  assert.equal(successOutcome({ created: 0, failed: 2 }), "failed");
});

test("only a step where nothing failed closes itself", () => {
  assert.equal(autoDismisses({ created: 3 }, 10), true);
  assert.equal(autoDismisses({ created: 3, failed: 1 }, 10), false);
  assert.equal(autoDismisses({ created: 3 }, 0), false);
});

test("counts keep a fixed order and drop empty ones except created", () => {
  assert.deepEqual(shownCounts({ failed: 1, skipped: 0, created: 0, updated: 2 }), [
    "created",
    "updated",
    "failed",
  ]);
  assert.deepEqual(shownCounts(undefined), []);
});

test("the countdown holds while hidden and stops at zero", () => {
  assert.equal(tick(5, true), 4);
  assert.equal(tick(5, false), 5);
  assert.equal(tick(0, true), 0);
});
