import assert from "node:assert/strict";
import { test } from "node:test";

import { segmentFits } from "../segment-fit.function.ts";

test("equal parts: the widest label times the count must fit", () => {
  assert.equal(segmentFits({ widths: [80, 80, 80], available: 240, equalParts: true }), true);
  assert.equal(segmentFits({ widths: [60, 120, 60], available: 360, equalParts: true }), true);
  assert.equal(segmentFits({ widths: [60, 120, 60], available: 359, equalParts: true }), false);
});

test("natural widths: the sum must fit", () => {
  assert.equal(segmentFits({ widths: [60, 120, 60], available: 240, equalParts: false }), true);
  assert.equal(segmentFits({ widths: [60, 120, 60], available: 239, equalParts: false }), false);
});

test("unmeasured or empty counts as fitting", () => {
  assert.equal(segmentFits({ widths: [500], available: 0, equalParts: true }), true);
  assert.equal(segmentFits({ widths: [], available: 10, equalParts: true }), true);
});
