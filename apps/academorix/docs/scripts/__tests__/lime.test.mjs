// `pnpm --filter @academorix/docs test`: the lime budget of Help Centre style v2 (ACA-2680, owner
// approved 29 Nov 2026; lime means go, on or chosen, under 3 % of an article view).
//   - what counts as lime: the chosen tint and the solid key; never the ground, the `mark` green or
//     the dark theme's olive
//   - the measure reads 8-bit PNGs of every colour type and filter, and refuses what it can't read
//   - the article views the site check opens, and the check's exit codes on pictures
//   - the stylesheet: a lime fill only on a key, a current, chosen or on state, a hover or a
//     progress line; tiles, chips and the video's play disc stay neutral
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

import {
  LIME_BUDGET,
  decodePng,
  isLime,
  limeCaptureName,
  limeShare,
  limeViews,
} from "../../src/functions/lime-share.mjs";
import { cssRules, helpCss } from "../css-rules.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "../..");

const PAPER = [250, 250, 247];
const TINT = [221, 250, 193];
const KEY = [181, 255, 86];

function chunk(kind, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(kind, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(kind, "latin1"), body])), 0);
  return Buffer.concat([head, body, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * A PNG of `width` x `height` whose pixel colour comes from `at(x, y)` ([r, g, b]), written with
 * the colour type and the row filter given, so the decoder's every path is exercised.
 */
function png(width, height, at, { type = 2, filter = 0, depth = 8, interlace = 0 } = {}) {
  const channels = { 0: 1, 2: 3, 3: 1, 6: 4 }[type];
  const colours = [];
  const sample = (x, y) => {
    const [r, g, b] = at(x, y);
    if (type === 0) return [r];
    if (type === 6) return [r, g, b, 255];
    if (type === 3) {
      let i = colours.findIndex((c) => c[0] === r && c[1] === g && c[2] === b);
      if (i < 0) i = colours.push([r, g, b]) - 1;
      return [i];
    }
    return [r, g, b];
  };
  const stride = width * channels;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) row.push(...sample(x, y));
    rows.push(row);
  }
  const raw = Buffer.alloc(height * (stride + 1));
  rows.forEach((row, y) => {
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels] : 0;
      const b = y > 0 ? rows[y - 1][x] : 0;
      const c = x >= channels && y > 0 ? rows[y - 1][x - channels] : 0;
      const predictor = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
      raw[y * (stride + 1) + 1 + x] = (row[x] - predictor + 256) & 255;
    }
  });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = type;
  ihdr[12] = interlace;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    ...(type === 3 ? [chunk("PLTE", Buffer.from(colours.flat()))] : []),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A 100 x 100 Paper picture with a `w` x `h` block of `colour` at the top start corner. */
const block = (w, h, colour, options) =>
  png(100, 100, (x, y) => (x < w && y < h ? colour : PAPER), options);

test("lime is the chosen tint and the solid key, never the ground, mark green or olive", () => {
  assert.ok(isLime(...TINT), "the chosen tint");
  assert.ok(isLime(...KEY), "the solid key");
  assert.ok(!isLime(...PAPER), "the Paper ground");
  assert.ok(!isLime(255, 255, 255), "white");
  assert.ok(!isLime(63, 99, 22), "the dark mark green (value under 0.80)");
  assert.ok(!isLime(60, 75, 40), "the dark theme's olive tint");
  assert.ok(!isLime(240, 180, 60), "amber (hue 40)");
  assert.ok(!isLime(90, 220, 200), "teal (hue 172)");
  assert.ok(!isLime(36, 37, 34), "Night");
});

test("the share is read on every second pixel, the same for every filter and colour type", () => {
  // A 20 x 10 block on 100 x 100: 10 x 5 of the 50 x 50 pixels read, 2 %.
  for (const filter of [0, 1, 2, 3, 4]) {
    for (const type of [2, 3, 6]) {
      assert.equal(
        limeShare(block(20, 10, TINT, { type, filter })),
        2,
        `filter ${filter} type ${type}`,
      );
    }
  }
  assert.equal(limeShare(block(20, 10, TINT), 1), 2);
  assert.equal(limeShare(block(100, 100, PAPER)), 0);
  assert.equal(limeShare(block(50, 100, KEY)), 50);
  // A grey picture holds no lime, whatever its levels.
  assert.equal(limeShare(block(20, 10, [230, 230, 230], { type: 0 })), 0);
  const decoded = decodePng(block(3, 3, TINT, { filter: 4 }));
  assert.deepEqual([decoded.width, decoded.height, decoded.channels], [100, 100, 3]);
  assert.deepEqual([...decoded.samples.subarray(0, 3)], TINT);
});

