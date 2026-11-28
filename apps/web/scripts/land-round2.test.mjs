/*
 * The landing design round 2 of 28 Nov (owner's feedback, relayed by the CTO; ui.md 5e "Surfaces"
 * band inset rhythm and layer stacks, 5g.2 "Media row", 5g.11 "Entrances and scroll-linked moves"
 * and "Holo player cards"). No browser: components are called or rendered by the real React server
 * renderer (the .tsx compiled with TypeScript's JSX transform on load) and the stylesheets are read
 * with PostCSS.
 *
 * 1. Enrolment, "Leads and trials": the overview is one media row of three, every figure with its
 *    picture on its caption's start edge; the board is the band's own picture above the row.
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
