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
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parse } from "postcss";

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
    for (const r of system) assert.deepEqual(r.at, [], `${r.selector}: unlayered`);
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
