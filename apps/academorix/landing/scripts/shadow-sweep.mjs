#!/usr/bin/env node
/**
 * Shadow sweep (owner review 16 Nov, W2: "shadows and edges never cut").
 *
 * For every English route in `scripts/route-urls.baseline.txt` (opengraph, api, well-known and the
 * other locales skipped), at 1440 and 390 px with reduced motion (everything settled), finds each
 * element that paints an outer `box-shadow` and checks that the shadow's outer box (the element's
 * border box moved by the offset and grown by spread + half the blur, where a shadow still shows) lies inside the visible area of every
 * ancestor that clips (overflow hidden / clip / auto / scroll, `clip-path`, `contain: paint`) and
 * inside the page width. An element that itself sticks out of a scroller (a sideways row) is not a
 * finding: only a shadow that is cut while its element is whole is.
 *
 *   mise exec -- node apps/academorix/landing/scripts/shadow-sweep.mjs [--base http://localhost:3178]
 *       [--route /product/schedule ...] [--widths 1440,390] [--min 3] [--json out.json]
 *
 * Run from the repository root against a running dev or preview server. Frames drawn live (`.axl`)
 * are the design canvas's own markup: the clips inside a screen are not swept, but the screen's own root
 * clips like any ancestor, unless its content continues past its box (a crop on purpose: not a cut); a
 * screen root left open that lets content out is reported as a spill. A crashed browser is relaunched and a failed route retried once, then listed
 * as unswept. A clipping box that paints its own edge (a different fill, an image, a border) is the edge of an
 * object, not a cut. The last line counts swept / unswept / findings. Exit 1 when anything is found or unswept.
 * Needs the Playwright browsers the e2e tests use.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WEB, "../../..");
const require = createRequire(join(REPO, "apps/academorix/journeys/package.json"));
const { chromium } = require("@playwright/test");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const all = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));

const BASE = opt("base", "http://localhost:3178");
const WIDTHS = opt("widths", "1440,390").split(",").map(Number);
const MIN = Number(opt("min", "3"));
const given = all("route");
const routes = given.length
  ? given
  : readFileSync(join(WEB, "scripts/route-urls.baseline.txt"), "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.startsWith("/") &&
          !/opengraph|\/api|well-known|sitemap|robots|manifest|\.(txt|xml|json)$/.test(l) &&
          !/^\/(ar|ru)(\/|$)/.test(l),
      );

/**
 * Cuts that are drawn on purpose, each with its reason. A finding that matches is listed under
 * "allowed" with its reason and does not fail the sweep. Keep it short: fix a cut by giving the
 * clipping box `--ld-shadow-safe`, never by removing the shadow.
 */
const ALLOW = [
  {
    // a phone stage's cards and the phone body leave the screen's box on purpose
    match: (f) => f.side === "spill" && /\.ld-phone\b/.test(f.el),
    reason:
      "hero phone stage: the phone body and its floating cards leave the screen's box on purpose; the frame is open by the safe space and the hero's own foot crops the stage",
  },
  {
    // a grow hero's window runs to the page's right edge (its scene bleeds by the gutter on purpose)
    match: (f) =>
      f.by === "viewport" && f.side === "end" && f.px <= 8 && /\blh-(win|card)\b/.test(f.el),
    reason:
      "hero window bleeds against the viewport edge on purpose: the last 6 px of its faint shadow tail ends at the page edge",
  },
  {
    // a phone cropped in a figure on a phone-width page stands 12 px from the page edge: its shadow tail ends there
    match: (f) =>
      f.side === "end" && f.px <= 4 && f.by.startsWith("section#") && /\bfr-iphone\b/.test(f.el),
    reason:
      "phone crop at phone width ends against the page's edge: 4 px of faint shadow tail past the viewport, the section is the page's width",
  },
];

