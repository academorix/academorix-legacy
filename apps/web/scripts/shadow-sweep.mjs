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
 *   mise exec -- node apps/web/scripts/shadow-sweep.mjs [--base http://localhost:3178]
 *       [--route /product/schedule ...] [--widths 1440,390] [--min 3] [--json out.json]
 *
 * Run from the repository root against a running dev or preview server. Frames drawn live (`.axl`)
 * are the design canvas's own markup and are not swept inside. Exit 1 when anything is found.
 * Needs the Playwright browsers the e2e tests use.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WEB, "../..");
const require = createRequire(join(REPO, "tests/e2e/package.json"));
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

/** Runs in the page: the findings of one document. */
function sweep(min) {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const label = (el) => {
    const bits = [el.tagName.toLowerCase()];
    if (el.id) bits.push(`#${el.id}`);
    const cls = [...el.classList].slice(0, 3);
    if (cls.length) bits.push(`.${cls.join(".")}`);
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
  const clips = (cs) =>
    cs.overflowX !== "visible" ||
    cs.overflowY !== "visible" ||
    (cs.clipPath && cs.clipPath !== "none") ||
    /paint|strict|content/.test(cs.contain || "");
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
    const check = (who, area) => {
      // whole element inside the clip box, shadow not
      const whole =
        box.left >= area.l - 1 &&
        box.right <= area.r + 1 &&
        box.top >= area.t - 1 &&
        box.bottom <= area.b + 1;
      if (!whole) return;
      const cut = { l: area.l - sh.l, r: sh.r - area.r, t: area.t - sh.t, b: sh.b - area.b };
      for (const side of ["l", "r", "t", "b"]) if (flush[side]) cut[side] = 0;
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
      if (screen && screen.contains(p)) continue;
      if (!clips(pcs)) continue;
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
      check(label(p), area);
    }
    // the page's own width (the shell clips the sideways overflow)
    check("viewport", { l: 0, r: vw, t: -1e9, b: 1e9 });
    if (hit)
      out.push({ el: label(el), ...hit, w: Math.round(box.width), h: Math.round(box.height) });
  }
  return out;
}

const browser = await chromium.launch();
const results = [];
for (const width of WIDTHS) {
  const ctx = await browser.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  for (const route of routes) {
    try {
      await page.goto(BASE + route, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForTimeout(900);
      // decline the cookie card and let lazy content mount
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(250);
      await page.evaluate(() => window.scrollTo(0, 0));
      const found = await page.evaluate(sweep, MIN);
      for (const f of found) results.push({ route, width, ...f });
    } catch (e) {
      results.push({ route, width, error: String(e.message).split("\n")[0] });
    }
  }
  await ctx.close();
}
await browser.close();

// one line per page + selector (+ width): the same element at many places is grouped
const groups = new Map();
for (const r of results) {
  const key = r.error
    ? `${r.route} @${r.width}: ${r.error}`
    : `${r.route} @${r.width} ${r.el} cut by ${r.by} (${r.side} ${r.px}px)`;
  groups.set(key, (groups.get(key) ?? 0) + 1);
}
for (const [k, n] of groups) console.log(n > 1 ? `${k}  x${n}` : k);
const errors = results.filter((r) => r.error).length;
console.log(
  `\n${results.length - errors} shadow(s) cut on ${routes.length} routes x ${WIDTHS.length} widths${errors ? `, ${errors} page error(s)` : ""}`,
);
const json = opt("json");
if (json) writeFileSync(json, JSON.stringify(results, null, 2));
process.exit(results.length ? 1 : 0);
