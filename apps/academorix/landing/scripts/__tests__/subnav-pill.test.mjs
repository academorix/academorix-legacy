/*
 * Behaviour pins for the landing's top navigation (ACA-2939; apps/academorix/docs/src/internal/standards/ui.md 5e "Floating
 * sub-nav pill (landing)" and "Mega-menu tiles (landing, both themes)"):
 *
 * - the pill's room under the stack (`barRoom`, `barsLine`, components/land/shell/top-stack-state.ts):
 *   the pill floats one gap under the header and a section lands one gap under the pill, so the line
 *   where the bars end is the stack (while it shows) plus the pill and both gaps;
 * - one lime action in view (`findPrimaryCta`, `headerCtaVariant`, components/land/shell/primary-cta.ts):
 *   the header's Book a demo is ghost while the hero's primary action is on screen, lime otherwise,
 *   and lime from the start on a page whose hero has none;
 * - the featured mega card (`featureFits`, components/land/shell/mega-panel.tsx): it shows only
 *   beside fewer than four item columns (the Product panel drops it, Studio keeps its tile);
 * - the CSS keeps the rules the boards draw (land/top-nav.css).
 *
 * Each function is cut out of its source and run here (scripts/functions/hook-harness.function.mjs).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { loadFunction } from "../functions/hook-harness.function.mjs";

const STATE = "src/components/land/shell/top-stack-state.ts";
const barRoom = loadFunction(STATE, "barRoom");
const barsLine = loadFunction(STATE, "barsLine", { barRoom });
const PRIMARY_CTA = "[data-primary-cta]";
const findPrimaryCta = loadFunction("src/components/land/shell/primary-cta.ts", "findPrimaryCta", {
  PRIMARY_CTA,
});
const headerCtaVariant = loadFunction(
  "src/components/land/shell/primary-cta.ts",
  "headerCtaVariant",
);
const featureFits = loadFunction("src/components/land/shell/mega-panel.tsx", "featureFits");

/** A tiny element tree: `querySelector` answers the first descendant matching a known selector. */
function el(tag, attrs = {}, children = []) {
  const node = { tag, attrs, children };
  const matches = (n, sel) => {
    if (sel === "section") return n.tag === "section";
    const m = /^\[([a-z-]+)\]$/.exec(sel);
    return m ? m[1] in n.attrs : false;
  };
  const walk = function* (n) {
    for (const c of n.children) {
      yield c;
      yield* walk(c);
    }
  };
  node.querySelector = (sel) => {
    for (const n of walk(node)) if (matches(n, sel)) return n;
    return null;
  };
  for (const c of children) if (!c.querySelector) Object.assign(c, el(c.tag, c.attrs, c.children));
  return node;
}

describe("the pill's room under the stack", () => {
  it("is the pill and a gap above and below it", () => {
    assert.equal(barRoom(48, 12), 72);
  });
  it("is nothing without a sub-nav, and a bar that is no pill adds only its height", () => {
    assert.equal(barRoom(0, 12), 0);
    assert.equal(barRoom(56, 0), 56);
    assert.equal(barRoom(48, -4), 48);
  });
  it("puts the bars' foot under the stack while it shows and under the top while it hides", () => {
    assert.equal(barsLine(true, 116, 48, 12), 116 + 72);
    assert.equal(barsLine(false, 116, 48, 12), 72);
    assert.equal(barsLine(true, 72, 0, 0), 72);
    assert.equal(barsLine(false, 72, 0, 0), 0);
  });
});

describe("one lime action in view", () => {
  it("is ghost in the header while the hero's primary action is on screen, lime once it has gone", () => {
    assert.equal(headerCtaVariant(true), "ghost");
    assert.equal(headerCtaVariant(false), "primary");
  });
  it("finds the marked primary action first", () => {
    const marked = el("a", { "data-primary-cta": "" });
    const main = el("main", {}, [
      el("section", {}, [el("a", { "data-volt": "" })]),
      el("section", {}, [marked]),
    ]);
    assert.equal(findPrimaryCta(main), main.children[1].children[0]);
  });
  it("else takes the hero's first lime action", () => {
    const main = el("main", {}, [
      el("section", {}, [el("a", {}), el("a", { "data-volt": "" })]),
      el("section", {}, [el("a", { "data-volt": "" })]),
    ]);
    assert.equal(findPrimaryCta(main), main.children[0].children[1]);
  });
  it("finds none when the hero has no lime action (the header's stays lime)", () => {
    const main = el("main", {}, [
      el("section", {}, [el("a", {})]),
      el("section", {}, [el("a", { "data-volt": "" })]),
    ]);
    assert.equal(findPrimaryCta(main), null);
    assert.equal(findPrimaryCta(null), null);
  });
});

describe("the featured mega card", () => {
  it("drops beside four item columns (the Product panel) and shows beside fewer", () => {
    assert.equal(featureFits(4), false);
    assert.equal(featureFits(5), false);
    assert.equal(featureFits(3), true);
    assert.equal(featureFits(2), true);
  });
});

describe("the top navigation's CSS", () => {
  const css = readFileSync(new URL("../../src/styles/land/top-nav.css", import.meta.url), "utf8");
  const globals = readFileSync(new URL("../../src/styles/globals.css", import.meta.url), "utf8");
  it("loads after the one hover and selected look it refines", () => {
    assert.ok(
      globals.indexOf('"./land/top-nav.css"') > globals.indexOf('"./land/selection.css"'),
      "top-nav.css must load after selection.css",
    );
  });
  it("floats the pill one gap under the header, full radius, with the one floating shadow", () => {
    assert.match(css, /--ld-pill-gap: 12px;/);
    assert.match(css, /--ld-pill-h: 48px;/);
    assert.match(css, /--ld-glass-drop: var\(--overlay-shadow\);/);
    assert.match(css, /border-radius: var\(--radius-full\);/);
    assert.match(css, /--lk-pbar-h: calc\(var\(--ld-pill-h\) \+ 2 \* var\(--ld-pill-gap\)\);/);
  });
  it("fills the current chip with --default and the slanted mark, never lime", () => {
    const chip = css.slice(css.indexOf(".lk-pbar-t[aria-current]"));
    assert.match(chip, /background-color: var\(--default\);/);
    assert.match(chip, /background: var\(--mark\);/);
    assert.doesNotMatch(chip.slice(0, 400), /--accent/);
  });
  it("draws neutral mega tiles with a mark pictogram, the current one lime", () => {
    assert.match(
      css,
      /background: var\(--surface-tertiary\);\s*box-shadow: inset 0 0 0 1px var\(--border\);\s*color: var\(--mark\);/,
    );
    assert.match(css, /\[aria-current="page"\]\) \.ld-picto \{\s*background: var\(--accent\);/);
    assert.doesNotMatch(css, /accent-soft/);
  });
  it("uses tokens only: no hex colour and no literal font family", () => {
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
    assert.doesNotMatch(css, /font-family:/);
  });
});
