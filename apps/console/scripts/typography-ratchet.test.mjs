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

import { activeDebt } from "../../../ci/scripts/temporary-debts.mjs";

import { ALLOW_LIST, countTree, isAllowListed } from "./radius-codemod.mjs";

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
const RAW_TEXT_SIZES = 0;
// Corner classes (docs/plans/radius-and-field-unification.md, section 5). A screen writes only
// `rounded-control`, `rounded-surface`, `rounded-full`, their side forms, `rounded-none` and
// `rounded-inherit`. Every other corner class in `.ts` / `.tsx` under `src` (tests and comments left
// out, the files of ALLOW_LIST in radius-codemod.mjs skipped) is counted. Measured with
// `node scripts/radius-codemod.mjs --summary` on 2026-11-16 (R1-02): 475 other classes, 101
// `rounded-full`. After the sweep (R1-03, 2026-11-17): 1 other class (the kept `rounded-b-[inherit]`),
// 54 `rounded-full` (pills, counts, avatars kept by the pill review). A PR that removes classes lowers
// the number in the same PR; nobody raises it.
// ARBITRARY_RADII was 0 with a pattern that missed side forms; with them counted it is 1
// (`rounded-b-[inherit]` in dashboard/settings/kit.tsx).
const OTHER_CORNERS = 1;
// The allow-list of plan 4.2 only shrinks: today 11 entries covering 18 files. These two numbers
// only go down; nobody raises them. A file that must be exempt goes through the plan, not here.
const ALLOW_ENTRIES = 11;
const ALLOW_FILES = 18;
const PILLS = 54;
const ARBITRARY_RADII = 1;
// Temporary, dated allowances (ci/scripts/temporary-debts.json: owner console-revamp, restore by 15 Dec 2026);
// past the date, or without a valid entry, the ceilings above apply again.
const OTHER_CORNERS_NOW = activeDebt("console.corner-ceiling")?.allow.ceiling ?? OTHER_CORNERS;
const PILLS_NOW = activeDebt("console.rounded-full")?.allow.ceiling ?? PILLS;

test("raw Tailwind font sizes don't grow (use the type-* utilities)", () => {
  const n = count(/\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/g);
  assert.ok(n <= RAW_TEXT_SIZES, `${n} raw text-* sizes (ceiling ${RAW_TEXT_SIZES}): use type-*`);
});

test("arbitrary radii don't grow (use the theme radius tokens)", () => {
  // side forms (`rounded-e-[4px]`, `rounded-b-[inherit]`) count too
  const { arbitrary } = countTree(src, ALLOW_LIST);
  assert.ok(
    arbitrary <= ARBITRARY_RADII,
    `${arbitrary} rounded-[…] radii (ceiling ${ARBITRARY_RADII})`,
  );
});

test("hand-typed corner classes don't grow (write rounded-control, rounded-surface or rounded-full)", () => {
  const { other } = countTree(src, ALLOW_LIST);
  assert.ok(
    other <= OTHER_CORNERS_NOW,
    `${other} corner classes other than rounded-control / -surface / -full (ceiling ${OTHER_CORNERS_NOW}, restore ${OTHER_CORNERS}): ` +
      "run `node scripts/radius-codemod.mjs --dry-run` for the plan",
  );
});

test("rounded-full doesn't grow (pill, switch, count or round avatar only)", () => {
  const { full } = countTree(src, ALLOW_LIST);
  assert.ok(
    full <= PILLS_NOW,
    `${full} rounded-full (ceiling ${PILLS_NOW}, restore ${PILLS}): a pill is a chip, a switch, a count or an avatar`,
  );
});

test("the radius allow-list only shrinks (entries and files; the numbers only go down)", () => {
  assert.ok(
    ALLOW_LIST.length <= ALLOW_ENTRIES,
    `${ALLOW_LIST.length} allow-list entries (ceiling ${ALLOW_ENTRIES}): the list may only shrink`,
  );
  const { skipped } = countTree(src, ALLOW_LIST);
  assert.ok(
    skipped <= ALLOW_FILES,
    `${skipped} files skipped by the allow-list (ceiling ${ALLOW_FILES}): the list may only shrink`,
  );
  for (const e of ALLOW_LIST) {
    assert.ok(e.reason.length > 10, `${e.path} has no reason`);
    assert.ok(!e.path.slice(0, -1).includes("*"), `${e.path}: a star only at the end of an entry`);
  }
});

test("the allow-list takes a folder only as `folder/*` at the end of an entry", () => {
  const folder = [{ path: "components/a/*", reason: "a folder, for the test" }];
  assert.equal(isAllowListed("components/a/x.tsx", folder), true);
  assert.equal(isAllowListed("components/ab/x.tsx", folder), false);
  for (const path of ["components/*/x.tsx", "components/*/*", "*"]) {
    assert.equal(
      isAllowListed("components/a/x.tsx", [{ path, reason: "not a pattern" }]),
      false,
      path,
    );
  }
});
