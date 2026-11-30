import assert from "node:assert/strict";
import { test } from "node:test";
import { createRegistry } from "../../src/core/functions/registry.function.mjs";

const entry = (group, name) => ({ group, name, summary: "s", load: async () => ({}) });

test("finds a command and lists groups sorted", () => {
  const r = createRegistry([entry("b", "x"), entry("a", "y"), entry("a", "z")]);
  assert.equal(r.find("a", "y")?.name, "y");
  assert.equal(r.find("a", "nope"), undefined);
  assert.deepEqual(r.groups(), ["a", "b"]);
  assert.deepEqual(
    r.inGroup("a").map((e) => e.name),
    ["y", "z"],
  );
});

test("refuses a duplicate command", () => {
  assert.throws(() => createRegistry([entry("a", "x"), entry("a", "x")]), /duplicate command: a x/);
});
