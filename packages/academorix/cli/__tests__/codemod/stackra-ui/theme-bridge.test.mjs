// node --test packages/academorix/cli/__tests__/codemod/stackra-ui/theme-bridge.test.mjs  (pnpm academorix test codemod)
//
// Every Stackra token @stackra/ui's web components read is given an Academorix value by
// packages/figentra/theming/assets/css/stackra-bridge.css (or the theme), apart from the Stackra-only families and the
// run-time values in NOT_BRIDGED. A @stackra/ui upgrade that reads a new token stops here.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  missingVariables,
  NOT_BRIDGED,
  unbridged,
} from "../../../src/core/scripts/codemod/stackra-ui/theme-bridge.script.mjs";

test("every Stackra token the web components read has an Academorix value", async () => {
  const missing = await missingVariables();
  const open = unbridged(missing);
  assert.deepEqual(
    open.map((m) => `${m.variable} (${m.readBy.join(", ")})`),
    [],
    "give these a value in packages/figentra/theming/assets/css/stackra-bridge.css",
  );
});

test("NOT_BRIDGED holds only variables that are still read", async () => {
  const read = new Set((await missingVariables()).map((m) => m.variable));
  const stale = NOT_BRIDGED.runtime.filter((v) => !read.has(v));
  assert.deepEqual(stale, [], "remove these from NOT_BRIDGED.runtime");
});
