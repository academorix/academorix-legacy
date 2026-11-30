#!/usr/bin/env node
/* A stale lazy chunk after a deploy reloads the page once, never in a loop. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldReload } from "../../src/functions/stale-chunk.function.ts";

test("reloads the first time, not again within a minute, again after", () => {
  assert.equal(shouldReload(null, 1_000_000), true);
  assert.equal(shouldReload(1_000_000, 1_030_000), false);
  assert.equal(shouldReload(1_000_000, 1_061_000), true);
});
