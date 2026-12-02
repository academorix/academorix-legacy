#!/usr/bin/env node
/*
 * Row 3.17: the console-wide polish baseline (src/styles/styles.css, and the theme's css/roles.css for the
 * table figures) stays in place —
 * reduced motion stops every transition but keeps progress indicators turning, bare keyboard
 * stops get a visible focus ring at zero specificity, and table figures use tabular numerals.
 *   node --test scripts/__tests__/polish-baseline.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../src/styles/styles.css", import.meta.url), "utf8");
// The figures rule on table cells moved to the theme's base layer (R1-38a).
const roles = readFileSync(
  new URL("../../../../../packages/figentra/theming/assets/css/roles.css", import.meta.url),
  "utf8",
);
const block = (start, i = css.indexOf(start)) => {
  assert.notEqual(i, -1, `missing: ${start}`);
  let depth = 0;
  for (let j = css.indexOf("{", i); j < css.length; j++) {
    if (css[j] === "{") depth++;
    else if (css[j] === "}" && --depth === 0) return css.slice(i, j + 1);
  }
  throw new Error(`unclosed: ${start}`);
};

test("reduced motion flattens transitions but keeps spinners turning", () => {
  const at = css.search(/@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*::before,\s*::after/);
  assert.notEqual(at, -1, "a global reduced-motion rule exists");
  const global = block("reduced-motion", at);
  assert.match(global, /transition-duration:\s*0\.01ms !important/);
  assert.match(global, /animation-iteration-count:\s*1 !important/);
  assert.match(global, /\.spinner[\s\S]*animation-iteration-count:\s*infinite !important/);
});

test("bare keyboard stops get a visible focus ring with zero specificity", () => {
  const rule = block(":where(");
  assert.match(rule, /\):focus-visible/);
  assert.match(rule, /outline:\s*2px solid var\(--focus\)/);
  assert.match(rule, /\[tabindex\]:not\(\[tabindex="-1"\]\)/);
});

test("table cells use tabular numerals", () => {
  const at = roles.indexOf(":is(.table__cell, dd)");
  assert.notEqual(at, -1, "roles.css carries the figures rule");
  assert.match(roles.slice(at, roles.indexOf("}", at)), /font-variant-numeric:\s*tabular-nums/);
});
