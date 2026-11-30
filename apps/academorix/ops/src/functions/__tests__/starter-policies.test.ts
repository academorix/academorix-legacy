import assert from "node:assert/strict";
import { test } from "node:test";

import { previewOf, servingOf, startText, unknownWords } from "../starter-policies.function.ts";

test("the preview fills the known words from the sample academy and leaves others as typed", () => {
  const out = previewOf("Terms of {academyName}{inCountry}. Fees in {currency}. {nope}");
  assert.equal(
    out,
    "Terms of Northside Football Academy in United Arab Emirates. Fees in AED. {nope}",
  );
  assert.equal(previewOf("no words here"), "no words here");
});

test("unknown words are listed once, known ones never", () => {
  const known = ["academyName", "currency"];
  assert.deepEqual(unknownWords("{academyName} {x} {x} {currency} {y}", known), ["x", "y"]);
  assert.deepEqual(unknownWords("plain {academyName}", known), []);
});

test("a kind is served from its approved version, else from the seed", () => {
  assert.equal(servingOf({ active: null }), "seed");
  assert.equal(servingOf({ active: { body: "x" } }), "approved");
});

test("the editor opens with the draft, else the approved text, else the seed", () => {
  const seed = "seed";
  assert.equal(startText({ draft: { body: "d" }, active: { body: "a" }, seed }), "d");
  assert.equal(startText({ draft: null, active: { body: "a" }, seed }), "a");
  assert.equal(startText({ draft: null, active: null, seed }), "seed");
});
