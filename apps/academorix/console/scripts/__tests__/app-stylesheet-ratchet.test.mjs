#!/usr/bin/env node
/*
 * R1-38g gate 2: no look rules in an app stylesheet (apps/academorix/docs/src/internal/standards/theming.md section 6).
 * The look of a HeroUI or HeroUI Pro component belongs to the generated layer (the theming
 * package's css/), never to `src/styles/styles.css` of an app. Counted per file:
 *   - selectors that reach a HeroUI / Pro class (a BEM-like `.name__part` or `.name--modifier`), or
 *     a `[data-slot` attribute;
 *   - `!important` declarations.
 * The count may only go down. Each ceiling is set after the move of those rules lands.
 *   node --test scripts/__tests__/app-stylesheet-ratchet.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Ceilings measured after R1-38 moved the look rules into the theme's layer (2026-11-17): the console
// keeps one selector (the desktop app's no-select rule, which names `[data-slot="sidebar"]`) and six
// `!important` (the global reduced-motion rule, pinned by polish-baseline.test.mjs); Ops has none.
// They only go down; nobody raises them.

const FILES = [
  {
    name: "apps/academorix/console/src/styles/styles.css",
    url: new URL("../../src/styles/styles.css", import.meta.url),
    selectorCeiling: 1,
    importantCeiling: 6,
  },
  {
    name: "apps/academorix/ops/src/styles/styles.css",
    url: new URL("../../../ops/src/styles/styles.css", import.meta.url),
    selectorCeiling: 0,
    importantCeiling: 0,
  },
];

const BEM = /\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:__[a-z0-9-]+|--[a-z0-9-]+)/;
const SLOT = /\[\s*data-slot\b/;

/** Every selector of every rule (nested ones too); comments, urls and at-rule heads left out. */
export function selectorsOf(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\([^)]*\)/g, "url()");
  const out = [];
  let head = "";
  for (const ch of css) {
    if (ch === "{") {
      const prelude = head.trim();
      if (prelude && !prelude.startsWith("@")) {
        let depth = 0;
        let cur = "";
        for (const c of prelude) {
          if (c === "(" || c === "[") depth++;
          if (c === ")" || c === "]") depth--;
          if (c === "," && depth === 0) {
            out.push(cur.trim());
            cur = "";
          } else cur += c;
        }
        out.push(cur.trim());
      }
      head = "";
    } else if (ch === "}" || ch === ";") head = "";
    else head += ch;
  }
  return out.filter(Boolean);
}

export const reachesComponent = (selector) => BEM.test(selector) || SLOT.test(selector);

for (const f of FILES) {
  const css = readFileSync(f.url, "utf8");
  const reaching = selectorsOf(css).filter(reachesComponent);
  const important = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/!important/g)?.length ?? 0;

  test(`${f.name}: selectors reaching a HeroUI or Pro class (${reaching.length}) don't grow`, () => {
    assert.ok(
      reaching.length <= f.selectorCeiling,
      `${reaching.length} selectors reach a HeroUI class or [data-slot], ceiling ${f.selectorCeiling}. Move the look rule into the generated layer; first ones:\n${reaching.slice(0, 8).join("\n")}`,
    );
  });

  test(`${f.name}: !important (${important}) doesn't grow`, () => {
    assert.ok(
      important <= f.importantCeiling,
      `${important} uses of !important, ceiling ${f.importantCeiling}.`,
    );
  });
}

test("the selector reader sees nested, listed and slot selectors", () => {
  const css = `/* .a__b */ .x { color: red; &:hover { color: blue } }
    .btn--primary, .plain { top: 0 } [data-slot="x"] .y { top: 0 } @media (a) { .sidebar__item { top: 0 } }`;
  const hit = selectorsOf(css).filter(reachesComponent);
  assert.deepEqual(hit, [".btn--primary", '[data-slot="x"] .y', ".sidebar__item"]);
});
