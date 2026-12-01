#!/usr/bin/env node
/*
 * Row 3.17 (ACA-312) typography + radius ratchet: the console's type scale is the `type-*`
 * utilities (apps/academorix/docs/src/internal/standards/ui.md) and radii come from the theme tokens. Raw Tailwind font sizes
 * (`text-sm`, `text-lg` …) and arbitrary radii (`rounded-[…]`) still in the code are counted
 * here; the count may only go down, so new screens use the scale and each polish pass lowers
 * the ceiling (update the numbers below when a pass removes some).
 *   node --test scripts/__tests__/typography-ratchet.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { activeDebt } from "../../../../../packages/academorix/cli/src/core/scripts/check/temporary-debts.script.mjs";

import { ALLOW_LIST, countTree, isAllowListed } from "../radius-codemod.mjs";

const src = new URL("../../src", import.meta.url).pathname;
const opsSrc = new URL("../../../ops/src", import.meta.url).pathname;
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
const RAW_TEXT_SIZES = 0;
// Corner classes (cbc6fc6270:docs/plans/radius-and-field-unification.md, section 5). A screen writes only
// `rounded-control`, `rounded-surface`, `rounded-full`, their side forms, `rounded-none` and
// `rounded-inherit`; the app tile component alone also writes the bare `rounded-app-tile`, kept
// uncounted and held to that file by app-tile-corner.test.mjs. Every other corner class in `.ts` /
// `.tsx` under `src` (tests and comments left out, the files of ALLOW_LIST in radius-codemod.mjs
// skipped) is counted. Measured with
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
// Temporary, dated allowances (packages/academorix/cli/src/config/check/temporary-debts.json: owner console-revamp, restore by 15 Dec 2026);
// past the date, or without a valid entry, the ceilings above apply again.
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
    other <= OTHER_CORNERS,
    `${other} corner classes other than rounded-control / -surface / -full (ceiling ${OTHER_CORNERS}): ` +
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

/*
 * Owner rule 14 Nov and the 16 Nov audit: a screen writes only the three corner roles
 * (`rounded-control`, `rounded-surface`, `rounded-full`) and the type scale (`type-*`). The other
 * Tailwind corner sizes and arbitrary pixel text sizes still in the console are counted here (the
 * count may only go down); the Website editor and its widgets (`components/website`) and the Ops
 * app (type-* utilities in its own stylesheet, 400 raw sizes converted on 2026-11-17) are at the target: none, bar the one preview heading drawn in an academy's own site look.
 */
const OTHER_CORNER_CLASSES =
  /(?<![\w-])rounded-(?:(?:t|b|s|e|l|r|ss|se|es|ee|tl|tr|bl|br)-)?(?:sm|md|lg|xl|2xl|3xl)(?![\w-])/g;
const PIXEL_TEXT = /(?<![\w-])text-\[[0-9.]+px\]/g;
// 517 on 2026-11-17: the base merge brought three more sm/md/lg/xl classes outside the Website editor and Ops.
const OTHER_CORNERS_CEILING = 517;
const PIXEL_TEXT_CEILING = 54;
// 367 on 2026-11-17 after the sites revamp merged the base: the Ops app was at 0 (the sites lane moved
// every screen to the type-* utilities of apps/academorix/ops/src/styles/styles.css), and the base's Website control
// screens (apps/academorix/ops/src/screens/website/*, another lane's files) arrive with raw text sizes. Their
// owner converts them with the same mapping (text-sm -> type-small, text-xs -> type-caption, text-base ->
// type-body, text-lg -> type-body-lg, text-xl -> type-h2, text-2xl -> type-title) and lowers this.
const OPS_RAW_TEXT_CEILING = 367;
const OPS_RAW_TEXT = /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl|\[[0-9.]+px\])(?![\w-])/g;
const website = join(src, "components", "website");

test("other corner sizes don't grow (use rounded-control / rounded-surface / rounded-full)", () => {
  const n = count(OTHER_CORNER_CLASSES);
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
  assert.equal(
    count(OTHER_CORNER_CLASSES, website),
    0,
    "no rounded-sm/md/lg/xl in components/website",
  );
  assert.equal(
    count(/(?<![\w-])rounded-\(--r-/g, src),
    0,
    "the roles are rounded-control / rounded-surface",
  );
  // The one exception: the team page's preview of the academy's public heading (its own look).
  assert.ok(count(PIXEL_TEXT, website) <= 1, "no text-[…px] in components/website");
});

test("Ops uses the corner roles, and its raw text sizes don't grow", () => {
  assert.equal(
    count(OTHER_CORNER_CLASSES, opsSrc),
    0,
    "no rounded-sm/md/lg/xl in apps/academorix/ops",
  );
  assert.equal(count(/\brounded-\[[^\]]+\]/g, opsSrc), 0, "no rounded-[…] in apps/academorix/ops");
  const n = count(OPS_RAW_TEXT, opsSrc);
  assert.ok(
    n <= OPS_RAW_TEXT_CEILING,
    `${n} raw text sizes in apps/academorix/ops (ceiling ${OPS_RAW_TEXT_CEILING})`,
  );
});

