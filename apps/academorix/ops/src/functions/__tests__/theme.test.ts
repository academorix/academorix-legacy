import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  otherTheme,
  parseTheme,
  parseThemeChoice,
  resolveTheme,
  THEME_CHOICES,
} from "../theme.function.ts";

test("dark is the default; only 'light' switches it", () => {
  assert.equal(parseTheme(null), "dark");
  assert.equal(parseTheme("blue"), "dark");
  assert.equal(parseTheme("light"), "light");
  assert.equal(otherTheme("dark"), "light");
  assert.equal(otherTheme("light"), "dark");
});

test("a saved choice is light, dark or system; anything else is night", () => {
  assert.equal(parseThemeChoice("system"), "system");
  assert.equal(parseThemeChoice("light"), "light");
  assert.equal(parseThemeChoice("dark"), "dark");
  assert.equal(parseThemeChoice(null), "dark");
  assert.equal(parseThemeChoice("auto"), "dark");
  assert.deepEqual([...THEME_CHOICES], ["light", "dark", "system"]);
});

test("system follows the device; a fixed choice ignores it", () => {
  assert.equal(resolveTheme("system", true), "light");
  assert.equal(resolveTheme("system", false), "dark");
  assert.equal(resolveTheme("light", false), "light");
  assert.equal(resolveTheme("dark", true), "dark");
});

test("index.html applies a saved light or system choice before first paint", () => {
  const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
  assert.ok(html.includes('saved === "system"'));
  assert.ok(html.includes("(prefers-color-scheme: light)"));
  assert.ok(html.indexOf("academorix.ops.theme") < html.indexOf("<style>"));
});
