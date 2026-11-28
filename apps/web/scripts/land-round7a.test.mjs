/*
 * The landing round 7a of 28 Nov (CTO, ACA-2527): board parity of /product/branches, /product/marketing
 * and /product/setup against Idris's landing B1 drift files. No browser: the stylesheets are read with
 * PostCSS, the components as source, the pure parts are imported.
 *
 * 1. Light frames on the stage (PAGE-TYPES 18, "Product frames stay light in both themes"): a frame in
 *    a Night section is drawn light, over the theme it was captured in (`frameThemeFor`), on the
 *    template's overview, split and stacked scenes; the marketing case is the page's inverse stage
 *    with a light report pane and the "Sample" chip, unless another section is the page's Night band.
 * 2. Re-cropped, not shrunk (PAGE-TYPES 7.2 and 7.6): a capability frame never draws below
 *    `FRAME_FLOOR` (12 px text at 11 px or more); past it the box crops the screen at its inline end
 *    and foot and reserves the cropped height (`min-height`, no layout shift). A screen that stands
 *    whole in its panel (ui.md 5e, owner round 4) shrinks as before.
 * 3. Captions on the card body (PAGE-TYPES 21.1): a figure with a caption is one card, the surface
 *    with one edge, the tray its picture area cut straight at its foot, the caption inside.
 * 4. The price is the plan card's display figure (PAGE-TYPES 22): "from" before it, the period and
 *    the tax note under it, cut from the price book's own line (`planPrice`).
 * 5. The lime slab: plain ink headline (no marker), the trial the outline button (PAGE-TYPES 10).
 * 6. Setup: the quiet academy is a tall phone card beside two stacked word-and-screen cards; the five
 *    steps carry no rails (PAGE-TYPES 17); the Ads and Website analytics rows are one surface on the
 *    ground, not a tinted band (PAGE-TYPES 18). The first question starts open.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "postcss";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

const { planPrice } = await import("../components/land/sections/modules/plan-price.ts");
const { FRAME_FLOOR, frameFloor } = await import("../components/land/kit/live-shot-fit.ts");

/** Every rule of a stylesheet: its selector (whitespace folded), declarations and at-rule chain. */
function rules(file) {
  const out = [];
  parse(read(file)).walkRules((r) => {
    const decls = {};
    r.walkDecls((d) => {
      if (d.parent === r) decls[d.prop] = d.value + (d.important ? " !important" : "");
    });
    const at = [];
    for (let p = r.parent; p && p.type !== "root"; p = p.parent)
      if (p.type === "atrule") at.unshift(`@${p.name} ${p.params}`);
    out.push({ selector: r.selector.replace(/\s+/g, " "), decls, at });
  });
  return out;
}
const find = (file, selector) => rules(file).find((r) => r.selector === selector);

describe("1 · light frames on the stage", () => {
  it("a Night band asks its frames for the light theme, any other band for none", () => {
    const parts = read("components/land/sections/modules/parts.tsx");
    assert.match(
      parts,
      /frameThemeFor = \(tone: string \| undefined\): FrameTheme \| undefined =>\n\s+tone === "night" \? "light" : undefined;/,
    );
    // the asked theme wins over the document's and the capture's
    assert.match(parts, /theme=\{theme \?\? shot\.theme\}/);
  });

  it("the overview, the split and the stacked scenes pass it to every frame", () => {
    const body = read("components/land/sections/modules/body.tsx");
    assert.match(body, /theme=\{frameThemeFor\(section\.tone\)\}/);
    assert.equal((body.match(/theme=\{frameThemeFor\(section\.tone\)\}/g) ?? []).length, 3);
    const split = read("components/land/sections/tours-grow/split.tsx");
    assert.match(split, /const theme = frameThemeFor\(section\.tone\);/);
    assert.equal((split.match(/theme=\{theme\}/g) ?? []).length, 3, "scene, phone scene, figures");
  });

  it("the marketing case is the inverse stage with a light pane and the Sample chip", () => {
    const blocks = read("components/land/sections/tours-grow/blocks.tsx");
    assert.match(blocks, /nightFrame=\{InverseStage\}/);
    assert.match(blocks, /tone=\{stage \? "night" : undefined\}/);
    assert.match(blocks, /const stage = !nightElsewhere\(doc, section\._key\);/);
    assert.match(blocks, /className=\{cn\("mod-case-s", stage && "light"\)\}/);
    assert.match(blocks, /theme=\{stage \? "light" : undefined\}/);
    assert.match(blocks, /\{section\.sample \?\? settings\.land\.status\.sample\}/);
    const stage = find("styles/land/tours-grow.css", ".tg-case.is-stage");
    assert.equal(stage.decls.background, "transparent", "the stage is the panel, no card on it");
    assert.equal(stage.decls["box-shadow"], "none");
    const pane = find("styles/land/tours-grow.css", ".tg-case.is-stage .mod-case-s");
    assert.equal(pane.decls.background, "var(--surface)");
    assert.equal(pane.decls["box-shadow"], "0 0 0 1px var(--border)", "one edge");
  });
});

