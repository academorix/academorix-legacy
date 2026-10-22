#!/usr/bin/env node
/*
 * Row 20.4: the Academorix logo keeps its fixed brand colours everywhere; only academy-facing UI
 * takes the academy accent. `--mark` / `--color-mark` are tenant-owned (the theme runtime writes
 * the academy accent into them), so the console and mobile wordmarks must not read them.
 *   node --test scripts/product-logo.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("console wordmark fills the A mark from the fixed --brand-mark", () => {
  const src = read("../src/components/dashboard/wordmark.tsx");
  assert.match(src, /fill="var\(--brand-mark\)"/);
  assert.doesNotMatch(src, /var\(--mark\)/);
  assert.match(src, /ACADEMORIX_FONT_BASELINE\.display/);
});

test("--brand-mark is a brand primitive in light and dark, never a tenant token", () => {
  const css = read("../src/styles.css");
  const values = [...css.matchAll(/--brand-mark:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.deepEqual(values, ["var(--grass-volt)", "var(--volt)"]);
});

test("mobile wordmark uses the baseline mark, not the runtime --color-mark", () => {
  const src = read("../../mobile/components/brand/wordmark.tsx");
  assert.doesNotMatch(src, /--color-mark/);
  assert.match(src, /SEMANTIC_TOKENS_BY_MODE/);
});