/** Runs in the page: the findings of one document. */
function sweep(min) {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const label = (el) => {
    const bits = [el.tagName.toLowerCase()];
    if (el.id) bits.push(`#${el.id}`);
    const cls = [...el.classList].slice(0, 3);
    if (cls.length) bits.push(`.${cls.join(".")}`);
    // a screen (and its frame) is named by its shot ("<area>/<name>", set by LiveShot)
    const shot = el.matches(".axl")
      ? el.parentElement?.getAttribute("data-shot")
      : el.getAttribute("data-shot");
    if (shot) bits.push(`[${shot}]`);
    return bits.join("");
  };
  // "0px 10px 28px -20px rgba(…), inset …": split on top-level commas, drop inset layers.
  const layers = (value) => {
    const parts = [];
    let depth = 0;
    let cur = "";
    for (const ch of value) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur);
        cur = "";
      } else cur += ch;
    }
    parts.push(cur);
    return parts
      .filter((p) => !/\binset\b/.test(p))
      .map((p) => {
        const nums = [
          ...p
            .replace(/(?:rgba?|color|oklab|oklch|lab|lch|hsla?)\([^)]*\)/g, "")
            .matchAll(/-?[\d.]+px/g),
        ].map((m) => parseFloat(m[0]));
        const [x = 0, y = 0, blur = 0, spread = 0] = nums;
        const alpha = /\/\s*([\d.]+)\s*\)/.exec(p)?.[1] ?? /rgba\([^)]*,\s*([\d.]+)\)/.exec(p)?.[1];
        return { x, y, blur, spread, alpha: alpha === undefined ? 1 : parseFloat(alpha) };
      })
      .filter((l) => l.alpha > 0.02 && (l.blur > 0 || l.spread > 0 || l.x || l.y));
  };
  // An inset hairline ring ("inset 0 0 0 1px <colour>") is a box drawing its own edge (a card or a
  // stage): what it holds stops at that line like inside any card.
  const insetRing = (value) => {
    let depth = 0;
    let cur = "";
    const parts = [];
    for (const ch of value) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur);
        cur = "";
      } else cur += ch;
    }
    parts.push(cur);
    return parts.some((p) => {
      if (!/\binset\b/.test(p)) return false;
      const nums = [
        ...p
          .replace(/(?:rgba?|color|oklab|oklch|lab|lch|hsla?)\([^)]*\)/g, "")
          .matchAll(/-?[\d.]+px/g),
      ].map((m) => parseFloat(m[0]));
      const [x = 0, y = 0, blur = 0, spread = 0] = nums;
      const alpha = /\/\s*([\d.]+)\s*\)/.exec(p)?.[1] ?? /rgba\([^)]*,\s*([\d.]+)\)/.exec(p)?.[1];
      return (
        x === 0 &&
        y === 0 &&
        blur === 0 &&
        spread >= 1 &&
        (alpha === undefined || parseFloat(alpha) > 0.05)
      );
    });
  };
  const clips = (cs) =>
    cs.overflowX !== "visible" ||
    cs.overflowY !== "visible" ||
    (cs.clipPath && cs.clipPath !== "none") ||
    /paint|strict|content/.test(cs.contain || "");
  // Does what a clipping box holds continue past one of its edges (a table cut mid-row, a window
  // that runs on)? Then that edge is a crop, drawn on purpose, and a shadow that ends there is part of
  // the crop. If nothing crosses the edge the clip cuts nothing but shadows. Each descendant is
  // measured as far as the clips between it and the box let it show.
  const cropMemo = new WeakMap();
  const cropSides = (box, area) => {
    if (cropMemo.has(box)) return cropMemo.get(box);
    const scale = box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth : 1;
    const tol = 3 * (scale || 1);
    const sides = { l: false, r: false, t: false, b: false };
    for (const e of box.querySelectorAll("*")) {
      if (e.closest("svg") && e.tagName.toLowerCase() !== "svg") continue;
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const q = e.getBoundingClientRect();
      if (q.width < 3 || q.height < 3) continue;
      let v = { l: q.left, r: q.right, t: q.top, b: q.bottom };
      for (let a = e.parentElement; a && a !== box; a = a.parentElement) {
        if (!clips(getComputedStyle(a))) continue;
        const ar = a.getBoundingClientRect();
        v = {
          l: Math.max(v.l, ar.left),
          r: Math.min(v.r, ar.right),
          t: Math.max(v.t, ar.top),
          b: Math.min(v.b, ar.bottom),
        };
      }
      if (v.r - v.l < 3 || v.b - v.t < 3) continue;
      if (area.l - v.l > tol) sides.l = true;
      if (v.r - area.r > tol) sides.r = true;
      if (area.t - v.t > tol) sides.t = true;
      if (v.b - area.b > tol) sides.b = true;
    }
    cropMemo.set(box, sides);
    return sides;
  };
  const leaves = (ax) => {
    const r = ax.getBoundingClientRect();
    const c = cropSides(ax, { l: r.left, r: r.right, t: r.top, b: r.bottom });
    return c.l || c.r || c.t || c.b ? 1 : 0;
  };
  // A clipping box that paints its own edge (a fill that differs from the ground behind it, an image
  // or gradient, a border) is an object's edge: what is inside stops there like inside any card, so
  // it is not a cut. Only an invisible clip (the same ground on both sides) cuts a shadow.
  const px = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (css) => {
    px.canvas.width = px.canvas.height = 1;
    px.clearRect(0, 0, 1, 1);
    px.fillStyle = "#000";
    px.fillStyle = css;
    px.fillRect(0, 0, 1, 1);
    const d = px.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const ground = (node) => {
    const chain = [];
    for (let n = node; n; n = n.parentElement) chain.unshift(n);
    let acc = [255, 255, 255];
    for (const n of chain) {
      const c = getComputedStyle(n).backgroundColor;
      if (!c || c === "rgba(0, 0, 0, 0)" || c === "transparent") continue;
      const [r, g, b, a] = rgba(c);
      acc = [r * a + acc[0] * (1 - a), g * a + acc[1] * (1 - a), b * a + acc[2] * (1 - a)];
    }
    return acc;
  };
  const edgeMemo = new WeakMap();
  const paintsEdge = (p) => {
    if (edgeMemo.has(p)) return edgeMemo.get(p);
    const cs = getComputedStyle(p);
    let edge = false;
    if (cs.backgroundImage !== "none" || insetRing(cs.boxShadow)) edge = true;
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      if (
        parseFloat(cs[`border${side}Width`]) >= 1 &&
        cs[`border${side}Style`] !== "none" &&
        rgba(cs[`border${side}Color`])[3] > 0.05
      )
        edge = true;
    }
    if (!edge) {
      const a = ground(p);
      const b = ground(p.parentElement);
      edge = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) >= 8;
    }
    edgeMemo.set(p, edge);
    return edge;
  };
  // a screen whose root does not clip but whose content leaves its box would show it: a spill
  for (const ax of document.body.querySelectorAll(".axl")) {
    const acs = getComputedStyle(ax);
    const r = ax.getBoundingClientRect();
    if (r.width < 4 || clips(acs) || acs.display === "none") continue;
    const n = leaves(ax);
    if (n)
      out.push({
        el: label(ax),
        by: `${n} part(s) leave the open screen`,
        px: 0,
        side: "spill",
        w: Math.round(r.width),
        h: Math.round(r.height),
        at: [Math.round(r.left + scrollX), Math.round(r.top + scrollY)],
      });
  }
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest("svg")) continue;
    const cs = getComputedStyle(el);
    if (cs.boxShadow === "none" || cs.display === "none" || cs.visibility === "hidden") continue;
    const box = el.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) continue;
    const shadows = layers(cs.boxShadow);
    if (!shadows.length) continue;
    // inside a live frame the screen is scaled: its shadows scale with it, and only the clips
    // outside the screen count (the canvas's own panels clip what they clip by design)
    const screen = el.closest(".axl");
    const scale = screen && el.offsetWidth ? box.width / el.offsetWidth : 1;
    // the union of the shadow layers' outer boxes
    const ext = { l: 0, r: 0, t: 0, b: 0 };
    for (const s of shadows) {
      // a blur of B px fades out over about B px, mostly inside the first half: that half is what the eye sees
      const grow = (s.spread + s.blur * 0.5) * scale;
      ext.l = Math.max(ext.l, grow - s.x * scale);
      ext.r = Math.max(ext.r, grow + s.x * scale);
      ext.t = Math.max(ext.t, grow - s.y * scale);
      ext.b = Math.max(ext.b, grow + s.y * scale);
    }
    const sh = {
      l: box.left - ext.l,
      r: box.right + ext.r,
      t: box.top - ext.t,
      b: box.bottom + ext.b,
    };
    // an edge the kit draws flush on purpose (`lk-flush-b|r|l|t`, `lk-anchor-*`: cut straight, no
    // shadow there) and a bar that spans the whole page (a fixed bar's shadow ends at the page edge)
    const flush = {
      l: el.matches(".lk-flush-l, .lk-anchor-start"),
      r: el.matches(".lk-flush-r, .lk-anchor-end"),
      t: el.matches(".lk-flush-t"),
      b: el.matches(".lk-flush-b, .lk-anchor-body, .lk-anchor-end, .lk-anchor-start"),
    };
    const fullBleed = box.width >= vw - 1;
    let hit = null;
    // the tightest visible edge (a clipping box that paints its own edge) met so far, per side: a clip
    // further out than that edge hides behind it
    const seen = { l: -1e9, r: 1e9, t: -1e9, b: 1e9 };
    const check = (who, area, crop = { l: false, r: false, t: false, b: false }) => {
      // whole element inside the clip box, shadow not
      const whole =
        box.left >= area.l - 1 &&
        box.right <= area.r + 1 &&
        box.top >= area.t - 1 &&
        box.bottom <= area.b + 1;
      if (!whole) return;
      const cut = { l: area.l - sh.l, r: sh.r - area.r, t: area.t - sh.t, b: sh.b - area.b };
      for (const side of ["l", "r", "t", "b"]) if (flush[side]) cut[side] = 0;
      // an element whose own edge is the clip's edge is drawn flush there: its shadow was never meant to show
      if (Math.abs(box.left - area.l) <= 1.5) cut.l = 0;
      if (Math.abs(box.right - area.r) <= 1.5) cut.r = 0;
      if (Math.abs(box.top - area.t) <= 1.5) cut.t = 0;
      if (Math.abs(box.bottom - area.b) <= 1.5) cut.b = 0;
      for (const side of ["l", "r", "t", "b"]) if (crop[side]) cut[side] = 0;
      if (seen.l >= area.l - 1) cut.l = 0;
      if (seen.r <= area.r + 1) cut.r = 0;
      if (seen.t >= area.t - 1) cut.t = 0;
      if (seen.b <= area.b + 1) cut.b = 0;
      if (fullBleed) cut.l = cut.r = 0;
      const worst = Math.max(cut.l, cut.r, cut.t, cut.b);
      if (worst >= min && (!hit || worst > hit.px)) {
        const side = ["l", "r", "t", "b"].find((k) => cut[k] === worst);
        hit = {
          by: who,
          px: Math.round(worst),
          side: { l: "start", r: "end", t: "top", b: "bottom" }[side],
        };
      }
    };
    for (let p = el.parentElement; p; p = p.parentElement) {
      const pcs = getComputedStyle(p);
      if (p === document.documentElement) break;
      // clips inside a generated screen are the canvas's own panels (not swept); the screen's root
      // itself (`.axl`) is a clipping ancestor like any other
      if (screen && screen !== p && screen.contains(p)) continue;
      if (!clips(pcs)) continue;
      // a screen root whose content continues past its box is a crop on purpose
      if (p === screen && leaves(screen)) continue;
      const r = p.getBoundingClientRect();
      const bl = parseFloat(pcs.borderLeftWidth);
      const br = parseFloat(pcs.borderRightWidth);
      const bt = parseFloat(pcs.borderTopWidth);
      const bb = parseFloat(pcs.borderBottomWidth);
      let area = { l: r.left + bl, r: r.right - br, t: r.top + bt, b: r.bottom - bb };
      // an overflow-clip-margin lets the shadow out by that much
      const margin = parseFloat(pcs.overflowClipMargin) || 0;
      if (pcs.overflowX === "clip" || pcs.overflowY === "clip") {
        area = { l: area.l - margin, r: area.r + margin, t: area.t - margin, b: area.b + margin };
      }
      // `clip-path: inset(t r b l)` moves the clip edge (a negative inset opens it: the kit's
      // shadow room, `--ld-shadow-safe`)
      const ins = /^inset\(([^)]*)\)/.exec(pcs.clipPath || "");
      if (ins) {
        const v = ins[1].split(/\s+/).map(parseFloat);
        const [t, rr = t, bo = t, le = rr] = v;
        area = { l: area.l + le, r: area.r - rr, t: area.t + t, b: area.b - bo };
      }
      // only the axes that clip: a hidden x with a visible y does not cut the top or bottom
      if (pcs.overflowY === "visible" && !(pcs.clipPath && pcs.clipPath !== "none")) {
        area.t = -1e9;
        area.b = 1e9;
      }
      if (pcs.overflowX === "visible" && !(pcs.clipPath && pcs.clipPath !== "none")) {
        area.l = -1e9;
        area.r = 1e9;
      }
      // a bar or panel that spans the whole clip box on an axis is drawn flush there on purpose
      const spansX = box.left <= area.l + 1 && box.right >= area.r - 1;
      const spansY = box.top <= area.t + 1 && box.bottom >= area.b - 1;
      const saved = { ...flush };
      if (p === screen) {
        if (spansX) flush.l = flush.r = true;
        if (spansY) flush.t = flush.b = true;
      }
      if (paintsEdge(p)) {
        seen.l = Math.max(seen.l, area.l);
        seen.r = Math.min(seen.r, area.r);
        seen.t = Math.max(seen.t, area.t);
        seen.b = Math.min(seen.b, area.b);
      } else check(label(p), area, p === screen ? undefined : cropSides(p, area));
      Object.assign(flush, saved);
    }
    // the page's own width (the shell clips the sideways overflow)
    check("viewport", { l: 0, r: vw, t: -1e9, b: 1e9 });
    if (hit)
      out.push({
        el: label(el),
        ...hit,
        w: Math.round(box.width),
        h: Math.round(box.height),
        // where it is on the page (for a screenshot of the cut): document coordinates
        at: [Math.round(box.left + scrollX), Math.round(box.top + scrollY)],
      });
  }
  return out;
}

