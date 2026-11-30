import assert from "node:assert/strict";
import { test } from "node:test";
import { commands } from "../../src/core/commands/index.mjs";

test("every registry entry loads a command that matches its group and name", async () => {
  for (const entry of commands) {
    const { default: def } = await entry.load();
    assert.equal(def.group, entry.group, `${entry.group} ${entry.name}`);
    assert.equal(def.name, entry.name, `${entry.group} ${entry.name}`);
    assert.equal(def.summary, entry.summary, `${entry.group} ${entry.name}`);
  }
});
