/*
 * The landing design round 2 of 28 Nov (owner's feedback, relayed by the CTO; ui.md 5e "Surfaces"
 * band inset rhythm and layer stacks, 5g.2 "Media row", 5g.11 "Entrances and scroll-linked moves"
 * and "Holo player cards"). No browser: components are called or rendered by the real React server
 * renderer (the .tsx compiled with TypeScript's JSX transform on load) and the stylesheets are read
 * with PostCSS.
 *
 * 1. Enrolment, "Leads and trials": the overview is one media row of three, every figure with its
 *    picture on its caption's start edge; the board is the band's own picture above the row.
 * 2. Studio hero: the Night band is an inset panel with the same gap under the product bar as below
 *    it, the standard section padding inside, and the sport tabs at the head gap from the buttons.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parse } from "postcss";
import ts from "typescript";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");

registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier.startsWith("@/")) {
      const base = resolve(web, specifier.slice(2));
      for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
        if (existsSync(cand) && statSync(cand).isFile()) return next(pathToFileURL(cand).href, ctx);
      }
    }
    return next(specifier, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, ctx);
    const js = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: false,
      },
      fileName: fileURLToPath(url),
    }).outputText;
    return { format: "module", source: js, shortCircuit: true };
  },
});

const mod = (p) => import(pathToFileURL(resolve(web, p)).href);

/** Every rule of a stylesheet with its selector, its declarations and the at-rules around it. */
function rulesOf(css) {
  const out = [];
  parse(css).walkRules((r) => {
    const at = [];
    for (let p = r.parent; p && p.type !== "root"; p = p.parent) {
      if (p.type === "atrule") at.push(`@${p.name} ${p.params}`);
    }
    const decls = Object.fromEntries(
      r.nodes.filter((n) => n.type === "decl").map((d) => [d.prop, d.value]),
    );
    out.push({ selector: r.selector, decls, at });
  });
  return out;
}
const rule = (rules, selector) => rules.find((r) => r.selector.trim() === selector);

const modulesCss = rulesOf(read("styles/land/modules.css"));

/** A page's section by its key, from the content documents. */
async function sectionOf(docsPath, path, key) {
  const { DOCS } = await mod(docsPath);
  const page = DOCS.find((d) => d.path === path);
  assert.ok(page, `${path} exists`);
  const section = page.sections.find((s) => s._key === key);
  assert.ok(section, `${path} has ${key}`);
  return section;
}

describe("1 · Leads and trials: one media row", () => {
  it("draws three figures, each with a captured picture and a caption, and the board above them", async () => {
    const section = await sectionOf(
      "lib/marketing/content/docs/land/modules.ts",
      "/product/enrolment",
      "leads",
    );
    const { overviewRow } = await mod("components/land/sections/modules/overview-row.ts");
    const row = overviewRow(section);
    assert.equal(row.layout, "three", "one row of three equal columns");
    assert.ok(row.lead, "the board is the band's own picture");
    assert.equal(row.figures.length, 3);
    for (const f of row.figures) {
      assert.equal(f.board, undefined, `${f.title}: the picture is its captured screen`);
      assert.match(f.shot.src, /^\/shots\/modules\/enrolment-leads-\d\.webp$/, f.title);
      assert.ok(f.title && f.body, `${f.title}: a caption under the picture`);
    }
    assert.deepEqual(
      row.figures.map((f) => f.title),
      [
        "A trial ends in a verdict",
        "Every enquiry has an owner",
        "A waitlist that keeps its order",
      ],
    );
  });

  it("keeps every other overview's layout", async () => {
    const section = await sectionOf(
      "lib/marketing/content/docs/land/modules.ts",
      "/product/schedule",
      "spaces",
    );
    const { overviewRow } = await mod("components/land/sections/modules/overview-row.ts");
    const row = overviewRow(section);
    assert.equal(row.layout, "wideTwo");
    assert.equal(row.lead, undefined);
  });

  it("puts each picture on its caption's start edge", () => {
    const frame = rule(modulesCss, ".mod-figs.is-row > .mod-figure [data-ld-frame]");
    assert.ok(frame, "the row's frames have a rule");
    assert.equal(frame.decls["margin-inline"], "0");
    assert.deepEqual(frame.at, [], "unlayered, so it wins over the one frame scale");
    const figure = rule(modulesCss, ".mod-figs.is-row > .mod-figure");
    assert.equal(figure.decls["align-items"], "stretch");
    const css = read("styles/land/modules.css");
    assert.doesNotMatch(css, /\.mod-figs\.is-row[^{]*\{[^}]*text-align:\s*center/);
  });
});

const landCss = rulesOf(read("styles/land.css"));
const studioCss = rulesOf(read("styles/land/coach-studio.css"));
/** Rules whose selector, with its whitespace folded, contains every given part. */
const rulesWith = (rules, ...parts) =>
  rules.filter((r) => parts.every((p) => r.selector.replace(/\s+/g, " ").includes(p)));

describe("2 · bands are inset panels with an equal gap", () => {
  it("keeps the panel gap on every side of a Night or lime band", () => {
    const [panel] = rulesWith(
      landCss,
      "#main >",
      "[data-ld-lime-slab]",
      ".ld-band.dark",
      ":first-child",
    );
    assert.ok(panel, "the panel rule");
    assert.equal(panel.decls.margin, "var(--ld-panel-gap)", "one gap token on every side");
    assert.equal(panel.decls["border-radius"], "var(--ld-panel-radius)");
  });

  it("detaches the first panel under the product bar by the same gap", () => {
    const [under] = rulesWith(
      landCss,
      "#main > .lk-pbar +",
      ".ld-band.dark",
      "[data-ld-lime-slab]",
    );
    assert.ok(under, "a rule for the panel right after the bar");
    assert.equal(
      under.decls["margin-block-start"],
      "calc(var(--lk-pbar-h) + var(--ld-panel-gap))",
      "the bar's height, then the same gap the panel keeps below",
    );
    assert.equal(
      under.decls["--lk-pbar-over"],
      "0px",
      "the panel's padding no longer clears the bar",
    );
    assert.doesNotMatch(under.selector, /:has\(/, "no :has() that would re-style the page");
    assert.deepEqual(under.at, [], "unlayered, like the panel rule it refines");
  });

  it("gives the Studio hero the standard rhythm: equal padding, tabs at the head gap", () => {
    const hero = rule(studioCss, ".csl-hero").decls;
    assert.equal(
      hero["padding-block"],
      "calc(var(--lk-pbar-over, var(--lk-pbar-h, 0px)) + var(--ld-sec)) var(--ld-sec)",
    );
    assert.equal(rule(studioCss, ".csl-hero-wrap").decls.gap, "var(--ld-head-gap)");
    const pins = rulesWith(studioCss, ".csl-scrub > .csl-scrub-pin");
    assert.ok(pins.length >= 1);
    for (const p of pins) {
      assert.equal(p.decls["min-height"], undefined, "no screen-tall pin pushing the tabs away");
      if (p.decls["justify-content"]) assert.equal(p.decls["justify-content"], "flex-start");
    }
    assert.equal(pins[0].decls.top, "calc(var(--lk-pbar-h, 0px) + var(--ld-sec-tight))");
  });
});
