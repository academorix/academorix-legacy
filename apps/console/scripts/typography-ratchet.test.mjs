#!/usr/bin/env node
/*
 * Row 3.17 (ACA-312) typography + radius ratchet: the console's type scale is the `type-*`
 * utilities (docs/standards/ui.md) and radii come from the theme tokens. Raw Tailwind font sizes
 * (`text-sm`, `text-lg` …) and arbitrary radii (`rounded-[…]`) still in the code are counted
 * here; the count may only go down, so new screens use the scale and each polish pass lowers
 * the ceiling (update the numbers below when a pass removes some).
 *   node --test scripts/typography-ratchet.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("../src", import.meta.url).pathname;
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
const count = (re) =>
  files(src).reduce((n, f) => n + (readFileSync(f, "utf8").match(re)?.length ?? 0), 0);

// Ceilings measured 2026-10-24; 588 → 480 on 2026-10-25 (plain <p>/<div> text-sm / text-base →
// type-small / type-body). Lower them as polish passes convert screens; both reached 0 on 2026-11-09;
// 2 on 2026-11-11: two display headings added since keep a size override on `type-title`
// (inline-help.tsx, welcome-tour.tsx) until the scale has a small title role; 1 on 2026-11-13
// (welcome-tour.tsx no longer has one; inline-help.tsx keeps its override).
const RAW_TEXT_SIZES = 1;
const ARBITRARY_RADII = 0;

test("raw Tailwind font sizes don't grow (use the type-* utilities)", () => {
  const n = count(/\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/g);
  assert.ok(n <= RAW_TEXT_SIZES, `${n} raw text-* sizes (ceiling ${RAW_TEXT_SIZES}): use type-*`);
});

test("arbitrary radii don't grow (use the theme radius tokens)", () => {
  const n = count(/\brounded-\[[^\]]+\]/g);
  assert.ok(n <= ARBITRARY_RADII, `${n} rounded-[…] radii (ceiling ${ARBITRARY_RADII})`);
});
