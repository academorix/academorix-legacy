#!/usr/bin/env node
/* Tests for the ratchet / lock rules in oversight-bundle-budget.mjs (node:test). */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effective,
  lock,
  ratchet,
} from "../../src/core/scripts/check/oversight-bundle-budget.script.mjs";

const base = {
  version: "0.0.1",
  initialGzip: 1_000_000,
  totalGzip: 3_000_000,
  largestChunkGzip: 700_000,
  history: [],
};

test("ratchet leaves the budget alone while the version is unchanged", () => {
  assert.equal(ratchet(base, "0.0.1", "2026-10-18"), base);
});

test("ratchet lowers only the initial budget by 5% on a new version and records it", () => {
  const next = ratchet(base, "0.1.0", "2026-10-19");
  assert.equal(next.version, "0.1.0");
  assert.equal(next.initialGzip, 950_000);
  assert.equal(next.totalGzip, base.totalGzip);
  assert.equal(next.largestChunkGzip, base.largestChunkGzip);
  assert.equal(next.history.length, 1);
  assert.equal(next.history[0].initialGzip, 950_000);
});

test("ratchet compounds across releases", () => {
  const twice = ratchet(ratchet(base, "0.1.0", "d"), "0.2.0", "d");
  assert.equal(twice.initialGzip, 902_500);
});

test("lock tightens to the measured size rounded up to a whole KiB", () => {
  const next = lock(base, 900_001, "d");
  assert.equal(next.initialGzip, 879 * 1024);
  assert.equal(next.history.length, 1);
});

test("lock never raises the budget", () => {
  assert.equal(lock(base, 1_200_000, "d"), base);
});

const temporary = {
  until: "2026-12-15",
  restore: { initialGzip: 900_000, totalGzip: 2_800_000 },
};

test("a temporary budget holds its limits through its end date, then the restore values return", () => {
  const b = { ...base, initialGzip: 1_100_000, totalGzip: 3_200_000, temporary };
  assert.equal(effective(b, "2026-11-17").initialGzip, 1_100_000);
  assert.equal(effective(b, "2026-12-15").totalGzip, 3_200_000);
  const after = effective(b, "2026-12-16");
  assert.equal(after.initialGzip, 900_000);
  assert.equal(after.totalGzip, 2_800_000);
  assert.equal(after.largestChunkGzip, 700_000);
});

test("a budget without a temporary block is unchanged", () => {
  assert.equal(effective(base, "2030-01-01"), base);
});

test("a temporary block without a valid end date or restore values fails closed (throws)", () => {
  const ok = { until: "2026-12-15", restore: { initialGzip: 900_000, totalGzip: 2_800_000 } };
  for (const t of [
    { ...ok, until: undefined },
    { ...ok, until: "15 Dec 2026" },
    { ...ok, until: "2026-13-40" },
    { ...ok, until: "2026-02-30" },
    { until: ok.until },
    { ...ok, restore: { initialGzip: 900_000 } },
    { ...ok, restore: { initialGzip: "900000", totalGzip: 2_800_000 } },
    { ...ok, restore: { initialGzip: 0, totalGzip: 2_800_000 } },
  ])
    assert.throws(() => effective({ ...base, temporary: t }, "2026-11-17"), /temporary budget/);
});
