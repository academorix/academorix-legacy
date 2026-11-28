/*
 * The landing design round 3 of 28 Nov (owner's feedback on the capability pages, screenshots 359 to
 * 410, relayed by the CTO; ui.md 5e "Mockups on the capability pages"). No browser: the stylesheets are
 * read with PostCSS and the captured screens and content documents are imported as modules.
 *
 * 1. Branches, "All branches, or just this one" (405): the overview and "Reach by branch" show their
 *    sample data at every instant: no live moment of a capability page hides or clips a part.
 * 2. Heroes (359 Messages, 369 Reports, 373 Shop, 384 Apps, 404 Branches): ONE shadow, the floating
 *    tier, on every lifted part; no glow and no fade in the scene.
 * 3. Figures (360, 362/363, 368, 371, 374, 396, 406 to 408): every panel a screen stands on is the frame
 *    ground with no dot grid, and no tray, scene or case pane fades a screen out.
 * 4. Rows of figures (365, 370, 372, 391): one media height per row, captions on one line.
 * 5. Add-ons (382): a grouped matrix on one surface, a sticky head with each plan's price from the plan
 *    catalogue, included / price / not-sold cells, the status as a chip.
 * 6. Works with (383): a directory of category surfaces with medium logo tiles, live or coming, only
 *    for integrations the product has.
 * 7. Marketing works with (366): one row of medium partner tiles with the endorsement line. The
 *    partners are the catalogue's ads providers and no others (round 7b, CTO ruling 1 of 28 Nov).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parse } from "postcss";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");
const mod = (p) => import(pathToFileURL(resolve(web, p)).href);

/** Every rule of a stylesheet with its selector, its declarations and the at-rules around it. */
function rulesOf(css) {
  const out = [];
  parse(css).walkRules((r) => {
    const at = [];
    for (let p = r.parent; p && p.type !== "root"; p = p.parent) {
      if (p.type === "atrule") at.push(`@${p.name} ${p.params}`);
    }
    if (at.some((a) => a.startsWith("@keyframes"))) return;
    const decls = Object.fromEntries(
      r.nodes.filter((n) => n.type === "decl").map((d) => [d.prop, d.value]),
    );
    out.push({ selector: r.selector, decls, at });
  });
  return out;
}

/** The frames of one @keyframes block: [{ at: "0%", decls }]. */
function keyframesOf(css, name) {
  let found = null;
  parse(css).walkAtRules("keyframes", (a) => {
    if (a.params === name) {
      found = a.nodes
        .filter((n) => n.type === "rule")
        .map((r) => ({
          at: r.selector,
          decls: Object.fromEntries(
            r.nodes.filter((n) => n.type === "decl").map((d) => [d.prop, d.value]),
          ),
        }));
    }
  });
  return found;
}

const modulesSrc = read("styles/land/modules.css");

/** Every land stylesheet: styles/land.css and styles/land/*.css. */
function landSheets() {
  const dir = resolve(web, "styles/land");
  return [
    { file: "styles/land.css", css: read("styles/land.css") },
    ...readdirSync(dir)
      .filter((n) => n.endsWith(".css"))
      .sort()
      .map((n) => ({ file: `styles/land/${n}`, css: read(`styles/land/${n}`) })),
  ];
}

/** The last compound of a selector (after its last top-level combinator). */
function lastCompound(selector) {
  let depth = 0;
  let from = 0;
  const s = selector.replace(/\s+/g, " ").trim();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && (c === " " || c === ">" || c === "+" || c === "~")) from = i + 1;
  }
  return s.slice(from).trim();
}

/** A frame the loop rests on between plays (its first or last: `0%`, `from`, `100%`, `to`). */
const restFrame = (at) => at.split(",").some((k) => /^(0%|from|100%|to)$/.test(k.trim()));

/**
 * How one keyframe frame hides a part: clipped, faded, scaled to nothing, or a stroke hidden at rest
 * ([] when it only moves it). A `stroke-dashoffset` (a line that draws) hides the stroke only when, in
 * a frame the loop rests on, the offset equals the length of its one dash (`stroke-dasharray`, owner
 * round 5): then a still shows no line. Any other offset leaves part of the line drawn, a drawing
 * effect, and a dash pattern of several values is a marching dashed line.
 * `dash` is the target's `stroke-dasharray` (undefined when the stylesheets give it none).
 */
