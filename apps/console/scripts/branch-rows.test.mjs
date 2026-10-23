import assert from "node:assert/strict";
import { test } from "node:test";

import { branchRows } from "../src/components/onboarding/branch-rows.ts";

test("two branches with a city each create two rows and nothing is missing", () => {
  const r = branchRows(["Main", "Second Branch"], ["Dubai", "Dubai"], null);
  assert.deepEqual(r.rows, [
    { name: "Main", city: "Dubai" },
    { name: "Second Branch", city: "Dubai" },
  ]);
  assert.deepEqual(r.missing, []);
});

test("a named branch without a city is reported by row; blank rows are ignored", () => {
  const r = branchRows(["Main", "Second Branch", "  "], ["Dubai", " "], null);
  assert.deepEqual(r.missing, [1]);
  assert.equal(r.rows.length, 2);
});

test("the plan limit caps the rows", () => {
  assert.equal(branchRows(["A", "B"], ["x", "x"], 1).rows.length, 1);
});

test("the payload digest is stable and changes with the input", async () => {
  const { payloadDigest } = await import("../src/components/onboarding/branch-rows.ts");
  assert.equal(payloadDigest({ a: 1 }), payloadDigest({ a: 1 }));
  assert.notEqual(payloadDigest({ a: 1 }), payloadDigest({ a: 2 }));
});
