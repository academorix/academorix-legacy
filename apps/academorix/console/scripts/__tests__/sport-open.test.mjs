import assert from "node:assert/strict";
import { test } from "node:test";

import { chosenAges, initiallyOpen } from "../../src/components/onboarding/sport-open.ts";

test("up to three sports start open, more start collapsed with the first open", () => {
  assert.deepEqual(initiallyOpen(["a", "b", "c"]), ["a", "b", "c"]);
  assert.deepEqual(initiallyOpen(["a", "b", "c", "d"]), ["a"]);
  assert.deepEqual(initiallyOpen([]), []);
});

test("chosen ages keep the template order", () => {
  assert.deepEqual(chosenAges(["U8", "U10", "U12"], ["U12", "U8"]), ["U8", "U12"]);
});
