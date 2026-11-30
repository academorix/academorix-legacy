import assert from "node:assert/strict";
import { test } from "node:test";

import { ALLOWED, offenders } from "../../../scripts/check-hex.mjs";

test("Ops draws with theme tokens: no hex literal outside the one data file", () => {
  assert.deepEqual(offenders(), []);
  assert.deepEqual(Object.keys(ALLOWED), ["src/functions/templates-view.function.ts"]);
});
