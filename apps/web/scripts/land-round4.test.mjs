/*
 * The landing owner review round 4 of 28 Nov (relayed by the CTO; ui.md 5e "Mockups on the capability
 * pages", 5g.11 "Holo player cards"). No browser: the geometry is reasoned from the captured markup
 * (`lib/marketing/live-shots/generated/**`) and the stylesheets are read with PostCSS.
 *
 * 1. Holo cards in their scenes: every holo card that stands in place of a flat card
 *    (`components/land/kit/holo-spots.ts`) ends inside the screen's box and its reach, so it stays
 *    inside the panel at every width (the box scales with its column: kit/live-shot.tsx).
 * 2. Group A crops: the Branches cards, the transfer drawer and the Sites overview windows stand whole
 *    in their panels with room for their one shadow, the pricing screen fills its window, and a tray's
 *    card carries the floating tier (styles/land/mockup-system.css sections 1 and 5).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parse } from "postcss";

import "../../../tools/scripts/ts-resolve.mjs";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(web, p), "utf8");
const mod = (p) => import(pathToFileURL(resolve(web, p)).href);
const shotOf = async (name) => (await mod(`lib/marketing/live-shots/generated/${name}.ts`)).default;

/** Every rule of a stylesheet: its selector (whitespace folded) and its declarations (`!important` kept). */
function rulesOf(css) {
  const out = [];
  parse(css).walkRules((r) => {
    const decls = Object.fromEntries(
      r.nodes
        .filter((n) => n.type === "decl")
        .map((d) => [d.prop, d.important ? `${d.value} !important` : d.value]),
    );
    out.push({ selector: r.selector.replace(/\s+/g, " ").trim(), decls });
  });
  return out;
}
const system = rulesOf(read("styles/land/mockup-system.css"));
const ruleWith = (part) => system.filter((r) => r.selector.includes(part));

/* ------------------------------------------------------------------ 2D transforms, CSS order */

