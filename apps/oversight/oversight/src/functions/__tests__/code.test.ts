import assert from "node:assert/strict";
import { test } from "node:test";

import { codeCells, codeGroups, groupStarts, withSeparators } from "../code.function.ts";

test("a code is split into the groups it is written in", () => {
  assert.deepEqual(codeGroups("NYSA-DEMO-•••• 41K"), ["NYSA", "DEMO", "••••", "41K"]);
});

test("each group starts where the one before it ended", () => {
  assert.deepEqual(groupStarts(["NYSA", "DEMO", "••••", "41K"]), [0, 4, 8, 12]);
  assert.deepEqual(groupStarts(codeGroups("ABC-DE")), [0, 3]);
  assert.deepEqual(groupStarts([]), []);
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

test("a code pasted with Arabic-Indic or Persian digits reads as the same code (FS-1)", () => {
  assert.equal(codeCells("NYSA-DEMO-\u0667Q\u0664K-\u0664\u0661K"), "NYSADEMO7Q4K41K");
  assert.equal(codeCells("NYSA-DEMO-\u06F7Q\u06F4K-\u06F4\u06F1K"), "NYSADEMO7Q4K41K");
});