function hidesIn(decls, { at = "", dash } = {}) {
  const out = [];
  const lit = (v) => v.replace(/var\(--[\w-]+\s*,\s*([^()]+)\)/g, "$1").trim();
  // one dash (`stroke-dasharray: 1` on a `pathLength` of 1): an offset of its whole length moves the
  // gap over the line. A pattern of several values (`7 7`) is a dashed line that marches, never hidden.
  const pattern = lit(dash ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);
  const length = pattern.length === 1 ? Number(pattern[0]) : 0;
  const offset = Math.abs(Number(lit(decls["stroke-dashoffset"] ?? "")));
  if (restFrame(at) && length > 0 && Math.abs(offset - length) < 1e-9)
    out.push("stroke hidden at rest");
  if (decls["clip-path"] !== undefined) out.push("clipped");
  if (decls.opacity !== undefined && lit(decls.opacity) !== "1") out.push("faded");
  if (decls.visibility !== undefined && lit(decls.visibility) !== "visible") out.push("hidden");
  if (
    decls.scale !== undefined &&
    lit(decls.scale)
      .split(/\s+/)
      .some((v) => Number(v) === 0)
  ) {
    out.push("scaled to nothing");
  }
  if (decls.transform !== undefined && /scale[XYZ3d]*\(\s*0\s*[,)]/.test(lit(decls.transform))) {
    out.push("scaled to nothing");
  }
  return out;
}

/**
 * Every keyframe a live moment uses (a rule under `[data-live]`, its animation or animation-name,
 * a custom property it reads resolved), checked frame by frame: a moment moves a part (translate,
 * scale) and keeps it whole. Two kinds of target are effects, not parts the still shows: a
 * pseudo-element (`::before`, `::after`: a pulse ring drawn by the stylesheet) and an element whose
 * own rule draws it at opacity 0 at rest (a travelling comet, a ripple ring), so the settled
 * picture never shows it. Returns one line per frame that hides a part.
 * @param {{ file: string, css: string }[]} sheets
 */
