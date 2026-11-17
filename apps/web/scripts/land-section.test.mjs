/**
 * `kit/base.tsx:Section` draws the frame of every section. Six local `Band` wrappers redid it with
 * their own markup (trust, platform, pricing band, modules, tours-grow, tours-run); they were
 * replaced by `Section` props and the rendered markup must not move a byte. The expected strings
 * below are what those `Band`s drew (taken from the served pages before the change, attribute
 * order included); the props are the ones the call sites pass. Section is loaded from its source
 * with `typescript.transpileModule` (no build step), the parts it does not draw here are stubs.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const heroui = await import("@heroui/styles");

const stub = new Proxy(() => null, { get: (_t, key) => (key === "__esModule" ? true : stub) });
const cache = new Map();

/** Loads one `.tsx` file of the app: real code for itself and its siblings in `kit/`, stubs for the rest. */
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const out = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod);
  const req = (id) => {
    if (id === "react" || id === "react/jsx-runtime") return require(id);
    if (id === "@heroui/styles") return heroui;
    if (id === "./inverse-stage") return load(resolve(dirname(file), "inverse-stage.tsx"));
    return stub;
  };
  new Function("exports", "require", "module", out)(mod.exports, req, mod);
  return mod.exports;
}

const { Section } = load(resolve(root, "components/land/kit/base.tsx"));
const { InverseStage } = load(resolve(root, "components/land/kit/inverse-stage.tsx"));

const draw = (props, child = "X") => renderToStaticMarkup(h(Section, props, child));

// The presets the replaced Bands' call sites spread (components/land/sections/<area>/).
const MODULES = {
  bare: true,
  head: false,
  kind: "mod-sec mod-anchor",
  nightFrame: InverseStage,
  ownHead: true,
  wrapKind: "relative",
};
const GROW = {
  bare: true,
  head: false,
  kind: "mod-sec tg-sec mod-anchor",
  ownHead: true,
  wrapKind: "relative",
};
const RUN = {
  bare: true,
  head: false,
  kind: "mod-sec mod-anchor",
  ownHead: true,
  wrapKind: "relative",
};
const TRUST = { bare: true, head: false, labelledBy: "a-heading" };
const PLATFORM = { bare: true, head: false, kind: "pf-sec" };
const bold = (section) => (section.look === "bold" ? "is-bold" : undefined);

