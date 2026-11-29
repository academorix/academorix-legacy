import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldAskOnEscape } from "../escape-model.ts";

test("dirty top layer: Escape asks", () => {
  assert.equal(shouldAskOnEscape(true, "Escape", null), true);
});
test("clean, stacked or prompting layer (not armed): Escape does not ask", () => {
  assert.equal(shouldAskOnEscape(false, "Escape", null), false);
});
test("other keys never ask", () => {
  assert.equal(shouldAskOnEscape(true, "Enter", null), false);
});
