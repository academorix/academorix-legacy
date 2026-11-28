/*
 * The landing round 7c of 28 Nov (CTO, ACA-2527, design map rule 8: no text under 11 px on a phone).
 * No browser: the rendered text is reasoned from the captured markup
 * (`lib/marketing/live-shots/generated/**`) and the live-shot styles, read with PostCSS.
 *
 * The screens exempt from the frame floor (kit/live-shot-fit `WHOLE`: the Branches roll-up cards,
 * the staff stage and every other screen that stands whole in its panel) shrank with their box at
 * every width, so at 390 px their smallest text fell to 7 to 9 px. Now:
 *
 * 1. On a phone each one keeps its phone floor (`phoneFloor`): computed per screen at 390 px, its
 *    smallest text renders at 11 px or more (fails under 11).
 * 2. Its box is a strip that scrolls sideways and snaps (styles/land/mockup-system.css section 6):
 *    the screen stays whole, never cut; the box reserves the floor's height, and takes the focus a
 *    scrolling region needs while the screen is wider than it. The inner fit zooms go back to 1.
 * 3. On a tablet or desktop it stands whole as in round 4: no floor, it shrinks with its box.
 *
 * Run: `node scripts/run-node-tests.mjs scripts/land-round7c.test.mjs`.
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

const { FRAME_FLOOR, PHONE_MAX_WIDTH, PHONE_TEXT_MIN, frameFloor, phoneFloor, LIVE_SHOT_FIT } =
  await mod("components/land/kit/live-shot-fit.ts");

/** The phone the check renders at, and its column: the page gutter is `--ld-gutter` (styles/land.css). */
const PHONE = 390;
function gutterAt(width) {
  const m = /--ld-gutter:\s*clamp\((\d+)px,\s*([\d.]+)vw,\s*(\d+)px\)/.exec(
    read("styles/land.css"),
  );
  assert.ok(m, "the page gutter is a clamp");
  const [lo, vw, hi] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return Math.max(lo, Math.min((vw / 100) * width, hi));
}
const COLUMN = PHONE - 2 * gutterAt(PHONE);

/** Every px font size of the live-shot styles, by selector. */
const SIZES = [];
for (const file of [
  "styles/land/live-shots.css",
  "styles/land/live-shots-box.css",
  "styles/land/frame-content.css",
]) {
  parse(read(file)).walkDecls("font-size", (d) => {
    const m = /^([\d.]+)px/.exec(d.value);
    if (!m || Number(m[1]) === 0 || d.parent.type !== "rule") return;
    for (const sel of d.parent.selectors) SIZES.push({ sel, px: Number(m[1]) });
  });
}

/**
 * A screen's smallest text at board size, in px: the smallest size of any rule whose classes and tags
 * are all in the screen's markup (the structure is not matched, so this can only find a size smaller
 * than the one drawn, never a larger one), times the frame's own zoom (`--fr-k`, the smallest).
 */
