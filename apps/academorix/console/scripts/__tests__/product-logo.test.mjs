#!/usr/bin/env node
/*
 * Row 20.4: the Academorix logo keeps its fixed brand colours everywhere; only academy-facing UI
 * takes the academy accent. `--mark` / `--color-mark` are tenant-owned (the theme runtime writes
 * the academy accent into them), so the console and mobile wordmarks must not read them.
 *   node --test scripts/__tests__/product-logo.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("console wordmark fills the A mark from the fixed --brand-mark", () => {
  const src = read("../../../../../packages/platform/web-ui/src/core/components/wordmark.tsx");
  assert.match(src, /fill="var\(--brand-mark\)"/);
  assert.doesNotMatch(src, /var\(--mark\)/);
  assert.match(src, /ACADEMORIX_FONT_BASELINE\.display/);
});

test("--brand-mark is a brand primitive in light and dark, never a tenant token", () => {
  // R1-38b: the theme declares it (css/theme.css, written values of the brand primitives
  // volt-700 and volt); the apps' stylesheets no longer do.
  const css = read("../../../../../packages/figentra/theming/assets/css/theme.css");
  const values = [...css.matchAll(/--brand-mark:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.deepEqual(values, ["oklch(0.5 0.14 136)", "oklch(0.92 0.209 130)"]);
  for (const app of ["../../src/styles/styles.css", "../../../ops/src/styles/styles.css"])
    assert.doesNotMatch(read(app), /--brand-mark:/);
});

test("mobile wordmark uses the baseline mark, not the runtime --color-mark", () => {
  const src = read("../../../mobile/src/components/brand/wordmark.tsx");
  assert.doesNotMatch(src, /--color-mark/);
  // The wordmark and the brand opening share one baseline colour hook (ACA-2835).
  assert.match(src, /import \{ useBrandMarkColor \} from "\.\/mark-color";/);
  assert.match(src, /useBrandMarkColor\(\)/);
  const hook = read("../../../mobile/src/components/brand/mark-color.ts");
  assert.doesNotMatch(hook, /--color-mark/);
  assert.match(hook, /SEMANTIC_TOKENS_BY_MODE\[[^\]]+\]\.mark\b/);
});
