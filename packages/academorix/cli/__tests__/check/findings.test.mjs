// node --test packages/academorix/cli/__tests__/check/findings.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  finding,
  report,
  sortFindings,
  summarize,
  toJson,
  toText,
} from "../../src/core/check/functions/findings.function.mjs";

const a = finding({
  check: "b-check",
  rule: "r1",
  severity: "error",
  path: "x.ts",
  line: 3,
  message: "m1",
});
const b = finding({ check: "a-check", rule: "r2", message: "m2", fix: "do this", fixable: true });
const c = finding({
  check: "b-check",
  rule: "r0",
  severity: "info",
  path: "x.ts",
  line: 1,
  message: "m3",
});

test("a finding has every field, with report-only defaults", () => {
  assert.deepEqual(b, {
    check: "a-check",
    rule: "r2",
    severity: "warn",
    path: null,
    line: null,
    message: "m2",
    fix: "do this",
    fixable: true,
    blocking: false,
  });
});

test("a half-filled finding is refused", () => {
  assert.throws(() => finding({ rule: "r", message: "m" }), /check is required/);
  assert.throws(() => finding({ check: "c", message: "m" }), /rule is required/);
  assert.throws(() => finding({ check: "c", rule: "r" }), /message is required/);
  assert.throws(
    () => finding({ check: "c", rule: "r", message: "m", severity: "fatal" }),
    /severity/,
  );
  assert.throws(() => finding({ check: "c", rule: "r", message: "m", line: 0 }), /line/);
});

test("order is stable whatever order the check found things in", () => {
  const order = (l) => sortFindings(l).map((f) => f.message);
  assert.deepEqual(order([a, b, c]), ["m2", "m3", "m1"]);
  assert.deepEqual(order([c, a, b]), ["m2", "m3", "m1"]);
});

test("the JSON document carries a version and a summary, and is byte-stable", () => {
  const doc = JSON.parse(toJson([a, b, c]));
  assert.equal(doc.version, 1);
  assert.deepEqual(doc.summary, { total: 3, error: 1, warn: 1, info: 1, blocking: 0, fixable: 1 });
  assert.equal(toJson([a, b, c]), toJson([c, b, a]));
});

test("text output groups by check and caps the lines per check", () => {
  const text = toText([a, b, c], { limit: 1 });
  assert.match(text, /^a-check: 1 finding\n {2}warn r2: m2 Fix: do this\nb-check: 2 findings\n/);
  assert.match(text, /… 1 more/);
  assert.match(text, /total 3: 1 error, 1 warn, 1 info; 0 blocking\n$/);
  assert.equal(toText([]), "no findings\n");
});

test("report-only: errors do not fail the run; a blocking finding or --strict does", () => {
  const sink = () => {};
  assert.equal(report([a, b, c], { argv: [], write: sink }), 0);
  assert.equal(report([a], { argv: ["--strict"], write: sink }), 1);
  assert.equal(report([b], { argv: ["--strict"], write: sink }), 0);
  assert.equal(report([{ ...b, blocking: true }], { argv: [], write: sink }), 1);
  let out = "";
  report([a], { argv: ["--format", "json"], write: (s) => (out += s) });
  assert.equal(JSON.parse(out).findings.length, 1);
  assert.equal(summarize([a]).error, 1);
});
