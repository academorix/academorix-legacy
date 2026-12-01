#!/usr/bin/env node
/*
 * Settings → General → Units (`units.system`, X.46): the wearable formatters in both systems.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { formatDistance, formatSpeed } from "../../src/components/dashboard/footbar/units.ts";

test("metric is the default: km / m and km/h", () => {
  assert.equal(formatDistance(6420), "6.42 km");
  assert.equal(formatDistance(850), "850 m");
  assert.equal(formatSpeed(8.4), "30.2 km/h");
  assert.equal(formatDistance(null), "—");
});

test("imperial: mi / yd and mph from the same SI values", () => {
  assert.equal(formatDistance(6420, "imperial"), "3.99 mi");
  assert.equal(formatDistance(850, "imperial"), "930 yd");
  assert.equal(formatSpeed(8.4, "imperial"), "18.8 mph");
  assert.equal(formatSpeed(undefined, "imperial"), "—");
});
