#!/usr/bin/env node
/* Tests for console-no-fixtures.mjs using node:test and temp directories. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/check/console-no-fixtures.script.mjs",
);

function run(dir) {
  const r = spawnSync(process.execPath, [script, "--dist", dir], {
    encoding: "utf8",
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

test("passes on a clean temp dir", () => {
  const dir = mkdtempSync(join(tmpdir(), "no-fixtures-clean-"));
  writeFileSync(join(dir, "index-abc.js"), "console.log('hello');\n");
  const r = run(dir);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes("no-fixtures: ok"), r.out);
  assert.ok(r.out.includes("1 files scanned"), r.out);
});

test("fails when a chunk contains the fixture sentinel", () => {
  const dir = mkdtempSync(join(tmpdir(), "no-fixtures-marker-"));
  writeFileSync(join(dir, "index-def.js"), 'const a = "__academorix_fixture_adapter__";');
  const r = run(dir);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes("__academorix_fixture_adapter__"), r.out);
});

test("fails when a file is named fixtures-x.js", () => {
  const dir = mkdtempSync(join(tmpdir(), "no-fixtures-name-"));
  writeFileSync(join(dir, "fixtures-x.js"), "export const x = 1;");
  const r = run(dir);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes("fixture (filename)"), r.out);
});

test("fails when a binary file contains demoPassword", () => {
  const dir = mkdtempSync(join(tmpdir(), "no-fixtures-binary-"));
  // Simulate binary content with marker
  const buf = Buffer.from("some binary data demoPassword more data");
  writeFileSync(join(dir, "bundle.hbc"), buf);
  const r = run(dir);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes("demoPassword"), r.out);
});

test("exits 2 for a missing dir", () => {
  const dir = join(tmpdir(), "no-fixtures-missing-" + Date.now());
  const r = run(dir);
  assert.equal(r.code, 2, r.out);
  assert.ok(r.out.includes("Missing:"), r.out);
});
