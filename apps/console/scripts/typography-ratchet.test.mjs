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
const opsSrc = new URL("../../operator/src", import.meta.url).pathname;
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
const count = (re, dir = src) =>
  files(dir).reduce((n, f) => n + (readFileSync(f, "utf8").match(re)?.length ?? 0), 0);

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

/*
 * Owner rule 14 Nov and the 16 Nov audit: a screen writes only the three corner roles
 * (`rounded-control`, `rounded-surface`, `rounded-full`) and the type scale (`type-*`). The other
 * Tailwind corner sizes and arbitrary pixel text sizes still in the console are counted here (the
 * count may only go down); the Website editor and its widgets (`components/website`) and the Ops
 * app (type-* utilities in its own stylesheet, 400 raw sizes converted on 2026-11-17) are at the target: none, bar the one preview heading drawn in an academy's own site look.
 */
const OTHER_CORNERS =
  /(?<![\w-])rounded-(?:(?:t|b|s|e|l|r|ss|se|es|ee|tl|tr|bl|br)-)?(?:sm|md|lg|xl|2xl|3xl)(?![\w-])/g;
const PIXEL_TEXT = /(?<![\w-])text-\[[0-9.]+px\]/g;
const OTHER_CORNERS_CEILING = 514;
const PIXEL_TEXT_CEILING = 54;
const OPS_RAW_TEXT_CEILING = 0;
const OPS_RAW_TEXT = /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl|\[[0-9.]+px\])(?![\w-])/g;
const website = join(src, "components", "website");

test("other corner sizes don't grow (use rounded-control / rounded-surface / rounded-full)", () => {
  const n = count(OTHER_CORNERS);
  assert.ok(
    n <= OTHER_CORNERS_CEILING,
    `${n} rounded-sm/md/lg/xl (ceiling ${OTHER_CORNERS_CEILING})`,
  );
});

test("arbitrary pixel text sizes don't grow (use the type-* utilities)", () => {
  const n = count(PIXEL_TEXT);
  assert.ok(n <= PIXEL_TEXT_CEILING, `${n} text-[…px] sizes (ceiling ${PIXEL_TEXT_CEILING})`);
});

test("the Website editor is on the corner roles and the type scale", () => {
  assert.equal(count(OTHER_CORNERS, website), 0, "no rounded-sm/md/lg/xl in components/website");
  assert.equal(
    count(/(?<![\w-])rounded-\(--r-/g, src),
    0,
    "the roles are rounded-control / rounded-surface",
  );
  // The one exception: the team page's preview of the academy's public heading (its own look).
  assert.ok(count(PIXEL_TEXT, website) <= 1, "no text-[…px] in components/website");
});

test("Ops uses the corner roles, and its raw text sizes don't grow", () => {
  assert.equal(count(OTHER_CORNERS, opsSrc), 0, "no rounded-sm/md/lg/xl in apps/operator");
  assert.equal(count(/\brounded-\[[^\]]+\]/g, opsSrc), 0, "no rounded-[…] in apps/operator");
  const n = count(OPS_RAW_TEXT, opsSrc);
  assert.ok(
    n <= OPS_RAW_TEXT_CEILING,
    `${n} raw text sizes in apps/operator (ceiling ${OPS_RAW_TEXT_CEILING})`,
  );
});
