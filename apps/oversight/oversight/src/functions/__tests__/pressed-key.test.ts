import assert from "node:assert/strict";
import { test } from "node:test";

import { pressedKey } from "../pressed-key.function.ts";

test("a press on a row that was not selected is that row", () => {
  assert.equal(pressedKey(new Set(), new Set(["a"])), "a");
  assert.equal(pressedKey(new Set(["a"]), new Set(["b"])), "b");
});

test("a press on the selected row, which empties the selection, is that row", () => {
  assert.equal(pressedKey(new Set(["a"]), new Set()), "a");
});

test("numbers from the list are read as words", () => {
  assert.equal(pressedKey(new Set(), new Set([7])), "7");
});

test("no change and select all say nothing", () => {
  assert.equal(pressedKey(new Set(["a"]), new Set(["a"])), undefined);
  assert.equal(pressedKey(new Set(), new Set()), undefined);
  assert.equal(pressedKey(new Set(["a"]), "all"), undefined);
});
