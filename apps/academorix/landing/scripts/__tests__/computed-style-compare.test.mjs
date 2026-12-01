/**
 * Browserless guardrail for the proof tool `scripts/computed-style-compare.mjs`: the compare side must
 * pass identical records, name the first differing property of a changed element, honour the ignore
 * list, and flag a missing element or file. Fixtures are built in memory and in a temp folder; no
 * browser, no network.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  PROPS,
  compareRecords,
  firstFieldDifference,
  readFolder,
  recordName,
  report,
} from "../computed-style-compare.mjs";

const rec = (over = {}, rect = "0,0,100,20", pseudo = "") => {
  const v = PROPS.map((p) => over[p] ?? "x");
  return v.join("|") + "|" + rect + pseudo;
};

test("recordName turns a route and a width into a file name", () => {
  assert.equal(recordName("/ar/about", 390), "_ar_about__390.json");
  assert.equal(recordName("/", 1440), "___1440.json");
});

test("identical records are identical", () => {
  const a = { "p.json": { body: rec(), "body>div:1": rec({ color: "red" }) } };
  const r = compareRecords(a, structuredClone(a));
  assert.equal(r.differences.length, 0);
  assert.equal(r.total, 2);
  assert.equal(report(r).code, 0);
});

test("a changed property is named with both values", () => {
  const d = firstFieldDifference(rec({ "font-size": "14px" }), rec({ "font-size": "15px" }));
  assert.deepEqual(d, { property: "font-size", a: "14px", b: "15px" });
  const r = compareRecords(
    { "p.json": { body: rec() } },
    { "p.json": { body: rec({ "line-height": "1.3" }) } },
  );
  assert.equal(r.differences[0].property, "line-height");
  const out = report(r);
  assert.equal(out.code, 1);
  assert.match(out.text, /p\.json body\n {2}line-height/);
});

test("a moved element (rect) and a pseudo-element change are caught", () => {
  assert.equal(
    firstFieldDifference(rec({}, "0,0,100,20"), rec({}, "0,0,100,24")).property,
    "rect.height",
  );
  const pseudoA = "||::after" + PROPS.map(() => "y").join("|");
  const pseudoB = "||::after" + PROPS.map((p) => (p === "color" ? "z" : "y")).join("|");
  assert.equal(
    firstFieldDifference(rec({}, "0,0,1,1", pseudoA), rec({}, "0,0,1,1", pseudoB)).property,
    "::after color",
  );
});

test("a missing element, a new element and a missing file are differences", () => {
  const r = compareRecords(
    { "p.json": { body: rec(), "body>a:1": rec() } },
    { "p.json": { body: rec() }, "q.json": {} },
  );
  assert.equal(r.differences.length, 1);
  assert.equal(r.differences[0].property, "(element missing)");
  assert.deepEqual(r.missingFiles, ["q.json"]);
  assert.equal(report(r).code, 1);
});

test("the ignore list skips listed elements only", () => {
  const a = { "p.json": { body: rec(), "body>b:1": rec({ color: "1" }) } };
  const b = { "p.json": { body: rec(), "body>b:1": rec({ color: "2" }) } };
  assert.equal(compareRecords(a, b, { "p.json": ["body>b:1"] }).differences.length, 0);
  assert.equal(compareRecords(a, b, { "p.json": ["body"] }).differences.length, 1);
});

test("the command line exits 0 on identical folders and 1 on a difference", () => {
  const dir = mkdtempSync(join(tmpdir(), "csc-"));
  try {
    const mk = (name, color) => {
      const folder = join(dir, name);
      mkdirSync(folder);
      writeFileSync(join(folder, "_x__390.json"), JSON.stringify({ body: rec({ color }) }));
    };
    mk("a", "1");
    mk("b", "1");
    mk("c", "2");
    const tool = fileURLToPath(new URL("../computed-style-compare.mjs", import.meta.url));
    const same = spawnSync(process.execPath, [tool, "compare", join(dir, "a"), join(dir, "b")], {
      encoding: "utf8",
    });
    assert.equal(same.status, 0, same.stdout + same.stderr);
    assert.match(same.stdout, /IDENTICAL/);
    const diff = spawnSync(process.execPath, [tool, "compare", join(dir, "a"), join(dir, "c")], {
      encoding: "utf8",
    });
    assert.equal(diff.status, 1);
    assert.match(diff.stdout, /color/);
    assert.equal(Object.keys(readFolder(join(dir, "a"))).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("record refuses a base that is not localhost", () => {
  const tool = fileURLToPath(new URL("../computed-style-compare.mjs", import.meta.url));
  const r = spawnSync(
    process.execPath,
    [tool, "record", "--base", "https://academorix.com", "--out", join(tmpdir(), "csc-never")],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /localhost/);
});