/** Launches a browser and a page at one width (reduced motion: everything settled). */
let browser = null;
let ctx = null;
let page = null;
async function open(width) {
  await ctx?.close().catch(() => {});
  if (!browser?.isConnected()) {
    await browser?.close().catch(() => {});
    browser = await chromium.launch();
  }
  ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  page = await ctx.newPage();
}
async function sweepRoute(route) {
  await page.goto(BASE + route, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(900);
  // let lazy content mount
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(250);
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.evaluate(sweep, MIN);
}

const results = [];
const unswept = [];
let swept = 0;
for (const width of WIDTHS) {
  await open(width);
  for (const route of routes) {
    // a crashed or closed browser is relaunched; a failed route is tried once more, then reported unswept
    let done = false;
    let lastError = "";
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      try {
        if (attempt > 0 || !browser?.isConnected() || page?.isClosed()) await open(width);
        const found = await sweepRoute(route);
        for (const f of found) results.push({ route, width, ...f });
        swept++;
        done = true;
      } catch (e) {
        lastError = String(e.message).split("\n")[0];
      }
    }
    if (!done) {
      unswept.push({ route, width, error: lastError });
      await open(width).catch(() => {});
    }
  }
}
await ctx?.close().catch(() => {});
await browser?.close().catch(() => {});

