/** The embedded share-card fonts and SVGs match their source files. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { OUT, render } from "../gen-og-assets.mjs";

test("assets.embedded.ts is up to date", () => {
  assert.equal(readFileSync(OUT, "utf8"), render(), "run node scripts/gen-og-assets.mjs");
});
