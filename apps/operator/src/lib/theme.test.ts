import assert from "node:assert/strict";
import { test } from "node:test";

import { otherTheme, parseTheme } from "./theme.ts";

test("dark is the default; only 'light' switches it", () => {
  assert.equal(parseTheme(null), "dark");
  assert.equal(parseTheme("blue"), "dark");
  assert.equal(parseTheme("light"), "light");
  assert.equal(otherTheme("dark"), "light");
  assert.equal(otherTheme("light"), "dark");
});
