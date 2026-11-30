#!/usr/bin/env node
/* T18: previous / next in a record drawer follows the list's current order. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  pagerPosition,
  publishListOrder,
  readListOrder,
  sameOrder,
  subscribeListOrders,
  swapPathId,
  withdrawListOrder,
} from "../../src/components/dashboard/drawer/record-order.ts";

test("position, previous and next come from the list's order", () => {
  assert.deepEqual(pagerPosition(["a", "b", "c"], "b"), {
    index: 2,
    total: 3,
    prev: "a",
    next: "c",
  });
  assert.deepEqual(pagerPosition(["a", "b"], "a"), {
    index: 1,
    total: 2,
    prev: undefined,
    next: "b",
  });
  assert.equal(pagerPosition(["a"], "z"), null);
  assert.equal(pagerPosition(undefined, "a"), null);
  assert.equal(pagerPosition(["a"], null), null);
});

test("a list publishes once per order and only its owner withdraws it", () => {
  const owner = Symbol("teams");
  let calls = 0;
  const off = subscribeListOrders(() => calls++);
  publishListOrder("t", ["a", "b"], owner);
  publishListOrder("t", ["a", "b"], owner);
  assert.equal(calls, 1);
  publishListOrder("t", ["b", "a"], owner);
  assert.deepEqual(readListOrder("t"), ["b", "a"]);
  withdrawListOrder("t", Symbol("other"));
  assert.ok(readListOrder("t"));
  withdrawListOrder("t", owner);
  assert.equal(readListOrder("t"), undefined);
  off();
  assert.equal(sameOrder(undefined, []), false);
});

test("the route for another record swaps only the id segment", () => {
  assert.equal(swapPathId("/teams/t1/edit", "t1", "t2"), "/teams/t2/edit");
  assert.equal(swapPathId("/people/staff/s1", "s1", "s9"), "/people/staff/s9");
  assert.equal(swapPathId("/teams/t10/edit", "t1", "t2"), "/teams/t10/edit");
});