describe("Section: the six replaced Bands draw the markup they drew", () => {
  it("trust: always named by its heading, tone and tight", () => {
    assert.equal(
      draw({ ...TRUST, id: "a", tone: "night" }),
      '<section aria-labelledby="a-heading" class="ld-sec dark ld-band" id="a"><div class="ld-wrap">X</div></section>',
    );
    assert.equal(
      draw({ ...TRUST, id: "a", tight: true, tone: "muted" }),
      '<section aria-labelledby="a-heading" class="ld-sec tight alt" id="a"><div class="ld-wrap">X</div></section>',
    );
    assert.equal(
      draw({ ...TRUST, id: "a", tone: undefined }),
      '<section aria-labelledby="a-heading" class="ld-sec" id="a"><div class="ld-wrap">X</div></section>',
    );
  });

  it("platform: a label names it, else its heading; the classes keep their order", () => {
    assert.equal(
      draw({ ...PLATFORM, id: "a", label: "L", className: "pf-says-sec", tight: true }),
      '<section aria-label="L" class="ld-sec pf-sec tight pf-says-sec" id="a"><div class="ld-wrap">X</div></section>',
    );
    assert.equal(
      draw({ ...PLATFORM, id: "a", labelledBy: "a-heading" }),
      '<section aria-labelledby="a-heading" class="ld-sec pf-sec" id="a"><div class="ld-wrap">X</div></section>',
    );
  });

  it("pricing band: heading name, the centred wrap", () => {
    assert.equal(
      draw({
        bare: true,
        head: false,
        id: "a",
        labelledBy: "a-heading",
        wrapClassName: "flex flex-col items-center gap-5 text-center",
      }),
      '<section aria-labelledby="a-heading" class="ld-sec" id="a"><div class="ld-wrap flex flex-col items-center gap-5 text-center">X</div></section>',
    );
  });

  it("modules: titled, untitled with a label, tones, bold, tight, wrap class", () => {
    const titled = { _key: "k", anchor: "a", title: "T" };
    const untitled = { _key: "k", anchor: "a" };
    assert.equal(
      draw({ ...MODULES, section: titled }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec mod-anchor" id="a"><div class="ld-wrap relative">X</div></section>',
    );
    assert.equal(
      draw({ ...MODULES, label: "One, Two", section: untitled, className: "tight" }),
      '<section aria-label="One, Two" class="ld-sec mod-sec mod-anchor tight" id="a"><div class="ld-wrap relative">X</div></section>',
    );
    // a title wins over a label
    assert.equal(
      draw({ ...MODULES, label: "One", section: titled }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec mod-anchor" id="a"><div class="ld-wrap relative">X</div></section>',
    );
    const muted = { ...titled, look: "bold", tone: "muted" };
    assert.equal(
      draw({
        ...MODULES,
        className: [bold(muted), "tight"].filter(Boolean).join(" "),
        section: muted,
      }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec mod-anchor alt is-bold tight" id="a"><div class="ld-wrap relative">X</div></section>',
    );
    // the key stands in for a missing anchor
    assert.equal(
      draw({ ...MODULES, section: { _key: "k", title: "T" }, wrapClassName: "mod-faq" }),
      '<section aria-labelledby="k-heading" class="ld-sec mod-sec mod-anchor" id="k"><div class="ld-wrap relative mod-faq">X</div></section>',
    );
  });

  it("modules: the night section is the page's inverse stage, with no tone class", () => {
    assert.equal(
      draw({ ...MODULES, section: { _key: "k", anchor: "a", title: "T", tone: "night" } }),
      '<section aria-labelledby="a-heading" id="a" class="ld-band dark ld-sec mod-sec mod-anchor" data-ld-stage="inverse"><div class="ld-wrap relative">X</div></section>',
    );
    // without a frame the night tone is the plain dark band (tours-grow and tours-run)
    assert.equal(
      draw({ ...GROW, section: { _key: "k", anchor: "a", title: "T", tone: "night" } }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec tg-sec mod-anchor dark ld-band" id="a"><div class="ld-wrap relative">X</div></section>',
    );
  });

  it("tours-grow: titled, label without a title, class and wrap class", () => {
    assert.equal(
      draw({ ...GROW, section: { _key: "k", anchor: "a", title: "T" }, className: "tg-list" }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec tg-sec mod-anchor tg-list" id="a"><div class="ld-wrap relative">X</div></section>',
    );
    assert.equal(
      draw({
        ...GROW,
        label: "Case",
        section: { _key: "k", anchor: "a" },
        wrapClassName: "flex flex-col gap-8",
      }),
      '<section aria-label="Case" class="ld-sec mod-sec tg-sec mod-anchor" id="a"><div class="ld-wrap relative flex flex-col gap-8">X</div></section>',
    );
    assert.equal(
      draw({
        ...GROW,
        section: { _key: "k", anchor: "a", tone: "muted" },
        className: "tg-works-band",
      }),
      '<section class="ld-sec mod-sec tg-sec mod-anchor alt tg-works-band" id="a"><div class="ld-wrap relative">X</div></section>',
    );
  });

  it("tours-run: the eyebrow names a section with no title", () => {
    assert.equal(
      draw({ ...RUN, label: "Fees", section: { _key: "k", anchor: "a", eyebrow: "Fees" } }),
      '<section aria-label="Fees" class="ld-sec mod-sec mod-anchor" id="a"><div class="ld-wrap relative">X</div></section>',
    );
    assert.equal(
      draw({
        ...RUN,
        label: "Fees",
        section: { _key: "k", anchor: "a", title: "T", eyebrow: "Fees" },
      }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec mod-anchor" id="a"><div class="ld-wrap relative">X</div></section>',
    );
  });

  it("a strip before the wrap (guides) comes first", () => {
    assert.equal(
      draw({ ...RUN, before: h("i", null, "g"), section: { _key: "k", anchor: "a", title: "T" } }),
      '<section aria-labelledby="a-heading" class="ld-sec mod-sec mod-anchor" id="a"><i>g</i><div class="ld-wrap relative">X</div></section>',
    );
  });
});

describe("Section: the callers that existed before are unchanged", () => {
  it("draws its head from the section and names itself by it", () => {
    assert.equal(
      draw({
        section: { _key: "k", anchor: "a", eyebrow: "E", title: "T", lede: "L", tone: "muted" },
      }),
      '<section aria-labelledby="a-heading" class="ld-sec alt" id="a"><div class="ld-wrap"><header class="ld-head"><p class="ld-eyebrow">E</p><h2 class="ld-h2" id="a-heading">T</h2><p class="ld-lead text-muted">L</p></header>X</div></section>',
    );
  });

  it("head={false}: no name, narrow wrap, stage mark, tight and flush", () => {
    assert.equal(
      draw({ head: false, id: "a", narrow: true, stage: "picture", tight: true, flushTop: true }),
      '<section class="ld-sec tight flush-top" data-ld-stage="picture" id="a"><div class="ld-narrow">X</div></section>',
    );
  });
});