function liveHides(sheets) {
  const keyframes = new Map();
  const custom = new Map();
  const restHidden = new Set();
  /** selector → its `stroke-dasharray` (the dash a drawing line's offset is measured against) */
  const dashes = new Map();
  const roots = sheets.map(({ file, css }) => ({ file, root: parse(css) }));
  for (const { root } of roots) {
    root.walkAtRules("keyframes", (a) => {
      keyframes.set(
        a.params,
        a.nodes
          .filter((n) => n.type === "rule")
          .map((r) => ({
            at: r.selector,
            decls: Object.fromEntries(
              r.nodes.filter((n) => n.type === "decl").map((d) => [d.prop, d.value]),
            ),
          })),
      );
    });
    root.walkDecls((d) => {
      if (d.prop.startsWith("--")) custom.set(d.prop, [...(custom.get(d.prop) ?? []), d.value]);
      const r = d.parent;
      if (d.prop === "stroke-dasharray" && r.type === "rule")
        for (const sel of r.selectors) dashes.set(sel.replace(/\s+/g, " ").trim(), d.value);
      if (d.prop === "opacity" && d.value.trim() === "0" && r.type === "rule") {
        for (const sel of r.selectors) {
          const key = sel.replace(/\s+/g, " ").trim();
          if (!key.includes("[data-") && key === lastCompound(key)) restHidden.add(key);
        }
      }
    });
  }
  const out = [];
  for (const { file, root } of roots) {
    root.walkDecls(/^animation(-name)?$/, (d) => {
      const r = d.parent;
      if (r.type !== "rule" || !/\[data-live[\]=~]/.test(r.selector)) return;
      for (let p = r.parent; p; p = p.parent)
        if (p.type === "atrule" && p.name === "keyframes") return;
      const parts = r.selectors.filter((sel) => /\[data-live[\]=~]/.test(sel)).map(lastCompound);
      const simple = (c) => c.match(/::?[\w-]+(\([^)]*\))?|\[[^\]]*\]|[.#]?[\w-]+/g) ?? [];
      /** A rest rule's compound reaches the target when every simple selector of it is the target's. */
      const atRest = (t) =>
        [...restHidden].some((h) => simple(h).every((x) => simple(t).includes(x)));
      if (parts.every((t) => /::(before|after)$/.test(t) || atRest(t))) return;
      const values = [d.value];
      for (const m of d.value.matchAll(/var\((--[\w-]+)/g))
        values.push(...(custom.get(m[1]) ?? []));
      const names = new Set(
        values.flatMap((v) => v.split(/[\s,()]+/)).filter((t) => keyframes.has(t)),
      );
      const own = r.nodes.find((n) => n.type === "decl" && n.prop === "stroke-dasharray")?.value;
      const dash =
        own ??
        r.selectors
          .flatMap((sel) => [sel.replace(/\s+/g, " ").trim(), lastCompound(sel)])
          .map((key) => dashes.get(key))
          .find(Boolean);
      for (const name of names) {
        for (const f of keyframes.get(name)) {
          for (const how of hidesIn(f.decls, { at: f.at, dash })) {
            out.push(`${file}:${d.source?.start?.line} ${name} ${f.at}: ${how}`);
          }
        }
      }
    });
  }
  return [...new Set(out)];
}

describe("1 · Branches, all branches or one: the sample data always shows", () => {
  it("draws every live effect of the capability template as a move, never a hide", () => {
    const tokens = rulesOf(modulesSrc).find((r) => r.decls["--mm-arrive"]);
    assert.ok(tokens, "the effect tokens");
    for (const t of ["--mm-arrive", "--mm-pop", "--mm-turn", "--mm-tick"]) {
      const name = tokens.decls[t].trim().split(/\s+/)[0];
      const frames = keyframesOf(modulesSrc, name);
      assert.ok(frames?.length, `${t}: its keyframes (${name}) live in modules.css`);
      for (const f of frames) {
        assert.equal(f.decls["clip-path"], undefined, `${name} ${f.at}: never clipped`);
        assert.ok(
          f.decls.opacity === undefined || f.decls.opacity === "1",
          `${name} ${f.at}: never faded`,
        );
        assert.notEqual(f.decls.scale?.trim(), "0", `${name} ${f.at}: never scaled away`);
      }
    }
  });

  it("gives the three Branches figures only those effects", () => {
    const rules = rulesOf(modulesSrc).filter((r) => r.selector.includes("mm-branches-switch"));
    assert.ok(rules.length >= 3);
    for (const r of rules) {
      for (const [prop, value] of Object.entries(r.decls)) {
        if (prop === "animation") assert.match(value, /^var\(--mm-(arrive|pop|press|turn|tick)\)$/);
        else assert.match(prop, /^animation-delay$/, `${r.selector}: only an effect and its delay`);
      }
    }
  });

  it("moves a part and never hides it in every live moment of every land stylesheet", () => {
    assert.deepEqual(liveHides(landSheets()), []);
  });

  it("fails a live moment that clips, fades or scales a part away (must-fail fixture)", () => {
    const sheet = (css) => [{ file: "fixture.css", css }];
    const fx = `
      [data-motion~="live"][data-live] .row { animation: fx-in 5s infinite backwards; }
      @keyframes fx-in { 0% { clip-path: inset(0 100% 0 0); opacity: 0; } 100% { opacity: 1; } }`;
    assert.deepEqual(liveHides(sheet(fx)), [
      "fixture.css:2 fx-in 0%: clipped",
      "fixture.css:2 fx-in 0%: faded",
    ]);
    const viaToken = `
      .frame { --fx-pop: fx-pop 5s infinite; }
      [data-live] .chip { animation: var(--fx-pop); }
      @keyframes fx-pop { from { transform: scale(0); } }`;
    assert.deepEqual(liveHides(sheet(viaToken)), ["fixture.css:3 fx-pop from: scaled to nothing"]);
    const fallback = `
      [data-live] .bar { animation-name: fx-fill; }
      @keyframes fx-fill { from { transform: scaleX(var(--v0, 0)); } }`;
    assert.deepEqual(liveHides(sheet(fallback)), ["fixture.css:2 fx-fill from: scaled to nothing"]);
    const moves = `
      [data-live] .row { animation: fx-move 5s infinite; }
      [data-live] .chip::after { animation: fx-ring 5s infinite; }
      .comet { opacity: 0; }
      [data-live] .comet { opacity: 1; animation: fx-ring 3s infinite; }
      @keyframes fx-move { from { translate: -14px 0; scale: 0.94; } }
      @keyframes fx-ring { to { opacity: 0; transform: scale(2); } }`;
    assert.deepEqual(liveHides(sheet(moves)), [], "a move, a pseudo ring and a rest-hidden comet");
  });

  it("counts a drawing line as hiding only when it rests fully hidden (must-fail fixture)", () => {
    const sheet = (css) => [{ file: "fixture.css", css }];
    const draw = `@keyframes fx-draw { 0% { stroke-dashoffset: 1; } 8%, 94% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 1; } }`;
    assert.deepEqual(
      liveHides(
        sheet(
          `[data-live] .arrow { stroke-dasharray: 1; animation: fx-draw 5s infinite; }\n${draw}`,
        ),
      ),
      [
        "fixture.css:1 fx-draw 0%: stroke hidden at rest",
        "fixture.css:1 fx-draw 100%: stroke hidden at rest",
      ],
      "the offset is the whole dash: a still between plays shows no line",
    );
    assert.deepEqual(
      liveHides(
        sheet(
          `.arrow { stroke-dasharray: 1; }\n[data-live] .arrow { animation: fx-draw 5s infinite; }\n${draw}`,
        ),
      ),
      [
        "fixture.css:2 fx-draw 0%: stroke hidden at rest",
        "fixture.css:2 fx-draw 100%: stroke hidden at rest",
      ],
      "the dash set by the part's own rule",
    );
    assert.deepEqual(
      liveHides(
        sheet(
          `[data-live] .arrow { stroke-dasharray: 100; animation: fx-draw 5s infinite; }\n${draw}`,
        ),
      ),
      [],
      "an offset of 1 on a dash of 100 leaves the line drawn: a drawing effect",
    );
    assert.deepEqual(
      liveHides(
        sheet(
          `[data-live] .arrow { stroke-dasharray: 1; animation: fx-rest 5s infinite; }\n@keyframes fx-rest { 0%, 100% { stroke-dashoffset: 0.88; } 8%, 94% { stroke-dashoffset: 0; } }`,
        ),
      ),
      [],
      "a line that rests partly drawn is a drawing effect",
    );
    assert.deepEqual(
      liveHides(
        sheet(
          `[data-live] .ant { stroke-dasharray: 7 7; animation: fx-march 1s infinite; }\n@keyframes fx-march { to { stroke-dashoffset: -14; } }`,
        ),
      ),
      [],
      "a dashed line that marches is never hidden",
    );
  });

  it("renders the sample academy's figures and reach in the captured screens", async () => {
    const { default: all } = await mod(
      "lib/marketing/live-shots/generated/modules/branches-switch-1.ts",
    );
    for (const w of ["All branches", "Athletes", "412", "93%", "AED 214,600.00", "AED 3,375.00"]) {
      assert.ok(all.html.includes(w), `"All branches" shows ${w}`);
    }
    assert.equal((all.html.match(/class=\\?"sheet kpi s\\?"/g) ?? []).length, 4, "four figures");
    const { default: one } = await mod(
      "lib/marketing/live-shots/generated/modules/branches-switch-2.ts",
    );
    for (const w of ["Marina", "131", "92%", "AED 71,300.00"]) assert.ok(one.html.includes(w), w);
    const { default: reach } = await mod(
      "lib/marketing/live-shots/generated/modules/branches-switch-3.ts",
    );
    assert.ok(reach.html.includes("Reach by branch"));
    const rows = [
      ...reach.html.matchAll(
        /<b class="small">([^<]+)<\/b><span class="cap muted">([^<]+)<\/span><\/span><span class="tag">([^<]+)</g,
      ),
    ];
    assert.deepEqual(
      rows.map((m) => m[3]),
      ["Downtown Sports Park", "Marina Aquatics Centre", "Downtown Sports Park", "All branches"],
      "four people, each with their reach",
    );
  });
});

const systemSrc = read("styles/land/mockup-system.css");
const system = rulesOf(systemSrc);
/** The rule of mockup-system.css that sets `prop`, by a part of its selector. */
const sets = (part, prop) =>
  system.filter(
    (r) => r.selector.replace(/\s+/g, " ").includes(part) && r.decls[prop] !== undefined,
  );

describe("2 · Heroes: one shadow on the floating tier, no glow, no fade", () => {
  it("loads after the generated sheets and the frame edge", () => {
    const globals = read("styles/globals.css");
    const at = (f) => globals.indexOf(`@import "./land/${f}"`);
    assert.ok(at("mockup-system.css") > at("frame-edge.css"), "after frame-edge.css");
    assert.ok(at("frame-edge.css") > at("live-shots-box.css"), "the generated sheets come first");
    for (const r of system) {
      assert.ok(!r.at.some((a) => a.startsWith("@layer")), `${r.selector}: unlayered`);
    }
  });

  it("gives every lifted part of a hero, split scene and case the overlay shadow alone", () => {
    const [lift] = sets(".hx-card,", "box-shadow");
    assert.ok(lift, "the floating tier rule");
    assert.equal(lift.decls["box-shadow"], "var(--overlay-shadow)");
    const sel = lift.selector.replace(/\s+/g, " ");
    for (const scope of [".mod-hero", ".mod-split-s", ".tg-split-s", ".mod-case-s"]) {
      assert.ok(sel.includes(scope), `scoped to ${scope}`);
    }
    for (const part of [
      ".hx-card",
      ".hx-toast",
      ".lh-win",
      ".lh-card",
      ".bh-card",
      ".lk-lift",
      ".fr-browser",
    ]) {
      assert.ok(sel.includes(part), `${part} floats on the one shadow`);
    }
    // every shadow this file sets is the floating tier or none: never a stack of drops
    for (const r of system) {
      const v = r.decls["box-shadow"];
      if (v !== undefined)
        assert.match(
          v,
          /^(var\(--overlay-shadow\)|none|inset 0 0 0 1px var\(--border\))$/,
          r.selector,
        );
    }
  });

  it("outranks the capture's drop on a hero card and a window inside a lifted part", () => {
    // the generated `.axl.axb:where(...) .lh-win .fr-browser` has four classes; ours has five
    const box = read("styles/land/live-shots-box.css");
    assert.match(box, /\.axl\.axb:where\([^)]*\) \.lh-win \.fr-browser \{/);
    const [inner] = sets(":is(.fr-browser, .fr-window)", "box-shadow");
    assert.equal(inner.decls["box-shadow"], "none");
  });

  it("draws no glow behind the cards and no fade in a hero scene", () => {
    const [glow] = sets(".hx-scene::before", "content");
    assert.equal(glow.decls.content, "none");
    const [fade] = sets(
      ":is(.mod-hero-scene, .tg-hero-scene) [data-ld-frame][data-fade] > .axl::after",
      "content",
    );
    assert.equal(fade.decls.content, "none");
  });
});

/** Classes whose generated rule paints a grey ground (Surface secondary) or a dot grid. */
function greyGrounds() {
  const css = ["styles/land/live-shots.css", "styles/land/live-shots-box.css"].map(read).join("\n");
  const out = new Set();
  parse(css).walkRules((r) => {
    const grey = r.nodes.some(
      (n) =>
        n.type === "decl" &&
        n.prop.startsWith("background") &&
        /surface-secondary|radial-gradient\(\s*color-mix\(in oklab, var\(--border\)/.test(n.value),
    );
    if (!grey) return;
    for (const sel of r.selectors) {
      const last = sel.trim().split(/\s+/).pop();
      const m = /\.([a-z0-9-]+)(?:::?before)?$/.exec(last);
      if (m) out.add(m[1]);
    }
  });
  return out;
}

/** The classes the captured screens of the capability pages use. */
async function capabilityClasses() {
  const out = new Set();
  for (const dir of ["modules", "tours-grow", "tours-run"]) {
    const base = `lib/marketing/live-shots/generated/${dir}`;
    for (const f of readdirSync(resolve(web, base))) {
      for (const m of read(`${base}/${f}`).matchAll(/class=\\?"([^"\\]*)\\?"/g)) {
        for (const k of m[1].split(/\s+/)) if (k) out.add(k);
      }
    }
  }
  return out;
}

describe("3 · Figures: one surface, no fade", () => {
  it("puts every panel a capability screen stands on on the frame ground, with no dot grid", async () => {
    const used = await capabilityClasses();
    const grey = greyGrounds();
    // a panel by name: a mini stage, pane, figure canvas, frame box, mat, bleed, stage, case side or phone card
    const panel =
      /-(mini|pane|fc|fr|split-r|case-pic|case-s|case-p|mat|bleed|stage|phcard)$|^stagebox$/;
    const covered = `${systemSrc}\n${read("styles/land/frame-grounds.css")}`;
    const missing = [...used].filter(
      (k) => grey.has(k) && panel.test(k) && !covered.includes(`.${k}`),
    );
    assert.deepEqual(missing, [], "every grey panel of a capability screen is whitened");
    const [ground] = sets(".br-mini,", "background");
    assert.equal(ground.decls.background, "var(--ld-frame-ground, var(--background))");
    const [dots] = sets(".mp-pane, .mp-split-r", "content");
    assert.equal(dots.decls.content, "none", "the dot grids are gone");
    const [kase] = sets(".mod-case > .mod-case-s", "background");
    assert.match(kase.decls.background, /^var\(--ld-frame-ground/, "a case is one surface");
  });

  it("names only panels the captured screens really draw grey", async () => {
    const used = await capabilityClasses();
    const grey = greyGrounds();
    const [ground] = sets(".br-mini,", "background");
    for (const m of ground.selector.matchAll(/\.([a-z0-9-]+)/g)) {
      if (m[1] === "axl" || m[1] === "axb") continue;
      assert.ok(used.has(m[1]), `.${m[1]} is drawn by a capability screen`);
      assert.ok(grey.has(m[1]), `.${m[1]} is grey in the capture`);
    }
  });

  it("lets no tray, split scene or case pane fade a screen out", () => {
    const fades = sets(".mod-tray [data-ld-frame] > .axl::after", "content");
    assert.equal(fades.length, 1);
    const sel = fades[0].selector.replace(/\s+/g, " ");
    assert.equal(fades[0].decls.content, "none");
    assert.ok(
      sel.includes(
        ":is(.mod-split-s, .tg-split-s, .mod-case-s) [data-ld-frame][data-fade] > .axl::after",
      ),
    );
    assert.ok(
      sel.includes(".ld-browser:is(.lk-flush-b, .lk-flush-r, .lk-flush-l) > .ld-screen::after"),
    );
    // the fades it removes are the kit's (enter.css), so a later fade rule there needs this file too
    const enter = read("styles/land/enter.css");
    assert.match(enter, /\.mod-tray \[data-ld-frame\] > \.axl::after \{/);
  });
});

describe("4 · Rows of figures: one media height, captions on one line", () => {
  const row = ".mod-figs:is(.is-two, .is-three, .is-row):not(.is-panel)";
  const inRow = (tail) => system.find((r) => r.selector.replace(/\s+/g, " ") === `${row}${tail}`);

  it("makes each figure two rows of the row's grid, from tablet up", () => {
    const grid = inRow("");
    assert.equal(grid.decls["grid-template-rows"], "auto auto");
    const fig = inRow(" > .mod-figure");
    assert.equal(fig.decls.display, "grid");
    assert.equal(fig.decls["grid-row"], "span 2");
    assert.equal(
      fig.decls["grid-template-rows"],
      "subgrid",
      "trays and captions share the row lines",
    );
    for (const r of [grid, fig]) assert.deepEqual(r.at, ["@media (min-width: 768px)"]);
  });

  it("draws the tray as the media box: the frame ground, one edge, the picture centred", () => {
    const tray = inRow(" > .mod-figure > .mod-tray");
    assert.equal(tray.decls["justify-content"], "center");
    assert.match(tray.decls.background, /^var\(--ld-frame-ground/);
    assert.equal(
      inRow(" > .mod-figure > .mod-tray::after").decls["box-shadow"],
      "inset 0 0 0 1px var(--border)",
    );
    assert.equal(inRow(" > .mod-figure > .mod-tray [data-ld-frame]::after").decls.content, "none");
  });

  it("covers the rows the owner named: Marketing, Reports and the setup import", async () => {
    const { overviewRow } = await mod("components/land/sections/modules/overview-row.ts");
    const { DOCS } = await mod("lib/marketing/content/docs/land/tours-grow.ts");
    const rows = (path) =>
      DOCS.find((d) => d.path === path)
        .sections.filter((s) => s._type === "moduleOverview")
        .map((s) => overviewRow(s).layout);
    for (const path of ["/product/marketing", "/product/reports", "/product/setup"]) {
      const layouts = rows(path);
      assert.ok(layouts.length, `${path} has figure rows`);
      assert.ok(
        layouts.some((l) => ["two", "three"].includes(l)),
        `${path}: a row of two or three that the rule balances`,
      );
    }
  });
});

describe("5 · Add-ons: a grouped matrix priced from the plan catalogue", () => {
  const pricesSection = async () => {
    const { DOCS } = await mod("lib/marketing/content/docs/land/tours-grow.ts");
    const found = DOCS.flatMap((d) => d.sections ?? []).filter((s) => s._type === "growPrices");
    assert.equal(found.length, 1, "one add-ons matrix");
    return found[0];
  };

  it("heads every plan column with that plan's price token and no typed amount", async () => {
    const section = await pricesSection();
    const { ACADEMY_PLAN_IDS, ACADEMY_PLANS } = await mod("lib/marketing/plan-facts.ts");
    const { matrixHead } = await mod("components/land/sections/tours-grow/price-matrix.ts");
    const head = matrixHead(section);
    assert.deepEqual(
      head.plans.map((p) => p.name),
      ACADEMY_PLAN_IDS.map((p) => ACADEMY_PLANS[p].name),
    );
    head.plans.forEach((p, i) => {
      const id = ACADEMY_PLAN_IDS[i];
      const from = ACADEMY_PLANS[id].priceFrom ? "From " : "";
      assert.equal(
        p.price?.text,
        `${from}{{price:plan.${id}.month}}`,
        `${p.name}: the catalogue's price`,
      );
      assert.equal(p.price?.sub, "a month");
    });
    assert.ok(head.addOn && head.status, "the add-on and status heads stay");
  });

  it("types no currency amount anywhere in the matrix: every price is a token", async () => {
    const section = await pricesSection();
    const text = JSON.stringify(section);
    assert.doesNotMatch(text, /\b(AED|USD|SAR|QAR)\s?\d/, "no literal price");
    for (const g of section.groups) {
      for (const r of g.rows) {
        for (const c of r.cells) {
          if (
            (c.kind ?? "price") === "price" &&
            /\d/.test(c.text) &&
            !/hour|athlete|included/i.test(c.text)
          ) {
            assert.match(c.text, /\{\{(price|amount):/, `${r.name}: ${c.text} is a price token`);
          }
        }
      }
    }
  });

  it("draws one surface, a sticky plan head, kind-marked cells and the status as a chip", () => {
    const src = read("components/land/sections/tours-grow/blocks.tsx");
    assert.match(src, /data-cell=\{kind\}/, "each cell says what it holds");
    assert.match(src, /className="tg-book-plan"/);
    assert.match(src, /<Status kind=\{STATUS_KIND\[r\.status\.kind\]\}>/, "the status is a chip");
    const css = rulesOf(read("styles/land/tours-grow.css"));
    const box = css.find((r) => r.selector === ".tg-book" && r.decls.background);
    assert.equal(box.decls.background, "var(--surface)");
    assert.equal(box.decls["box-shadow"], "inset 0 0 0 1px var(--border)");
    const sticky = css.find((r) => r.selector === ".tg-book thead th" && r.decls.position);
    assert.equal(sticky.decls.position, "sticky");
    assert.match(sticky.decls.top, /--lk-pbar-h/, "under the product bar");
    assert.equal(sticky.decls.background, "var(--surface)");
    assert.ok(sticky.at.includes("@media (min-width: 1100px)"), "where the matrix fits");
    const unbox = css.find((r) => r.selector === ".tg-book" && r.decls["overflow-x"] === "visible");
    assert.ok(unbox?.at.includes("@media (min-width: 1100px)"), "the box no longer scrolls there");
    const inc = css.find((r) => r.selector === ".tg-pc.is-inc .tg-pc-v" && r.decls.background);
    assert.equal(inc.decls.background, "var(--ld-tint)", "included is a tinted chip");
  });
});

describe("6 · Works with: a logo-tile directory of the real integrations", () => {
  it("names only integrations of the catalogue, each with its live or coming state", async () => {
    const { DOCS } = await mod("lib/marketing/content/docs/land/tours-grow.ts");
    const [section] = DOCS.flatMap((d) => d.sections ?? []).filter(
      (s) => s._type === "growProviders",
    );
    assert.ok(section?.rows.length, "the directory has categories");
    const { INTEGRATION_DIRECTORY } = await mod(
      "components/land/sections/integrations/catalogue.ts",
    );
    const byName = new Map(INTEGRATION_DIRECTORY.map((e) => [e.name, e]));
    for (const r of section.rows) {
      assert.ok(r.providers.length, `${r.title}: at least one tile`);
      for (const p of r.providers) {
        // Academorix's own managed sender is the product itself, not a third-party integration
        if (p.name === "Academorix") continue;
        const entry = byName.get(p.name);
        assert.ok(entry, `${r.title}: ${p.name} is an integration the product has`);
        assert.equal(Boolean(p.coming), entry.status === "coming", `${p.name}: its state`);
      }
    }
  });

  it("throws on a name the catalogue does not hold, and keeps Academorix as the product itself", async () => {
    const { integration } = await mod("lib/marketing/content/docs/land/tours-grow.ts");
    assert.throws(
      () => integration("Mailchimp"),
      /"Mailchimp" is not in the integration catalogue/,
    );
    assert.throws(
      () => integration("Academorix"),
      /not in the integration catalogue/,
      "the own sender is no integration",
    );
    assert.deepEqual(integration("Stripe"), { name: "Stripe" });
    assert.deepEqual(integration("TikTok"), { name: "TikTok", coming: true });
    const { DOCS } = await mod("lib/marketing/content/docs/land/tours-grow.ts");
    const [section] = DOCS.flatMap((d) => d.sections ?? []).filter(
      (s) => s._type === "growProviders",
    );
    const own = section.rows.flatMap((r) => r.providers).filter((p) => p.name === "Academorix");
    assert.deepEqual(own, [{ name: "Academorix" }], "the managed sender, always live");
  });

  it("draws each category as a surface of medium tiles marked live or coming", () => {
    const src = read("components/land/sections/tours-grow/blocks.tsx");
    const from = src.indexOf("export function GrowProviders");
    const body = src.slice(from, src.indexOf("export function", from + 10));
    assert.match(body, /<Surface className="tg-dir-cat">/);
    assert.match(body, /data-state=\{p\.coming \? "coming" : "live"\}/);
    assert.match(
      body,
      /<Tile settings=\{settings\} tile=\{p\} \/>/,
      "medium tiles, not the small pills",
    );
    const css = rulesOf(read("styles/land/tours-grow.css"));
    const grid = css.find(
      (r) =>
        r.selector === ".tg-dir" &&
        r.decls["grid-template-columns"] &&
        !r.at.some((a) => a.startsWith("@media")),
    );
    assert.equal(grid?.decls["grid-template-columns"], "repeat(3, minmax(0, 1fr))");
    const tile = css.find((r) => r.selector === ".tg-dir-tiles .tg-tile");
    assert.equal(tile.decls["min-height"], "52px");
    assert.ok(!css.some((r) => r.selector.includes("tg-ww")), "the old row list is gone");
  });
});

describe("7 · Marketing works with: one row of medium partner tiles, with the note", () => {
  it("keeps the partners as tiles, with the works-with, not endorsed-by line under them", async () => {
    const { DOCS } = await mod("lib/marketing/content/docs/land/tours-grow.ts");
    const { ADD_ONS } = await mod("../../packages/academorix/domain/src/pricing-catalogue.ts");
    const { INTEGRATION_DIRECTORY } = await mod(
      "components/land/sections/integrations/catalogue.ts",
    );
    const page = DOCS.find((d) => d.path === "/product/marketing");
    const works = page.sections.find((s) => s._type === "growWorks");
    // The partners are the catalogue's ads providers, read from the same price book and integrations
    // directory the page reads (round 7b, CTO ruling 1): the directory's "ads" entries that are
    // connections of the price book's Ads connector, each in its directory state. None typed here.
    assert.ok(ADD_ONS.ads_connector, "the Ads connector is an add-on of the price book");
    const ads = INTEGRATION_DIRECTORY.filter(
      (e) => e.category === "ads" && e.price.kind === "addOn" && e.price.addOn === "ads_connector",
    );
    assert.ok(ads.length >= 2, "at least two ads providers in the catalogue");
    assert.deepEqual(
      works.tiles.map((t) => t.name),
      ads.map((e) => e.name),
      "the Works-with tiles are the catalogue's ads providers, no more and no fewer",
    );
    for (const t of works.tiles) {
      const entry = ads.find((e) => e.name === t.name);
      assert.equal(Boolean(t.coming), entry.status === "coming", `${t.name}: its directory state`);
    }
    assert.equal(
      works.note,
      "Works with, not endorsed by",
      "the endorsement line stays, in every dictionary",
    );
    const src = read("components/land/sections/tours-grow/split.tsx");
    assert.match(
      src,
      /\{section\.note \? <p className="ld-fine text-muted">\{section\.note\}<\/p> : null\}/,
    );
  });

  it("lays them in one row from tablet up, at a medium size", () => {
    const css = rulesOf(read("styles/land/tours-grow.css"));
    const row = css.find((r) => r.selector === ".tg-works-tiles" && r.decls.display === "grid");
    assert.equal(row.decls["grid-auto-flow"], "column", "a column per partner, one row");
    assert.equal(row.decls["grid-template-columns"], undefined);
    const tablet = css.filter(
      (r) => r.selector === ".tg-works-tiles" && r.at.some((a) => /1099px/.test(a)),
    );
    assert.deepEqual(tablet, [], "no tablet wrap");
    const tile = css.find(
      (r) => r.selector === ".tg-works-tiles .tg-tile" && r.decls.height === "64px",
    );
    assert.ok(tile, "medium tiles");
    const mark = css.find((r) => r.selector === ".tg-works-tiles .tg-tile .tg-tile-i");
    assert.equal(mark.decls.width, "32px", "bigger partner marks");
  });
});