// one line per page + selector (+ width): the same element at many places is grouped
const allowed = new Map();
for (let i = results.length - 1; i >= 0; i--) {
  const a = ALLOW.find((x) => x.match(results[i]));
  if (!a) continue;
  allowed.set(a.reason, (allowed.get(a.reason) ?? 0) + 1);
  results.splice(i, 1);
}
const groups = new Map();
for (const r of results) {
  const key =
    r.side === "spill"
      ? `${r.route} @${r.width} ${r.el} spills: ${r.by}`
      : `${r.route} @${r.width} ${r.el} cut by ${r.by} (${r.side} ${r.px}px)`;
  groups.set(key, (groups.get(key) ?? 0) + 1);
}
for (const [k, n] of groups) console.log(n > 1 ? `${k}  x${n}` : k);
for (const [reason, n] of allowed) console.log(`allowed x${n}: ${reason}`);
for (const u of unswept) console.log(`unswept: ${u.route} @${u.width}: ${u.error}`);
const nAllowed = [...allowed.values()].reduce((a, b) => a + b, 0);
console.log(
  `\nswept ${swept} / unswept ${unswept.length} / findings ${results.length}${nAllowed ? ` / allowed ${nAllowed}` : ""} (${routes.length} routes x ${WIDTHS.length} widths)`,
);
const json = opt("json");
if (json) writeFileSync(json, JSON.stringify({ results, unswept, swept }, null, 2));
process.exit(results.length || unswept.length ? 1 : 0);
