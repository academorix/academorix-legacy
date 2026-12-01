#!/usr/bin/env node
/*
 * UX backlog C1: density is one token set that the theme's css/roles.css mirrors (R1-38b: it moved
 * out of the console's styles.css), so cards, forms, lists and settings pages change with it (not
 * only tables).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  DENSITY_CSS_VARS,
  DENSITY_ORDER,
  DENSITY_TOKENS,
} from "../../src/components/platform/density-tokens.ts";

const css = readFileSync(
  new URL("../../../../../packages/figentra/theming/assets/css/roles.css", import.meta.url),
  "utf8",
);

/** The `--density-*` declarations of the block opened by `selector`. */
function block(selector) {
  const start = css.indexOf(`${selector} {\n  --density-stack`);
  assert.ok(start >= 0, `roles.css has a ${selector} density block`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/(--density-[\w-]+):\s*([\d.]+)rem;/g)].map((m) => [m[1], Number(m[2])]),
  );
}

const SELECTORS = {
  comfortable: ":root",
  compact: ':root[data-density="compact"]',
  dense: ':root[data-density="dense"]',
};

test("every density defines the same five-plus token names", () => {
  const names = Object.keys(DENSITY_CSS_VARS).sort();
  for (const d of DENSITY_ORDER) assert.deepEqual(Object.keys(DENSITY_TOKENS[d]).sort(), names);
  for (const key of ["stack", "controlH", "rowH", "cardP", "text"])
    assert.ok(key in DENSITY_CSS_VARS);
});

test("each step is tighter than the one before", () => {
  for (let i = 1; i < DENSITY_ORDER.length; i += 1) {
    const loose = DENSITY_TOKENS[DENSITY_ORDER[i - 1]];
    const tight = DENSITY_TOKENS[DENSITY_ORDER[i]];
    for (const key of Object.keys(loose)) assert.ok(tight[key] < loose[key], `${key} shrinks`);
  }
});

test("roles.css carries exactly the token map", () => {
  for (const d of DENSITY_ORDER) {
    const declared = block(SELECTORS[d]);
    for (const [key, name] of Object.entries(DENSITY_CSS_VARS))
      assert.equal(declared[name], DENSITY_TOKENS[d][key], `${d} ${name}`);
  }
});

test("cards, forms, lists and controls read the tokens, not only tables", () => {
  for (const v of [
    "--density-card-p",
    "--density-control-h",
    "--density-row-h",
    "--density-stack",
    "--density-text",
  ])
    assert.ok(css.includes(`var(${v})`), `${v} is consumed`);
  for (const sel of [".card", ".input", ".list-box-item", ".table__cell"])
    assert.ok(css.includes(sel), `${sel} follows density`);
});
