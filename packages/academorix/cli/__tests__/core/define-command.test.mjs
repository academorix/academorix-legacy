import assert from "node:assert/strict";
import { test } from "node:test";
import { defineCommand } from "../../src/core/functions/define-command.function.mjs";

test("accepts a kebab-case command", () => {
  const def = { group: "structure", name: "move-units", summary: "s", run() {} };
  assert.equal(defineCommand(def), def);
});

test("rejects bad names and missing parts", () => {
  assert.throws(
    () => defineCommand({ group: "Structure", name: "x", summary: "s", run() {} }),
    /kebab-case/,
  );
  assert.throws(
    () => defineCommand({ group: "a", name: "x_y", summary: "s", run() {} }),
    /kebab-case/,
  );
  assert.throws(() => defineCommand({ group: "a", name: "x", summary: "", run() {} }), /summary/);
  assert.throws(() => defineCommand({ group: "a", name: "x", summary: "s" }), /run function/);
});
