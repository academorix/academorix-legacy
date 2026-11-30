// node --test packages/academorix/cli/__tests__/deploy/check-worker-size.test.mjs  (also in pnpm academorix test ci)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  DEFAULT_MAX_KIB,
  DEFAULT_MAX_SOURCEMAP_KIB,
  budgetKiB,
  parseTotal,
  sourceMapKiB,
  verdict,
} from "../../src/core/scripts/deploy/check-worker-size.script.mjs";

const MiB = 1024; // in KiB
const budgets = { maxKiB: DEFAULT_MAX_KIB, maxMapKiB: DEFAULT_MAX_SOURCEMAP_KIB };

test("the defaults stay under Cloudflare's limits: 50 of 64 MiB, 55 of 60 MiB", () => {
  assert.equal(DEFAULT_MAX_KIB, 50 * MiB);
  assert.equal(DEFAULT_MAX_SOURCEMAP_KIB, 55 * MiB);
});

test("reads wrangler's Total Upload line", () => {
  assert.deepEqual(parseTotal("x\nTotal Upload: 49621.14 KiB / gzip: 10228.62 KiB\n"), {
    raw: 49621.14,
    gzip: 10228.62,
  });
  assert.equal(parseTotal("no total here"), null);
});

test("a budget is a positive number of KiB; unset takes the default", () => {
  assert.equal(budgetKiB(undefined, 56320), 56320);
  assert.equal(budgetKiB("1024", 56320), 1024);
  assert.equal(budgetKiB("0", 56320), null);
  assert.equal(budgetKiB("-5", 56320), null);
  assert.equal(budgetKiB("lots", 56320), null);
});

test("sums every .map file the dry run wrote, nested ones too, and nothing else", () => {
  const dir = mkdtempSync(join(tmpdir(), "worker-size-test-"));
  try {
    writeFileSync(join(dir, "worker.js"), Buffer.alloc(4096));
    writeFileSync(join(dir, "worker.js.map"), Buffer.alloc(3072));
    mkdirSync(join(dir, "chunks"));
    writeFileSync(join(dir, "chunks", "a.js.map"), Buffer.alloc(1024));
    writeFileSync(join(dir, "README.md"), "dry run");
    assert.equal(sourceMapKiB(dir), 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no .map files (upload_source_maps: false) is 0 KiB", () => {
  const dir = mkdtempSync(join(tmpdir(), "worker-size-test-"));
  try {
    writeFileSync(join(dir, "worker.js"), "export default {}");
    assert.equal(sourceMapKiB(dir), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails the landing as it was on 27 Nov: Worker in budget, 62.2 MiB of maps", () => {
  const r = verdict({
    appDir: "apps/academorix/landing",
    total: { raw: 49621.14, gzip: 10228.62 },
    mapKiB: 63709.5,
    ...budgets,
  });
  assert.equal(r.ok, false);
  assert.equal(r.lines[0].ok, true);
  assert.equal(r.lines[1].ok, false);
  assert.match(
    r.lines[1].text,
    /SOURCE MAPS OVER BUDGET — apps\/academorix\/landing: 62\.2 MiB .*\(budget 55\.0/,
  );
  assert.match(r.lines[1].text, /upload_source_maps/);
});

test("passes the landing without uploaded maps", () => {
  const r = verdict({
    appDir: "apps/academorix/landing",
    total: { raw: 49621.14, gzip: 10228.62 },
    mapKiB: 0,
    ...budgets,
  });
  assert.equal(r.ok, true);
  assert.match(r.lines[1].text, /ok — apps\/academorix\/landing: no source maps uploaded/);
});

test("passes maps up to the budget and fails one KiB over", () => {
  const at = verdict({ appDir: "a", total: { raw: 1, gzip: 1 }, mapKiB: 55 * MiB, ...budgets });
  assert.equal(at.ok, true);
  const over = verdict({
    appDir: "a",
    total: { raw: 1, gzip: 1 },
    mapKiB: 55 * MiB + 1,
    ...budgets,
  });
  assert.equal(over.ok, false);
});

test("the Worker budget still fails on its own", () => {
  const r = verdict({ appDir: "a", total: { raw: 51201, gzip: 9000 }, mapKiB: 0, ...budgets });
  assert.equal(r.ok, false);
  assert.match(r.lines[0].text, /OVER BUDGET — a: 50\.0 MiB uncompressed \(budget 50\.0/);
  assert.equal(r.lines[1].ok, true);
});
