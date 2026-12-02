import assert from "node:assert/strict";
import { test } from "node:test";

import { noteMissing, noteToSend } from "../decision-model";

test("a required note blocks when empty or blank", () => {
  assert.equal(noteMissing(true, ""), true);
  assert.equal(noteMissing(true, "   "), true);
  assert.equal(noteMissing(true, " why "), false);
});

test("an optional note never blocks", () => {
  assert.equal(noteMissing(false, ""), false);
});

test("the note is trimmed before it is sent", () => {
  assert.equal(noteToSend("  too late \n"), "too late");
});
