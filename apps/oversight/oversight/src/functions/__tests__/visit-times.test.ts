import assert from "node:assert/strict";
import { test } from "node:test";

import {
  OUTLIER_FILTERS,
  percentOfUsual,
  timesQuery,
  timesViewOf,
  usualSeconds,
} from "../visit-times.function.ts";

test("the address asks for one of the two outlier filters, or for every visit", () => {
  assert.deepEqual([...OUTLIER_FILTERS], ["short", "long"]);
  assert.deepEqual(timesViewOf({ outlier: "short" }), { outlier: "short" });
  assert.deepEqual(timesViewOf({ outlier: "long" }), { outlier: "long" });
  assert.deepEqual(timesViewOf({ outlier: "huge" }), { outlier: null });
  assert.deepEqual(timesViewOf({ outlier: null }), { outlier: null });
});

test("the query carries the filter and nothing else", () => {
  assert.deepEqual(timesQuery({ outlier: null }), {});
  assert.deepEqual(timesQuery({ outlier: "long" }), { outlier: "long" });
});

test("a ratio is a whole percent of the usual time, or none while nothing was on site", () => {
  assert.equal(percentOfUsual(1), 100);
  assert.equal(percentOfUsual(1.25), 125);
  assert.equal(percentOfUsual(0.5), 50);
  assert.equal(percentOfUsual(null), null);
  assert.equal(percentOfUsual(Number.NaN), null);
  assert.equal(percentOfUsual(Number.POSITIVE_INFINITY), null);
});

test("the usual time of a pack is its minutes in seconds, never negative", () => {
  assert.equal(usualSeconds(45), 2700);
  assert.equal(usualSeconds(0), 0);
  assert.equal(usualSeconds(-5), 0);
});