describe("2 · re-cropped, never shrunk", () => {
  it("the floor keeps 12 px text at 11 px or more", () => {
    assert.ok(12 * FRAME_FLOOR >= 11, `12 px at ${FRAME_FLOOR}`);
    assert.ok(FRAME_FLOOR < 1, "a frame still shrinks a little before it is cropped");
  });

  it("a screen that stands whole in its panel is never cropped", () => {
    for (const name of [
      "modules/branches-settings-1",
      "modules/branches-rollups-2",
      "modules/branches-rollups-3",
      "modules/branches-staff",
      "tours-grow/setup-import-2",
      "tours-grow/websites-overview-1",
    ])
      assert.equal(frameFloor(name), undefined, name);
    for (const name of [
      "modules/branches-rollups-1",
      "modules/branches-structure",
      "tours-grow/marketing-campaigns-1",
      "tours-grow/setup-practice",
      "tours-grow/setup-golive",
    ])
      assert.equal(frameFloor(name), FRAME_FLOOR, name);
  });

  it("the scale has a floor in the script and in the first paint, and the box reserves it", () => {
    const scale = read("components/land/kit/fit-scale.tsx");
    assert.match(
      scale,
      /if \(rule\.min !== undefined\) s = Math\.max\(s, rule\.min\);\n\s+if \(phone && rule\.phoneMin !== undefined\) s = Math\.max\(s, rule\.phoneMin\);\n\s+return s;/,
    );
    assert.match(scale, /"--fit-min": String\(first\.min\)/);
    const fit = read("styles/land/fit.css");
    assert.match(fit, /--shot-scale: max\(\s*var\(--fit-min, 0\),/);
    const shot = read("components/land/kit/live-shot.tsx");
    assert.match(shot, /minHeight: `\$\{Math\.round\(boxH \* floor\)\}px`/);
    // one rule: the crop's floor at every width when given, else a whole screen's phone floor (7c)
    assert.match(shot, /floor !== undefined\n\s+\? \{ w: boxW, min: floor \}/);
    assert.match(shot, /fit=\{rule\}/);
  });

  it("the template's figures and scenes ask for the crop, the heroes do not", () => {
    const parts = read("components/land/sections/modules/parts.tsx");
    assert.match(parts, /floor=\{cropped \? frameFloor\(live\) : undefined\}/);
    const figure = parts.slice(parts.indexOf("export function Figure"));
    assert.equal((figure.match(/\n\s+cropped\n/g) ?? []).length, 2, "both figure trays");
    const hero = read("components/land/sections/modules/hero.tsx");
    assert.doesNotMatch(hero, /cropped/);
  });
});

describe("3 · captions on the card body", () => {
  const css = "styles/land/mockup-system.css";
  it("a figure with a caption is one surface with one edge", () => {
    const card = find(css, ".mod-figs:not(.is-panel) > .mod-figure.has-cap");
    assert.equal(card.decls.background, "var(--surface)");
    assert.equal(card.decls["row-gap"], "0", "the caption is on the card, not under a tile");
    const edge = find(css, ".mod-figs:not(.is-panel) > .mod-figure.has-cap::after");
    assert.equal(edge.decls["box-shadow"], "inset 0 0 0 1px var(--border)");
    assert.equal(edge.decls["pointer-events"], "none");
  });

  it("the picture area is cut straight at its foot and the caption sits inside", () => {
    const tray = find(css, ".mod-figs:not(.is-panel) > .mod-figure.has-cap > .mod-tray");
    assert.equal(tray.decls["border-end-start-radius"], "0");
    assert.equal(tray.decls["border-end-end-radius"], "0");
    const cap = find(css, ".mod-figs:not(.is-panel) > .mod-figure.has-cap > figcaption");
    assert.equal(cap.decls.padding, "16px 20px 20px");
    const parts = read("components/land/sections/modules/parts.tsx");
    assert.match(parts, /\(figure\.title \|\| figure\.body\) && "has-cap"/);
  });
});

describe("4 · the price is the plan card's figure", () => {
  it("cuts the price book's line where the amount starts and ends", () => {
    assert.deepEqual(planPrice("AED 249.00 a month · no VAT"), {
      figure: "AED 249.00",
      note: "a month · no VAT",
    });
    assert.deepEqual(planPrice("from AED 3,299.00 a month · no VAT"), {
      lead: "from",
      figure: "AED 3,299.00",
      note: "a month · no VAT",
    });
    assert.deepEqual(planPrice("249.00 AED شهريًا"), { figure: "249.00 AED", note: "شهريًا" });
    assert.deepEqual(planPrice("USD 1,099.00/month"), { figure: "USD 1,099.00", note: "/month" });
    assert.deepEqual(planPrice("Talk to us"), {}, "no amount, no figure");
  });

  it("draws the figure in the display face with tabular figures, and it rolls", () => {
    const body = read("components/land/sections/modules/body.tsx");
    assert.match(body, /<Roll value=\{price\.figure\} \/>/);
    const pv = find("styles/land/modules.css", ".mod-plan-pv");
    assert.match(pv.decls.font, /^italic 900 \d+px\/1 var\(--font-display\)$/);
    assert.equal(pv.decls["font-variant-numeric"], "tabular-nums");
    assert.equal(
      find("styles/land/modules.css", ".mod-plan-p").decls["margin-block-start"],
      "auto",
    );
  });
});

describe("5 · the lime slab", () => {
  it("the headline is plain ink type, no word on a marker", () => {
    const end = read("components/land/sections/modules/end.tsx");
    assert.doesNotMatch(end, /look="slab"/);
    assert.doesNotMatch(end, /MarkTitle/);
  });

  it("the trial is the outline button on every slab", () => {
    const btn = find(
      "styles/land.css",
      ":is(.lk-cta, .mod-cta, .ig-close, [data-ld-lime-slab]) .button--secondary",
    );
    assert.equal(btn.decls["--button-bg"], "transparent");
    assert.equal(btn.decls["--tw-shadow"], "inset 0 0 0 1.5px var(--ink)");
    assert.equal(btn.at.length, 0, "unlayered, over the theme's layered secondary face");
  });
});

describe("6 · Setup and the lists", () => {
  const css = "styles/land/tours-grow.css";
  const quiet = '.mod-figs.is-three:has(> .mod-figure [data-shot="tours-grow/setup-mode-3"])';

  it("the phone is a tall card beside two stacked word-and-screen cards", () => {
    const grid = find(css, quiet);
    assert.equal(grid.decls["grid-template-columns"], "minmax(0, 5fr) minmax(0, 7fr)");
    assert.deepEqual(grid.at, ["@media (min-width: 1100px)"]);
    const phone = find(css, `${quiet} > .mod-figure:nth-child(3)`);
    assert.equal(phone.decls["grid-row"], "1 / span 2");
    const side = find(css, `${quiet} > .mod-figure:nth-child(-n + 2)`);
    assert.equal(side.decls["grid-column"], "2");
    const words = find(css, `${quiet} > .mod-figure:nth-child(-n + 2) > figcaption`);
    assert.equal(words.decls["grid-column"], "1", "words on the start side");
    const screen = find(css, `${quiet} > .mod-figure:nth-child(-n + 2) > .mod-tray`);
    assert.equal(screen.decls["grid-column"], "2", "the screen on the end side");
    assert.equal(screen.decls["border-start-start-radius"], "0", "logical corners, mirrors in RTL");
  });

  it("the steps carry no rails", () => {
    for (const r of rules(css).filter((x) =>
      /^\.tg-flow( > li(:first-child)?)?$/.test(x.selector),
    )) {
      assert.equal(r.decls["border-top"], undefined, `${r.selector} ${r.at.join(" ")}`);
      assert.equal(r.decls["border-inline-start"], undefined, `${r.selector} ${r.at.join(" ")}`);
    }
  });

  it("a list of rows is one surface on the ground, not a tinted band that bleeds", () => {
    const tray = find(css, ".tg-list-tray");
    assert.equal(tray.decls.background, "var(--surface)");
    assert.equal(tray.decls["box-shadow"], "0 0 0 1px var(--border)");
    assert.equal(tray.decls["margin-inline-end"], undefined, "no bleed");
    assert.doesNotMatch(JSON.stringify(tray.decls), /--ld-tint/);
    assert.equal(
      find(css, ".tg-list-row + .tg-list-row").decls["border-block-start"],
      "1px solid var(--separator)",
    );
  });

  it("the first question starts open", () => {
    assert.match(
      read("components/land/sections/modules/body.tsx"),
      /<Faq group=\{section\._key\} items=\{section\.items\} openFirst \/>/,
    );
  });
});