test("what the measure can't read is refused with a sentence", () => {
  assert.throws(() => limeShare(Buffer.from("not a picture")), /not a PNG/);
  assert.throws(() => limeShare(block(2, 2, TINT, { depth: 16 })), /only 8-bit/);
  assert.throws(() => limeShare(block(2, 2, TINT, { interlace: 1 })), /interlaced/);
});

test("the article views: English in light and dark, translations in light, no home", () => {
  const views = limeViews([
    "index.mdx",
    "academorix/index.mdx",
    "academorix/schedule/sessions.mdx",
    "academorix/schedule/sessions.ar.mdx",
    "academorix/schedule/meta.json",
  ]);
  assert.deepEqual(views, [
    { path: "/en/academorix", lang: "en", mode: "light" },
    { path: "/en/academorix", lang: "en", mode: "dark" },
    { path: "/ar/academorix/schedule/sessions", lang: "ar", mode: "light" },
    { path: "/en/academorix/schedule/sessions", lang: "en", mode: "light" },
    { path: "/en/academorix/schedule/sessions", lang: "en", mode: "dark" },
  ]);
  assert.equal(limeCaptureName(views[1]), "en-dark-academorix.png");
});

test("the check: one line per picture, exit 1 over the budget, 2 with nothing to measure", () => {
  const dir = mkdtempSync(join(tmpdir(), "lime-check-"));
  try {
    writeFileSync(join(dir, "calm.png"), block(20, 10, TINT));
    const run = (...a) =>
      spawnSync(process.execPath, [join(app, "scripts/lime-check.mjs"), ...a], {
        encoding: "utf8",
      });
    const calm = run(join(dir, "calm.png"));
    assert.equal(calm.status, 0, calm.stderr);
    assert.match(calm.stdout, /^ok +2\.00 % /m);
    writeFileSync(join(dir, "loud.png"), block(40, 50, TINT));
    const both = run(dir);
    assert.equal(both.status, 1);
    assert.match(both.stdout, /^OVER +20\.00 % .*loud\.png$/m);
    assert.match(both.stdout, new RegExp(`1 over the ${LIME_BUDGET} % budget`));
    assert.equal(run().status, 2);
    // The plan lists the views without a browser.
    const plan = run("--plan", "academorix/schedule");
    assert.equal(plan.status, 0, plan.stderr);
    assert.match(plan.stdout, /en\/dark {2}\/en\/academorix\/schedule\//);
    assert.match(plan.stdout, /ar\/light {2}\/ar\/academorix\/schedule\//);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the stylesheet: lime fills only keys, current, chosen or on states, hovers and progress", () => {
  const css = helpCss();
  // The page's lime keys and the role path's current step (solid lime means go).
  const keys = [
    /(^| )\.help-cta$/,
    /(^| )\.help-fb-send$/,
    /(^| )\.help-pstep\[data-state="now"\] \.help-pstep-n$/,
  ];
  // Thin progress lines and the slanted ticks and bars, drawn in `mark` (lime in dark).
  const lines = /help-track|help-bars|help-prog|help-tick|toc-popover-trigger/;
  // A tint shows a state: current, chosen, on, or under the pointer.
  const state =
    /\[data-active|\[aria-selected="true"\]|\[aria-pressed="true"\]|\[aria-current|\[data-tone="on"\]|:hover/;
  const bad = [];
  for (const { selector, decls } of cssRules(css)) {
    for (const prop of ["background", "background-color", "fill"]) {
      const value = decls.get(prop);
      if (!value || !/var\(--(accent|volt|accent-soft|mark)\)/.test(value)) continue;
      const solid = /^var\(--(accent|volt)\)$/.test(value);
      const ok =
        lines.test(selector) || (solid ? keys.some((k) => k.test(selector)) : state.test(selector));
      if (!ok) bad.push(`${selector} { ${prop}: ${value} }`);
    }
  }
  assert.deepEqual(bad, [], "a lime fill outside the budget");
  // The parts v2 drew neutral stay neutral.
  for (const name of [".help-pic", ".help-tile-pic", ".help-chip", ".help-video-play"]) {
    const rule = cssRules(css).find((r) => r.selector === name && r.decls.has("background"));
    assert.ok(rule, `${name} is styled`);
    assert.equal(rule.decls.get("background"), "var(--surface)", `${name} sits on the surface`);
    assert.match(rule.decls.get("box-shadow") ?? "", /var\(--border\)/, `${name} has one edge`);
  }
});