const I = [1, 0, 0, 1, 0, 0];
const mul = ([a, b, c, d, e, f], [A, B, C, D, E, F]) => [
  a * A + c * B,
  b * A + d * B,
  a * C + c * D,
  b * C + d * D,
  a * E + c * F + e,
  b * E + d * F + f,
];
/** The matrix of a transform list such as `scale(1.2) rotate(-5deg)` (functions apply right to left). */
function matrixOf(t) {
  let m = I;
  for (const [, fn, args] of t.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args.split(",").map((x) => parseFloat(x));
    if (fn === "scale") m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (fn === "translate") m = mul(m, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    else if (fn === "rotate") {
      const r = (v[0] * Math.PI) / 180;
      m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
    } else throw new Error(`unknown transform ${fn}`);
  }
  return m;
}
const apply = ([a, b, c, d, e, f], [x, y]) => [a * x + c * y + e, b * x + d * y + f];

describe("1 · holo cards stay inside their scenes", () => {
  it("ends every card inside the screen's box and reach, at every width", async () => {
    const { HOLO_SPOTS, FLAT } = await mod("components/land/kit/holo-spots.ts");
    const { LIVE_SHOT_FIT } = await mod("components/land/kit/live-shot-fit.ts");
    const HOLO_BOX = { width: 248, height: 362 };
    const card = read("components/land/kit/holo-player-card.tsx");
    assert.match(
      card,
      new RegExp(
        `HOLO_BOX: HoloCardBox = \\{ width: ${HOLO_BOX.width}, height: ${HOLO_BOX.height},`,
      ),
      "the holo card's box",
    );
    // the holo card scaled to the flat card's width keeps the flat card's height (within 1 px)
    const k = FLAT.width / HOLO_BOX.width;
    assert.ok(Math.abs(HOLO_BOX.height * k - FLAT.height) < 1, "same shape as the flat card");
    for (const [name, scene] of Object.entries(HOLO_SPOTS)) {
      const shot = await shotOf(name);
      const [top, right, bottom, left] = LIVE_SHOT_FIT[name]?.reach ?? [0, 0, 0, 0];
      for (const s of scene.spots) {
        const m = mul([1, 0, 0, 1, s.x, s.y], matrixOf(s.transform));
        for (const p of [
          [0, 0],
          [FLAT.width, 0],
          [0, FLAT.height],
          [FLAT.width, FLAT.height],
        ]) {
          const [x, y] = apply(m, p);
          assert.ok(x >= -left && x <= shot.viewW + right, `${name} card ${s.card}: x ${x}`);
          assert.ok(y >= -top && y <= shot.viewH + bottom, `${name} card ${s.card}: y ${y}`);
        }
      }
    }
  });

  it("shows Card Studio whole: its panel ends inside the band screen's reach", async () => {
    const { LIVE_SHOT_FIT } = await mod("components/land/kit/live-shot-fit.ts");
    const shot = await shotOf("tours-run/coach-card");
    // the panel: 880 px wide, scaled 0.78 at 40 px from the start
    assert.match(shot.html, /left:40px;top:56px;width:880px;transform:scale\(\.78\)/);
    const end = 40 + 880 * 0.78;
    assert.ok(end <= shot.viewW + LIVE_SHOT_FIT["tours-run/coach-card"].reach[1], `ends at ${end}`);
  });
});

describe("2 · Group A crops", () => {
  it("gives a tray's card the floating tier, which its panel has room for", () => {
    const [lift] = ruleWith(".br-crop").filter((r) => r.decls["box-shadow"]);
    assert.ok(lift, "a rule shadows the tray card");
    assert.equal(lift.decls["box-shadow"], "var(--overlay-shadow)");
    assert.ok(lift.selector.includes(".mod-tray"), "in a figure's tray");
    assert.ok(lift.selector.includes(".hx-card"), "the one floating-tier rule of section 1");
  });

  it("draws the Branches cards whole in the middle of their panels", async () => {
    const panel = ruleWith(".br-mini.ctr").find((r) => r.decls.padding);
    assert.equal(panel.decls["justify-content"], "center");
    assert.equal(panel.decls["align-items"], "center");
    const crop = ruleWith(".br-mini.ctr > .br-crop")[0];
    assert.equal(crop.decls.zoom, "var(--ld-card-fit, 1)");
    assert.equal(crop.decls["border-radius"], "14px !important", "four round corners");
    const fit = (prefix) => Number(ruleWith(`[data-shot^="${prefix}"]`)[0]?.decls["--ld-card-fit"]);
    const names = [
      ["modules/branches-settings-1", fit("modules/branches-settings-")],
      ["modules/branches-settings-2", fit("modules/branches-settings-")],
      ["modules/branches-settings-3", fit("modules/branches-settings-")],
      ["modules/branches-rollups-2", fit("modules/branches-rollups-")],
      ["modules/branches-rollups-3", fit("modules/branches-rollups-")],
    ];
    for (const [name, z] of names) {
      const { html, viewW, viewH } = await shotOf(name);
      const m = /class=\\?"br-crop[^"\\]*\\?"[^>]*?style=\\?"width: (\d+)px; height: (\d+)px/.exec(
        html,
      );
      assert.ok(m, `${name}: its card`);
      const [w, h] = [Number(m[1]) * z, Number(m[2]) * z];
      // the panel is the whole screen; 28 px round the card is the floating tier's reach
      assert.ok(w <= viewW - 2 * 24, `${name}: ${w} wide in ${viewW}`);
      assert.ok((viewH - h) / 2 >= 28, `${name}: ${(viewH - h) / 2} px above and below`);
    }
  });

  it("draws the Sites overview windows whole in the middle of their panels", async () => {
    const at = '[data-shot^="tours-grow/websites-overview-"]';
    const panel = ruleWith(`${at} :is(.axl, .axl.axb) .mw-fc`).find((r) => r.decls.display);
    assert.equal(panel.decls.display, "grid");
    assert.equal(panel.decls["place-items"], "center");
    const win = ruleWith(`${at} :is(.axl, .axl.axb) .mw-fc > .fr-browser`)[0];
    assert.equal(win.decls.position, "relative");
    assert.equal(win.decls.inset, "auto", "no longer hung from 28, 28");
    assert.equal(win.decls.zoom, "var(--ld-window-fit, 1)");
    assert.equal(win.decls["border-radius"], "12px !important", "four round corners");
    const z = Number(
      ruleWith(at).find((r) => r.decls["--ld-window-fit"])?.decls["--ld-window-fit"],
    );
    for (const n of [1, 2, 3]) {
      const name = `tours-grow/websites-overview-${n}`;
      const { html, viewW, viewH } = await shotOf(name);
      const m =
        /class="fr-browser lk-flush-r lk-flush-b"[^>]*style="width:(\d+)px">([\s\S]*?)<div class="fr-view" style="height:(\d+)px"/.exec(
          html,
        );
      assert.ok(m, `${name}: its window`);
      const bar = m[2].includes("fr-browser-bar") ? 36 : 0; // .fr-browser-bar is 36 px tall
      const [w, h] = [Number(m[1]) * z, (bar + Number(m[3])) * z];
      // the panel is the whole screen; 24 px at each side, 28 px (the floating tier's reach) below
      assert.ok(w <= viewW - 2 * 24, `${name}: ${w} wide in ${viewW}`);
      assert.ok((viewH - h) / 2 >= 28, `${name}: ${(viewH - h) / 2} px above and below`);
    }
  });

  it("moves the transfer drawer inside the staff stage", async () => {
    const { html, viewW, viewH } = await shotOf("modules/branches-staff");
    const at =
      /left:(\d+)px;top:(\d+)px">\s*<div class="br-crop" role="img" aria-label="Approving a staff transfer[^"]*" style="width: (\d+)px; height: (\d+)px/.exec(
        html.replace(/\\"/g, '"'),
      );
    assert.ok(at, "the drawer and its place");
    const [x, y, w, h] = at.slice(1).map(Number);
    const r = ruleWith('[data-shot="modules/branches-staff"]')[0];
    assert.match(r.selector, /\.br-over > :nth-child\(2\)$/);
    assert.equal(r.decls["transform-origin"], "0 0");
    const dx = parseFloat(r.decls.translate);
    const s = Number(r.decls.scale);
    const pad = 32; // the stage's padding (.br-stage)
    const end = pad + x + dx + w * s;
    const foot = pad + y + h * s;
    assert.ok(end <= viewW - 24, `ends ${viewW - end} px inside the end`);
    assert.ok(foot <= viewH - 28, `ends ${viewH - foot} px above the foot`);
    assert.ok(pad + x + dx >= pad, "still starts inside the stage");
  });

  it("lets the pricing screen fill its window: no edge, corner or drop of its own", async () => {
    const { html } = await shotOf("pricing/billing-usage");
    assert.match(html, /class="fr-browser fr-bare fr-tray lk-crop lk-flush-b"/);
    const r = ruleWith(".ld-browser > .ld-screen")[0];
    assert.match(r.selector, /:is\(\.fr-browser, \.fr-window\)\.fr-tray$/);
    assert.equal(r.decls["box-shadow"], "none");
    assert.equal(r.decls["border-radius"], "0");
  });

  it("names only screens that exist", () => {
    const index = read("lib/marketing/live-shots/index.ts");
    const shots = [...index.matchAll(/^\s*"([^"]+)":\s*\(\)\s*=>/gm)].map((m) => m[1]);
    const named = [
      ...read("styles/land/mockup-system.css").matchAll(/\[data-shot(\^?)="([^"]+)"\]/g),
    ];
    assert.ok(named.length >= 3);
    for (const [, prefix, name] of named)
      assert.ok(
        prefix ? shots.some((s) => s.startsWith(name)) : shots.includes(name),
        `${name} is a live shot`,
      );
  });
});
