#!/usr/bin/env node
/* Tests for the ratchet / lock rules in oversight-bundle-budget.mjs (node:test). */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effective,
  lock,
  perUser,
  ratchet,
  stringsChunk,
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

test("a strings chunk is read by its name: part, language (dashes kept), and nothing else", () => {
  assert.deepEqual(stringsChunk("strings-shell-en-CcKBgu5M.js"), { part: "shell", lang: "en" });
  assert.deepEqual(stringsChunk("strings-rest-pt-BR-B-gLYDCC.js"), { part: "rest", lang: "pt-BR" });
  assert.deepEqual(stringsChunk("strings-rest-zh-Hans-W1equ-FT.js"), {
    part: "rest",
    lang: "zh-Hans",
  });
  assert.equal(stringsChunk("oversight-map-DcSmwrDD.js"), null);
  assert.equal(stringsChunk("strings-rest-ar-B-gLYDCC.css"), null);
  assert.equal(stringsChunk("index-BZZGFgSI.js"), null);
});

test("per user is the app's code, English and the worst other language; the total keeps every language", () => {
  const sizes = new Map([
    ["index-AAAAAAAA.js", 600],
    ["cases-BBBBBBBB.js", 400],
    ["styles-CCCCCCCC.css", 50],
    ["strings-shell-en-DDDDDDDD.js", 10],
    ["strings-rest-en-EEEEEEEE.js", 140],
    ["strings-shell-ar-FFFFFFFF.js", 15],
    ["strings-rest-ar-GGGGGGGG.js", 170],
    ["strings-shell-ru-HHHHHHHH.js", 2],
    ["strings-rest-ru-IIIIIIII.js", 5],
  ]);
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  const p = perUser(sizes);
  assert.equal(p.code, 1050);
  assert.equal(p.english, 150);
  assert.deepEqual(p.worst, { lang: "ar", gzip: 185 });
  assert.equal(p.gzip, 1050 + 150 + 185);
  // Dropping the languages from the per-user number never lowers the total: the total is the sum of all files.
  assert.equal(total, 1050 + 150 + 185 + 7);
  assert.ok(p.gzip < total);
  assert.deepEqual(p.languages, [
    ["ar", 185],
    ["en", 150],
    ["ru", 7],
  ]);
});

test("per user for a build with only English is code plus English; with no strings chunks it is null", () => {
  const only = perUser(
    new Map([
      ["index-AAAAAAAA.js", 600],
      ["strings-shell-en-DDDDDDDD.js", 10],
      ["strings-rest-en-EEEEEEEE.js", 140],
    ]),
  );
  assert.equal(only.gzip, 750);
  assert.deepEqual(only.worst, { lang: "en", gzip: 0 });
  assert.equal(perUser(new Map([["index-AAAAAAAA.js", 600]])), null);
});