/*
 * ACA-2646 (ui.md 5g.1): the condensed italic heading face (`type-title`, `type-display`,
 * `type-display-xl`, `font-display`) names a place: the page title, a dialog title, a stage heading,
 * and the big figure (`Figure`). Never a chip, a tile's words, a card's line or a KPI label. In JSX it
 * may sit only on a heading element (`h1` to `h4`, a `*.Heading` part) or on `Figure`; an arbitrary
 * variant aimed at a heading (`[&_h2]:type-title`, rich text) counts as one. The files below are
 * artwork or another branch's; the list only shrinks.
 */
const HEADING_FACE =
  /(?<![\w-])(?:type-(?:title|display|display-xl)|font-display|font-heading|font-\[family-name:var\(--font-display\)\])(?![\w-])/;
const AIMED_AT_HEADING =
  /\[&_h[1-4]\]:(?:type-(?:title|display|display-xl)|font-display|font-heading)(?![\w-])/g;
const FACE_CARRIER = /^(?:h[1-4]|[A-Z]\w*\.Heading|Figure)$/;
const JSX_TAG =
  /<([A-Za-z][\w.]*)(?=[\s/>])((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)\/?>/g;
export const FACE_ALLOWED = [
  {
    path: "components/platform/figure.tsx",
    reason: "Figure itself: the big-figure role (ui.md Numbers)",
  },
  {
    path: "components/dashboard/player-card/*",
    reason: "the player card is artwork with its own type",
  },
  { path: "components/dashboard/role-avatar.tsx", reason: "a drawn avatar's initials (artwork)" },
  {
    path: "components/dashboard/workspace/workspace-picker.tsx",
    reason: "the academy mark drawn from its initials when it has no logo",
  },
  {
    path: "components/dashboard/settings/branding-editor/*",
    reason: "previews of the academy's own look; Settings files belong to their branch",
  },
  {
    path: "components/website/samples.tsx",
    reason: "a sample drawn in the academy site's own look",
  },
  {
    path: "components/website/editor-extras-invoice.tsx",
    reason: "an invoice sample drawn in the academy site's own look",
  },
  {
    path: "components/platform/logo-handover.tsx",
    reason: "the academy's name is the stage heading of the logo handover",
  },
  {
    path: "components/onboarding/finish-extras.tsx",
    reason: "the academy's name is the stage heading of the journey's finish",
  },
  {
    path: "components/onboarding/personal-journey.tsx",
    reason: "the personal journey belongs to its own branch (ACA-2627)",
  },
];
const FACE_ALLOWED_CEILING = 10;

/** `{ line, tag }` for each JSX element that sets the heading face but is not a title role. */
export function headingFaceProblems(source) {
  const out = [];
  for (const m of source.matchAll(JSX_TAG)) {
    const attrs = m[2].replace(AIMED_AT_HEADING, "");
    if (HEADING_FACE.test(attrs) && !FACE_CARRIER.test(m[1]))
      out.push({ line: source.slice(0, m.index).split("\n").length, tag: m[1] });
  }
  return out;
}

test("the heading face is found on anything but a title role", () => {
  assert.deepEqual(headingFaceProblems(`<h1 className="type-title">Athletes</h1>`), []);
  assert.deepEqual(
    headingFaceProblems(`<Modal.Heading className="type-title">Pay</Modal.Heading>`),
    [],
  );
  assert.deepEqual(headingFaceProblems(`<Figure className="type-display">412</Figure>`), []);
  assert.deepEqual(
    headingFaceProblems(`<div className="[&_h2]:type-title [&_h3]:font-semibold" />`),
    [],
  );
  assert.deepEqual(
    headingFaceProblems(`<Chip className="type-title">Partly eligible</Chip>`).map((p) => p.tag),
    ["Chip"],
  );
  assert.deepEqual(
    headingFaceProblems(`<span className="kpi__title type-display">Billed</span>`).map(
      (p) => p.tag,
    ),
    ["span"],
  );
});

test("the condensed italic face only names a place (page and dialog titles, stage headings, big figures)", () => {
  const allowed = (rel) =>
    FACE_ALLOWED.some((a) =>
      a.path.endsWith("/*") ? rel.startsWith(a.path.slice(0, -1)) : rel === a.path,
    );
  const problems = files(src)
    .map((f) => [f.slice(src.length + 1).replaceAll("\\", "/"), f])
    .filter(([rel]) => !allowed(rel))
    .flatMap(([rel, f]) =>
      headingFaceProblems(readFileSync(f, "utf8")).map((p) => `${rel}:${p.line} <${p.tag}>`),
    );
  assert.deepEqual(
    problems,
    [],
    "use h1-h4, a *.Heading part or Figure; words and chips take the body face",
  );
});

test("the heading-face allow-list only shrinks, and each entry says why", () => {
  assert.ok(FACE_ALLOWED.length <= FACE_ALLOWED_CEILING, `${FACE_ALLOWED.length} entries`);
  for (const a of FACE_ALLOWED) assert.ok(a.reason.length > 15, `${a.path} has no reason`);
});

test("a KPI tile sets only a figure in the display face; words and chips keep the body face", () => {
  const kpi = readFileSync(join(src, "components/platform/kpi.tsx"), "utf8");
  assert.match(kpi, /valueKind === "figure" \? \(\s*<Figure/);
  assert.match(kpi, /valueKind === "words" \? \(\s*<span className=\{clsx\(wordsSize/);
  assert.doesNotMatch(kpi, /kpi__title[^"]*type-(?:title|display)/);
});
