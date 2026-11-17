#!/usr/bin/env node
/* Tests for the ratchet / lock rules in console-bundle-budget.mjs (node:test). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { effective, lock, PANE_CHUNK, ratchet, venue3d } from "./console-bundle-budget.mjs";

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

test("venue3d sums the gzip of the JS chunks that hold three.js and finds none in the first load", () => {
  const files = [
    { name: "index-a.js", gzip: 500_000, initial: true, three: false },
    { name: "index-a.css", gzip: 10_000, initial: true, three: false },
    { name: "live-3d-pane-b.js", gzip: 90_000, initial: false, three: true },
    { name: "three-c.js", gzip: 150_000, initial: false, three: true },
    { name: "map-d.js", gzip: 200_000, initial: false, three: false },
  ];
  const r = venue3d(files);
  assert.deepEqual(r.entryLeaks, []);
  assert.deepEqual(r.names, ["live-3d-pane-b.js", "three-c.js"]);
  assert.equal(r.gzip, 240_000);
});

test("venue3d names every first-load file that holds three.js", () => {
  const files = [
    { name: "index-a.js", gzip: 700_000, initial: true, three: true },
    { name: "preload-b.js", gzip: 5_000, initial: true, three: false },
    { name: "three-c.js", gzip: 150_000, initial: false, three: true },
  ];
  const r = venue3d(files);
  assert.deepEqual(r.entryLeaks, ["index-a.js"]);
  assert.equal(r.gzip, 850_000);
});

test("venue3d ignores a stylesheet and reports nothing when no chunk holds three.js", () => {
  const r = venue3d([
    { name: "a.js", gzip: 1, initial: true, three: false },
    { name: "a.css", gzip: 1, initial: true, three: true },
  ]);
  assert.deepEqual(r, { entryLeaks: [], names: [], gzip: 0, panes: [] });
});

test("the budget file carries a venue3d limit", () => {
  const budget = JSON.parse(
    readFileSync(new URL("./console-bundle-budget.json", import.meta.url), "utf8"),
  );
  assert.equal(typeof budget.venue3dGzip, "number");
  assert.ok(budget.venue3dGzip > 0);
});

test("venue3d lists the lazy 3D pane chunks, so a pane with no three.js in it can be told from no pane", () => {
  const r = venue3d([
    { name: "live-3d-pane-AbC123.js", gzip: 10, initial: false, three: false },
    { name: "index-xyz.js", gzip: 99, initial: true, three: false },
  ]);
  assert.deepEqual(r.panes, ["live-3d-pane-AbC123.js"]);
  assert.deepEqual(r.names, []);
  assert.equal(PANE_CHUNK.test("wall-3d-pane-9f8e.js"), true);
  assert.equal(PANE_CHUNK.test("venue-plan-1a2b.js"), false);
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
