import assert from "node:assert/strict";
import { test } from "node:test";

import { changeKey, LEVEL_KEY } from "./explain.ts";

const meta = { operatorOnly: false, planGate: null };
const base = { source: "Academy", editable: false, lockedBy: null };

test("the change sentence follows the server's editable first, then the reason it is not", () => {
  assert.equal(changeKey(meta, { ...base, editable: true }), "settings.fw.info.youCan");
  // Editable wins even when a lock or a gate is also present.
  assert.equal(
    changeKey(
      { operatorOnly: true, planGate: "pro" },
      { ...base, editable: true, lockedBy: "Academy" },
    ),
    "settings.fw.info.youCan",
  );
  assert.equal(changeKey(meta, { ...base, lockedBy: "Academy" }), "settings.fw.info.locked");
  assert.equal(changeKey({ ...meta, operatorOnly: true }, base), "settings.fw.info.operatorOnly");
  assert.equal(changeKey({ ...meta, planGate: "pro" }, base), "settings.fw.info.planGate");
  assert.equal(changeKey(meta, base), "settings.fw.info.noAccess");
});

test("every level a setting can be set at has its own word", () => {
  assert.deepEqual(Object.keys(LEVEL_KEY).sort(), ["node", "platform", "tenant", "user"]);
});
