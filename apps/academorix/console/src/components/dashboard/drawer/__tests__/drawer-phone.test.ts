import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PHONE_REST_POINTS,
  phoneLayerSize,
  phoneRestPoints,
  replacesSecond,
} from "../drawer-model.ts";

test("a phone sheet has three rest points, a form only the full one", () => {
  assert.deepEqual([...PHONE_REST_POINTS], [0.35, 0.6, 1]);
  assert.deepEqual([...phoneRestPoints(false)], [0.35, 0.6, 1]);
  assert.deepEqual([...phoneRestPoints(true)], [1]);
});

test("two deep on a phone: the third replaces the second", () => {
  assert.equal(replacesSecond(1), false);
  assert.equal(replacesSecond(2), false);
  assert.equal(replacesSecond(3), true);
  assert.equal(phoneLayerSize(3, false, "md"), "full");
  assert.equal(phoneLayerSize(2, true, "md"), "full");
  assert.equal(phoneLayerSize(2, false, "md"), "md");
});
