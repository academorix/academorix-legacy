import assert from "node:assert/strict";
import { test } from "node:test";
import { percentile } from "../../src/core/scripts/deploy/load-test.script.mjs";

test("percentile uses nearest rank", () => {
  const s = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(s, 95), 95);
  assert.equal(percentile(s, 50), 50);
  assert.equal(percentile([7], 99), 7);
  assert.ok(Number.isNaN(percentile([], 95)));
});
