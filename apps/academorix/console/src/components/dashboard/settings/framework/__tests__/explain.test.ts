import assert from "node:assert/strict";
import { test } from "node:test";

import { changeKey, LEVEL_KEY } from "../explain.ts";

const meta = { operatorOnly: false };
const base = { source: "Academy", editable: false, lockedBy: null, planBlocked: false };

test("the change sentence follows the server's editable first, then the reason it is not", () => {
  assert.equal(changeKey(meta, { ...base, editable: true }), "settings.fw.info.youCan");
  // Editable wins even when a lock or a plan block is also present.
  assert.equal(
    changeKey(
      { operatorOnly: true },
      { ...base, editable: true, lockedBy: "Academy", planBlocked: true },
    ),
    "settings.fw.info.youCan",
  );
  assert.equal(changeKey(meta, { ...base, lockedBy: "Academy" }), "settings.fw.info.locked");
  assert.equal(changeKey({ operatorOnly: true }, base), "settings.fw.info.operatorOnly");
  assert.equal(changeKey(meta, base), "settings.fw.info.noAccess");
});

test("the plan sentence comes from the server's planBlocked, never from the setting's own plan gate", () => {
  assert.equal(changeKey(meta, { ...base, planBlocked: true }), "settings.fw.info.planGate");
  // A gated setting the plan already includes is not "not in your plan".
  assert.equal(changeKey(meta, { ...base, planBlocked: false }), "settings.fw.info.noAccess");
});

test("every level a setting can be set at has its own word", () => {
  assert.deepEqual(Object.keys(LEVEL_KEY).sort(), ["node", "platform", "tenant", "user"]);
});