function smallestText(shot) {
  const html = shot.html;
  const classes = new Set(
    [...html.matchAll(/class="([^"]*)"/g)]
      .flatMap((m) => m[1].split(/\s+/))
      .concat((shot.rootClass ?? "").split(/\s+/), ["axl", "light", "dark"]),
  );
  const tags = new Set([...html.matchAll(/<([a-z][a-z0-9]*)/g)].map((m) => m[1]));
  let min = Infinity;
  for (const { sel, px } of SIZES) {
    if (/:(hover|focus|active|focus-visible)|::/.test(sel)) continue;
    const plain = sel.replace(/:(where|is|not|has)\([^)]*\)/g, "");
    const cls = [...plain.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    const tg = [...plain.matchAll(/(?:^|[\s>+~(])([a-z][a-z0-9]*)/g)]
      .map((m) => m[1])
      .filter((t) => t !== "html" && t !== "body");
    if (cls.length + tg.length === 0) continue;
    if (cls.every((c) => classes.has(c)) && tg.every((t) => tags.has(t))) min = Math.min(min, px);
  }
  const zooms = [...html.matchAll(/--fr-k:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  return min * (zooms.length ? Math.min(...zooms) : 1);
}

/** Every live screen exempt from the frame floor, with its markup and its box width. */
const index = read("lib/marketing/live-shots/index.ts");
const NAMES = [...index.matchAll(/^\s*"([^"]+)":\s*\(\)\s*=>/gm)].map((m) => m[1]);
const WHOLE = [];
for (const name of NAMES.filter((n) => frameFloor(n) === undefined)) {
  const shot = (await mod(`lib/marketing/live-shots/generated/${name}.ts`)).default;
  const [, right, , left] = LIVE_SHOT_FIT[name]?.reach ?? [0, 0, 0, 0];
  WHOLE.push({ name, shot, boxW: shot.viewW + left + right, text: smallestText(shot) });
}

/** The CSS rules of a stylesheet with the at-rules around them. */
function rulesOf(file) {
  const out = [];
  parse(read(file)).walkRules((r) => {
    const decls = {};
    r.walkDecls((d) => {
      if (d.parent === r) decls[d.prop] = d.value;
    });
    const at = [];
    for (let p = r.parent; p && p.type !== "root"; p = p.parent)
      if (p.type === "atrule") at.unshift(`@${p.name} ${p.params}`);
    out.push({ selector: r.selector.replace(/\s+/g, " "), decls, at });
  });
  return out;
}
const PHONE_MEDIA = `@media (max-width: ${PHONE_MAX_WIDTH}px)`;

describe("1 · every exempt frame renders its smallest text at 11 px or more at 390 px", () => {
  it("finds the exempt frames, the Branches roll-ups and staff stage among them", () => {
    assert.ok(WHOLE.length >= 20, `${WHOLE.length} exempt frames`);
    for (const name of [
      "modules/branches-rollups-2",
      "modules/branches-rollups-3",
      "modules/branches-staff",
    ])
      assert.ok(
        WHOLE.some((w) => w.name === name),
        `${name} is exempt`,
      );
    for (const { name, text } of WHOLE) assert.ok(Number.isFinite(text), `${name}: its text found`);
  });

  it("before the phone floor the roll-ups and the staff stage fell under 11 px", () => {
    // the desktop fit zooms of section 5: the Branches card 0.86, the staff drawer 0.8
    const desk = { "modules/branches-rollups-2": 0.86, "modules/branches-rollups-3": 0.86 };
    for (const name of [
      "modules/branches-rollups-2",
      "modules/branches-rollups-3",
      "modules/branches-staff",
    ]) {
      const { boxW, text } = WHOLE.find((w) => w.name === name);
      const px = text * (desk[name] ?? 1) * Math.min(1, COLUMN / boxW);
      assert.ok(px < PHONE_TEXT_MIN, `${name}: ${px.toFixed(1)} px when it only shrank`);
    }
  });

  it("with its phone floor, each one renders at 11 px or more (computed per frame at 390 px)", () => {
    assert.equal(PHONE_TEXT_MIN, 11);
    assert.equal(COLUMN, 350, "390 px less a 20 px gutter each side");
    for (const { name, boxW, text } of WHOLE) {
      const floor = phoneFloor(name);
      assert.ok(floor !== undefined, `${name}: a phone floor`);
      const scale = Math.max(COLUMN / boxW, floor);
      const px = text * scale;
      assert.ok(
        px >= PHONE_TEXT_MIN,
        `${name}: smallest text ${px.toFixed(2)} px at ${PHONE} px (board ${text} px, scale ${scale.toFixed(3)})`,
      );
    }
  });

  it("a cropped frame takes no phone floor: the frame floor already holds it", () => {
    for (const name of NAMES.filter((n) => frameFloor(n) !== undefined))
      assert.equal(phoneFloor(name), undefined, name);
    assert.ok(12 * FRAME_FLOOR >= PHONE_TEXT_MIN, "the frame floor keeps 12 px text at 11 px");
  });
});

describe("2 · on a phone the box is a strip that scrolls and snaps, the screen whole", () => {
  const css = rulesOf("styles/land/mockup-system.css");
  const at = (selector) =>
    css.find((r) => r.selector === selector && r.at.includes(PHONE_MEDIA))?.decls;

  it("scrolls sideways with snap points, reserving the floor's height", () => {
    const box = at("[data-ld-frame][data-phone-floor]");
    assert.ok(box, "the phone rule");
    assert.equal(box["overflow-x"], "auto");
    assert.equal(box["overflow-y"], "clip");
    assert.equal(box["scroll-snap-type"], "inline proximity");
    assert.equal(box["overscroll-behavior-inline"], "contain");
    assert.equal(box["min-height"], "calc(var(--ld-box-h) * var(--fit-phone-min, 1))");
    assert.equal(at("[data-ld-frame][data-phone-floor] > .axl")["scroll-snap-align"], "start");
    assert.equal(
      at("[data-ld-frame][data-phone-floor] :is(.axl, .axl.axb) :is(.br-crop, .fr-browser)")[
        "scroll-snap-align"
      ],
      "center",
      "the card snaps to the middle",
    );
    const ring = at("[data-ld-frame][data-phone-floor]:focus-visible");
    assert.equal(ring.outline, "2px solid var(--focus)", "a visible focus ring on the strip");
  });

  it("draws the card at its board size there: the inner fit zooms go back to 1", () => {
    const reset = at("[data-ld-frame][data-phone-floor][data-shot]");
    assert.equal(reset["--ld-card-fit"], "1");
    assert.equal(reset["--ld-window-fit"], "1");
    const drawer = at(
      '[data-ld-frame][data-phone-floor][data-shot="modules/branches-staff"] :is(.axl, .axl.axb) .br-over > :nth-child(2)',
    );
    assert.equal(drawer.scale, "1", "the transfer drawer at its board size");
  });

  it("the first paint takes the phone floor on a phone only, as the script does", () => {
    const fit = rulesOf("styles/land/fit.css").filter(
      (r) => r.selector === '[data-fit="w"]:not([data-fit-ready])',
    );
    const phone = fit.find((r) => r.at.includes(PHONE_MEDIA));
    assert.ok(phone, "a phone first paint");
    assert.match(phone.decls["--shot-scale"], /var\(--fit-phone-min, 0\)/);
    const wide = fit.find((r) => !r.at.some((a) => a.startsWith("@media")));
    assert.doesNotMatch(wide.decls["--shot-scale"], /fit-phone-min/, "no phone floor when wide");
    const scale = read("components/land/kit/fit-scale.tsx");
    assert.match(scale, new RegExp(`PHONE_QUERY = "\\(max-width: ${PHONE_MAX_WIDTH}px\\)"`));
    assert.match(
      scale,
      /if \(phone && rule\.phoneMin !== undefined\) s = Math\.max\(s, rule\.phoneMin\);/,
    );
    assert.match(scale, /"--fit-phone-min": String\(first\.phoneMin\)/);
    // a strip that scrolls takes the focus a scrolling region needs, and gives it back when it fits
    assert.match(
      scale,
      /if \(wider\) el\.setAttribute\("tabindex", "0"\);\n\s+else el\.removeAttribute\("tabindex"\);/,
    );
    assert.match(scale, /media\?\.addEventListener\("change", onMedia\)/);
  });

  it("every exempt frame is drawn with its phone floor and the strip's marks", () => {
    const shot = read("components/land/kit/live-shot.tsx");
    assert.match(shot, /const phone = floor === undefined \? phoneFloor : undefined;/);
    assert.match(shot, /\? \{ w: boxW, phoneMin: phone \}/);
    assert.match(shot, /"--ld-box-h": `\$\{boxH\}px`/);
    assert.match(shot, /data-phone-floor=\{phone === undefined \? undefined : ""\}/);
    const parts = read("components/land/sections/modules/parts.tsx");
    assert.match(parts, /phoneFloor=\{cropped \? phoneFloor\(live\) : undefined\}/);
    assert.match(parts, /floor=\{cropped \? frameFloor\(live\) : undefined\}/);
  });
});

describe("3 · on a tablet or desktop the exempt frames stand whole, as round 4", () => {
  it("no frame floor, and the phone floor holds below 768 px only", () => {
    for (const { name } of WHOLE) assert.equal(frameFloor(name), undefined, name);
    assert.equal(PHONE_MAX_WIDTH, 767);
    const css = rulesOf("styles/land/mockup-system.css");
    for (const r of css.filter((x) => x.selector.includes("[data-phone-floor]")))
      assert.ok(r.at.includes(PHONE_MEDIA), `${r.selector}: a phone rule only`);
    // the desktop fit zooms of round 4 stay (section 5)
    const card = css.find(
      (r) => r.selector === '[data-ld-frame][data-shot^="modules/branches-rollups-"]',
    );
    assert.equal(card.decls["--ld-card-fit"], "0.86");
    assert.deepEqual(card.at, [], "whole on desktop at round 4's fit");
  });

  it("the comments say what the code does", () => {
    const fit = read("components/land/kit/live-shot-fit.ts");
    assert.doesNotMatch(
      fit,
      /on a phone too/,
      "the frame floor no longer claims the exempt screens",
    );
    assert.match(
      fit,
      /Screens that stand whole \(`WHOLE` below\) take no floor on a tablet or desktop/,
    );
    const shot = read("components/land/kit/live-shot.tsx");
    assert.match(shot, /A screen takes one of the two, never both\./);
  });
});
