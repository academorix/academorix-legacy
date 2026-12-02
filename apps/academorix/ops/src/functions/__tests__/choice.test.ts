import assert from "node:assert/strict";
import { test } from "node:test";

import { nextChoices } from "../choice.function.ts";

const options = [{ id: "a" }, { id: "b" }, { id: "c" }];

test("returns the pressed options in the options' order", () => {
  assert.deepEqual(nextChoices([], options, ["c", "a"]), ["a", "c"]);
  assert.deepEqual(nextChoices(["a", "c"], options, ["c"]), ["c"]);
});

test("keeps a value this build doesn't offer when another option changes", () => {
  assert.deepEqual(nextChoices(["a", "future"], options, ["a", "b"]), ["a", "b", "future"]);
  assert.deepEqual(nextChoices(["future", "a"], options, []), ["future"]);
});

test("keeps an unknown value even when the selection set leaves it out or repeats it", () => {
  assert.deepEqual(nextChoices(["x", "y", "x"], options, new Set(["b", "x"])), ["b", "x", "y"]);
});
