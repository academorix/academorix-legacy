import assert from "node:assert/strict";
import { test } from "node:test";

import { codeCells, codeGroups, withSeparators } from "./code.ts";

test("a code is split into the groups it is written in", () => {
  assert.deepEqual(codeGroups("NYSA-DEMO-•••• 41K"), ["NYSA", "DEMO", "••••", "41K"]);
});

test("the cells are the letters and digits, in capitals", () => {
  assert.equal(codeCells("nysa-demo-7q4k-41k"), "NYSADEMO7Q4K41K");
});

test("the cells are put back with the separators the format is written with", () => {
  const format = "NYSA-DEMO-•••• 41K";
  assert.equal(withSeparators(format, codeCells(format)), format);
  assert.equal(withSeparators(format, "NYSADEMO7Q4K41K"), "NYSA-DEMO-7Q4K 41K");
  // A code not yet complete leaves no dangling separator.
  assert.equal(withSeparators(format, "NYSADE"), "NYSA-DE");
});
