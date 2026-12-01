import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/refs in CreateFlow: the form's "unsaved changes" flag read `done.current` while rendering.
 * A successful submit now also sets a `finished` state, which the render reads; the ref stays for
 * the draft effects, whose cleanup must read it synchronously when the flow closes.
 */
const src = readFileSync(
  new URL("../../src/components/dashboard/flows/create-flow.tsx", import.meta.url),
  "utf8",
);

test("the render reads the finished state, never the ref", () => {
  assert.match(src, /isDirty=\{dirty && !finished\}/);
  assert.doesNotMatch(src, /isDirty=\{[^}]*done\.current/);
});

test("a successful submit sets both, together", () => {
  assert.match(src, /done\.current = true;\s*setFinished\(true\);/);
});

test("the draft cleanup still reads the ref", () => {
  assert.match(src, /if \(!done\.current\) flush\(\);/);
});
