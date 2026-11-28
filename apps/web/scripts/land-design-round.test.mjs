/*
 * The landing design round of 28 Nov (owner's feedback, relayed by the CTO; ui.md 5e "Timeline
 * stops", 5g.2 "Timeline row", "Before → after", "Constellation hero", "Scale story"). No browser:
 * the parts are rendered by the real React server renderer (the .tsx compiled with TypeScript's JSX
 * transform on load) and the stylesheets are read with PostCSS.
 *
 * 1. The day thread: hover is never a filled block (only on devices that hover), the row and its note
 *    never widen the page, the narrow row snaps and starts at the first stop, and it scrolls by itself
 *    only after the visitor chose a stop.
 * 2. The "One record" hub: its six areas are a real list of links in a named nav; the record card has
 *    no shadow; the nodes stay inside the box; no non-null assertions.
 * 3. The replaced tools: no strike anywhere; each tool says "replaced by one record" in words.
 * 4. The scale story: the roll-up sums per currency, the branches are a choice, the AI mark is the
 *    brand's.
 * 5. Reduced motion stills every move; the new words are in all 15 languages.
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

const { createElement: h } = await import("react");
const { renderToString } = await import("react-dom/server");
const mod = (p) => import(pathToFileURL(resolve(web, p)).href);
const { ThreadPlayer } = await mod("components/land/sections/home/thread-client.tsx");
const { ScaleTree } = await mod("components/land/sections/platform/scale-client.tsx");
const { rollUp, figuresOf } = await mod("components/land/sections/platform/scale-figures.ts");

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

const home = rulesOf(read("styles/land/home.css"));
const platform = rulesOf(read("styles/land/platform.css"));
const rule = (rules, selector) => rules.find((r) => r.selector.trim() === selector);

const stop = (key, time, title) => ({
  key,
  time,
  title,
  who: `${title} who`,
  label: `${title} label`,
  body: `${title} body`,
});
const STOPS = ["09:12", "10:30", "15:00", "17:05", "19:40", "21:14"].map((t, i) =>
  stop(`s${i}`, t, `Stop ${i + 1}`),
);
const LABELS = {
  list: "The day, stop by stop",
  previous: "Previous",
  next: "Next",
  previousStop: "Previous: {name}",
  nextStop: "Next: {name}",
  count: "{n} of {total}",
};

describe("1 · the day thread", () => {
  it("never fills a stop on hover or press, and hovers only where a pointer hovers", () => {
    const states = home.filter((r) => /\.h3t-b:(hover|active)/.test(r.selector));
    assert.ok(states.length >= 3, "the stop states are drawn");
    for (const r of states) {
      // the button itself is never filled: a fill sits only on the small square of a stop not reached
      if (/\.h3t-b:(hover|active)\s*$/.test(r.selector)) {
        assert.equal(r.decls.background, undefined, r.selector);
        assert.equal(r.decls["background-color"], undefined, r.selector);
      }
      if (r.decls.background) assert.match(r.selector, /\.h3t-dot$/, r.selector);
      if (r.selector.includes(":hover")) {
        assert.ok(
          r.at.includes("@media (hover: hover)") || r.at.some((a) => a.includes("reduce")),
          `${r.selector} hovers only on devices that hover`,
        );
      }
    }
    // the open stop keeps its own look (lime square and ring), which hover never draws
    assert.match(rule(home, ".h3t-stop.done .h3t-dot").decls.background, /var\(--accent\)/);
    assert.match(rule(home, ".h3t-stop.open .h3t-dot").decls["box-shadow"], /var\(--accent\)/);
    const under = home.find(
      (r) => r.selector.includes(".h3t-b:hover .h3t-n") && r.decls["text-decoration"],
    );
    assert.match(under.decls["text-decoration"], /2px var\(--mark\)/);
  });

  it("keeps the row and its note inside the page: no fixed width, no min-content of its own", () => {
    const css = read("styles/land/home.css");
    assert.doesNotMatch(css, /min-width:\s*640px/);
    const scroll = rule(home, ".h3t-scroll").decls;
    assert.equal(scroll["min-inline-size"], "0");
    assert.equal(scroll.contain, "inline-size");
    assert.equal(scroll["overflow-x"], "auto");
    assert.equal(rule(home, ".h3t").decls["min-inline-size"], "0");
    assert.equal(rule(home, ".h3t-note").decls["min-inline-size"], "0");
    assert.match(
      rule(home, ".h3t-inner").decls["inline-size"],
      /max\(100%, calc\(var\(--n\) \* var\(--stop-min\)\)\)/,
    );
  });

  it("snaps stop by stop with the rail's edge fade on a side that has more", () => {
    assert.equal(rule(home, ".h3t-scroll").decls["scroll-snap-type"], "x mandatory");
    assert.equal(rule(home, ".h3t-stop").decls["scroll-snap-align"], "start");
    assert.match(rule(home, ".h3t-scroll").decls["mask-image"], /var\(--fs\).*var\(--fe\)/s);
    assert.equal(rule(home, ".h3t-scroll[data-more-start]").decls["--fs"], "var(--rail-fade)");
    assert.equal(rule(home, ".h3t-scroll[data-more-end]").decls["--fe"], "var(--rail-fade)");
    assert.ok(rule(home, '[dir="rtl"] .h3t-scroll'), "the fade mirrors in right to left");
  });

  it("starts at the first stop and scrolls by itself only after the visitor chose a stop", () => {
    const html = renderToString(
      h(ThreadPlayer, { stops: STOPS, labels: LABELS, groupLabel: "The day" }),
    );
    assert.equal([...html.matchAll(/aria-current="step"/g)].length, 1);
    assert.ok(html.indexOf('aria-current="step"') < html.indexOf("10:30"));
    assert.doesNotMatch(html, /data-more-start/, "no fade at the start edge on arrival");
    const src = read("components/land/sections/home/thread-client.tsx");
    assert.match(src, /useEffect\(\(\) => \{\s*if \(auto\) return;/);
    assert.doesNotMatch(src, /scrollTo\(/, "never centred");
    assert.doesNotMatch(src, /scrollIntoView/, "never moves the page");
    assert.match(src, /useRowEdges\(scroller, ".h3t-stop"\)/);
    assert.match(read("components/land/kit/row-edges.ts"), /new IntersectionObserver\(/);
  });

  it("is one surface with one edge and no shadow, the note under a hairline", () => {
    const box = rule(home, ".h3t").decls;
    assert.equal(box.border, "1px solid var(--border)");
    assert.equal(box.background, "var(--surface)");
    assert.equal(box["box-shadow"], "var(--ld-lift-edge)");
    const note = rule(home, ".h3t-note").decls;
    assert.equal(note["box-shadow"], undefined);
    assert.equal(note["border-block-start"], "1px solid var(--separator)");
  });

  it("draws the line in mark and the time as the board does", () => {
    assert.equal(rule(home, ".h3t-fill").decls.background, "var(--mark)");
    assert.match(rule(home, ".h3t-t").decls.font, /^italic 800 26px/);
  });
});

describe("2 · the One record hub (surface fixes only; the new look waits for the owner)", () => {
  const src = read("components/land/sections/platform/intro.tsx");
  it("keeps the six areas a real list of links inside a named nav, the lines decoration", () => {
    assert.match(src, /<RunOnView as="nav" className="pf-con" label=\{section\.areasLabel\}>/);
    assert.match(
      src,
      /<ul className="pf-nodes">[\s\S]*<li[\s\S]*<SmartLink className="pf-node" href=\{area\.href\}/,
    );
    assert.match(src, /<svg\s+aria-hidden="true"\s+className="pf-con-lines"/);
    assert.equal(src.match(/\{ x: \d+, y: \d+, side: "(mid|end|start)" \}/g)?.length, 6);
  });

  it("has no non-null assertion and no cast to place a node", () => {
    assert.doesNotMatch(src, /\]!/);
    assert.doesNotMatch(src, /NODE_AT\[i\]!/);
  });

  it("draws the record card as a surface with one edge, no shadow", () => {
    const rec = rule(platform, ".pf-rec").decls;
    assert.equal(rec["box-shadow"], undefined);
    assert.equal(rec.border, "1px solid var(--border)");
  });

  it("holds every node inside the picture's box (logical, mirrored with the page)", () => {
    assert.equal(rule(platform, '.pf-nodes > li[data-side="end"]').decls["inset-inline-end"], "0");
    assert.equal(
      rule(platform, '.pf-nodes > li[data-side="start"]').decls["inset-inline-start"],
      "0",
    );
    assert.equal(rule(platform, '.pf-nodes > li[data-side="mid"]').decls["margin-inline"], "auto");
    assert.equal(rule(platform, ".pf-nodes > li").decls.left, undefined);
    assert.match(rule(platform, ".pf-node").decls["max-inline-size"], /46cqi/);
  });
});

describe("3 · the replaced tools: before → after, never a strike", () => {
  const src = read("components/land/sections/platform/intro.tsx");
  it("draws no strike in the hero", () => {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /<s>|<del>|line-through|textDecoration/);
    for (const r of platform.filter((x) => x.selector.includes("pf-"))) {
      assert.doesNotMatch(r.decls["text-decoration"] ?? "", /line-through/, r.selector);
      assert.equal(r.decls["text-decoration-thickness"], undefined, r.selector);
    }
  });

  it("says the change in words for every tool, from the dictionary template", () => {
    assert.match(src, /<span className="sr-only">\{fill\(itemText, \{ tool: r \}\)\}<\/span>/);
    const docs = read("lib/marketing/content/docs/land/platform.ts");
    assert.match(docs, /replacedBy: "Replaced by one record"/);
    assert.match(docs, /replacedItem: "\{tool\}, replaced by one record"/);
    const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");
    assert.equal(
      fill("{tool}, replaced by one record", { tool: "Booking tool" }),
      "Booking tool, replaced by one record",
    );
  });

  it("draws the slash as a shape and the arrow mirrored, both decoration", () => {
    assert.match(src, /<i aria-hidden="true" className="pf-was-slash" \/>/);
    assert.match(
      src,
      /<ArrowRight aria-hidden="true" className="pf-swap-arrow rtl:-scale-x-100" \/>/,
    );
    assert.match(rule(platform, ".pf-was-slash").decls.transform, /skewX/);
    assert.ok(rule(platform, '[dir="rtl"] .pf-was-slash'));
  });
});

describe("4 · the scale story", () => {
  const BR = [
    {
      name: "Downtown Sports Park",
      place: "Dubai",
      athletes: 186,
      attendance: 94,
      collected: { minor: 9_640_000, currency: "AED" },
    },
    {
      name: "Marina Aquatics Centre",
      place: "Dubai",
      athletes: 131,
      attendance: 92,
      collected: { minor: 7_130_000, currency: "AED" },
    },
    {
      name: "Al Ain Football Centre",
      place: "Al Ain",
      athletes: 95,
      attendance: 91,
      collected: { minor: 4_690_000, currency: "AED" },
    },
  ];

  it("rolls the branches up as the board does: 412 athletes, 93 %, AED 214,600.00", () => {
    const r = rollUp(BR);
    assert.equal(r.athletes, 412);
    assert.equal(r.attendance, 93);
    assert.deepEqual(r.collected, [{ currency: "AED", minor: 21_460_000 }]);
    assert.deepEqual(figuresOf(r, "en"), ["412", "93%", "AED 214,600.00"]);
  });

  it("keeps each currency on its own line, never converted, with Latin digits in Arabic", () => {
    const r = rollUp([
      ...BR,
      {
        name: "Riyadh",
        place: "Riyadh",
        athletes: 10,
        attendance: 90,
        collected: { minor: 795_000, currency: "SAR" },
      },
    ]);
    assert.deepEqual(
      r.collected.map((c) => c.currency),
      ["AED", "SAR"],
    );
    const [n, , money] = figuresOf(r, "ar");
    assert.match(n, /^[0-9,]+$/);
    assert.match(money, /AED.*·.*SAR/);
  });

  it("draws the branches as a choice with the roll-up as its first option", () => {
    const views = BR.map((b, i) => ({
      id: `b${i}`,
      name: b.name,
      place: b.place,
      figures: figuresOf({ ...b, collected: [b.collected] }, "en"),
    }));
    const html = renderToString(
      h(ScaleTree, {
        label: "Sample data",
        branches: views,
        figureLabels: ["Athletes", "Attendance", "Collected"],
        allLabel: "All branches",
        totals: figuresOf(rollUp(BR), "en"),
      }),
    );
    assert.match(
      html,
      /role="radiogroup"[^>]*aria-label="Sample data"|aria-label="Sample data"[^>]*role="radiogroup"/,
    );
    assert.equal([...html.matchAll(/type="radio"/g)].length, 4);
    assert.match(html, /data-chosen="all"/);
    assert.match(html, /AED 214,600.00/);
    assert.match(html, /aria-hidden="true" class="pf-org-links"/);
  });

  it("uses the brand AI mark and the AI-generated label, never a sparkle", () => {
    const src = read("components/land/sections/platform/stack.tsx");
    assert.match(src, /<AiMark \/>/);
    assert.doesNotMatch(src, /sparkles/);
    assert.match(src, /layer\.aiLabel/);
    const docs = read("lib/marketing/content/docs/land/platform.ts");
    assert.match(docs, /aiLabel: "AI-generated"/);
    // live connections only (ACA-2284): WhatsApp stays out of the rail until it ships
    const stack = docs.slice(docs.indexOf('kind: "providers"'), docs.indexOf('_key: "base"'));
    assert.doesNotMatch(stack, /name: "WhatsApp/);
  });

  it("is a story of surfaces, not a table: no name column, no grey band", () => {
    const layer = rule(platform, ".pf-stk-layer").decls;
    assert.equal(layer["grid-template-columns"], undefined);
    assert.equal(layer.background, "var(--surface)");
    assert.equal(layer.border, "1px solid var(--border)");
    assert.equal(rule(platform, ".pf-stk-layer.is-top"), undefined);
  });
});

describe("5 · reduced motion and the words", () => {
  it("runs the hero's moves only without a reduced-motion preference", () => {
    const moves = platform.filter(
      (x) =>
        /pf-swap|pf-node|pf-pulse/.test(x.selector) &&
        x.decls.animation &&
        x.decls.animation !== "none",
    );
    assert.ok(moves.length >= 4, "the hero's moves are found");
    for (const r of moves) {
      assert.ok(r.at.includes("@media (prefers-reduced-motion: no-preference)"), r.selector);
    }
    assert.match(
      read("components/land/sections/platform/run-client.tsx"),
      /const ran = entered && !reduced;/,
    );
  });

  it("stills the thread under reduced motion (the square's lift included)", () => {
    const still = home.filter((r) => r.at.includes("@media (prefers-reduced-motion: reduce)"));
    const block = still.find(
      (r) => r.selector.includes(".h3t-dot") && r.decls.transition === "none",
    );
    assert.ok(block, "the square has no transition");
    const lift = still.find((r) => r.selector === ".h3t-b:hover .h3t-dot");
    assert.doesNotMatch(lift.decls.transform, /translateY/);
  });

  it("has the new words in all 15 languages, placeholders kept", () => {
    const keys = [
      "Replaced by one record",
      "{tool}, replaced by one record",
      "AI-generated",
      "What it replaces",
    ];
    for (const l of [
      "ar",
      "ru",
      "hi",
      "ur",
      "bn",
      "ml",
      "fil",
      "fa",
      "zh-hans",
      "fr",
      "es",
      "pt-br",
      "de",
      "tr",
    ]) {
      const { strings } = JSON.parse(read(`public/i18n/${l}.json`));
      for (const k of keys) {
        assert.ok(strings[k], `${l}: ${k}`);
        assert.equal(strings[k].includes("{tool}"), k.includes("{tool}"), `${l}: ${k}`);
      }
    }
  });
});
