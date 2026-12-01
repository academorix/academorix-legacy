#!/usr/bin/env node
/*
 * Proof tool for CSS refactors (merging duplicate rules, moving rules between files): it shows that
 * the screens did not change. Companion of `css-cascade-proof.mjs` (static) and `html-snapshot.mjs`
 * (markup). Two modes:
 *
 *   node scripts/computed-style-compare.mjs record --base http://localhost:4086 --out <dir> \
 *        [--routes /,/about,/ar/about | --file routes.txt] [--widths 1440,390]
 *     Opens every route at every width in Chromium (Playwright from apps/academorix/journeys), walks every element
 *     under <body> and writes `<dir>/<route>__<width>.json`: `{ "<element path>": "<record>" }`. A
 *     record is the computed value of each property in PROPS, the rounded rect, and for `::before`
 *     and `::after` (only when they generate content) the same values again, joined with `|`.
 *     Element paths look like `body>div:3>header:1` (tag and child index), so the same element has
 *     the same key in two runs. `--base` must be localhost; every other request is blocked.
 *
 *   node scripts/computed-style-compare.mjs compare <dirBefore> <dirAfter> [--ignore ignore.json]
 *     Exit 0 when every file and every element path of the two folders is identical, exit 1 and a
 *     list (first differing property and both values of the first elements) otherwise.
 *     `ignore.json` is `{ "<file>.json": ["<element path>", ...] }`: elements that change on their
 *     own (a clock, a rotating value); get it by recording the UNCHANGED tree twice and comparing.
 *
 * Deterministic: reduced motion, service workers blocked, the page clock fixed at 2026-11-17 12:00 UTC,
 * no network beyond the local server, a settle wait after load, a cold dev compile is not recorded
 * (visit every route once before the first record, or record the unchanged tree twice).
 */
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Computed properties compared on every element and pseudo-element (visual and layout ones). */
export const PROPS = [
  "color",
  "background-color",
  "background-image",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-top-color",
  "border-bottom-color",
  "border-left-color",
  "border-right-color",
  "border-top-left-radius",
  "border-bottom-right-radius",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-transform",
  "text-decoration-line",
  "text-align",
  "display",
  "position",
  "flex-direction",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "align-items",
  "justify-content",
  "gap",
  "grid-template-columns",
  "width",
  "height",
  "opacity",
  "transform",
  "box-shadow",
  "overflow-x",
  "overflow-y",
  "z-index",
  "content",
  "clip-path",
  "inset-inline-start",
  "top",
  "left",
  "cursor",
  "white-space",
  "vertical-align",
  "aspect-ratio",
  "visibility",
];
export const PSEUDO = ["::before", "::after"];
export const DEFAULT_WIDTHS = [1440, 390];
const FIXED_TIME = new Date("2026-11-17T12:00:00.000Z");

/** File name of a route and width: `/ar/about` at 390 -> `_ar_about__390.json`. */
export function recordName(route, width) {
  return `${route.replace(/\W+/g, "_") || "root"}__${width}.json`;
}

/** Name of the field at position `i` of a record's property list (the rect comes after PROPS). */
function fieldName(i) {
  return i < PROPS.length
    ? PROPS[i]
    : (["rect.x", "rect.y", "rect.width", "rect.height"][i - PROPS.length] ?? `field ${i}`);
}

/** First differing field of two records: `{ property, a, b }`, or null when they are equal. */
export function firstFieldDifference(a, b) {
  if (a === b) return null;
  if (a === undefined || b === undefined) return { property: "(element missing)", a, b };
  const [mainA, ...pseudoA] = String(a).split("||");
  const [mainB, ...pseudoB] = String(b).split("||");
  const fa = mainA.split("|");
  const fb = mainB.split("|");
  // the rect is one comma-joined field after the properties
  const rectA = fa.length > PROPS.length ? fa[PROPS.length].split(",") : [];
  const rectB = fb.length > PROPS.length ? fb[PROPS.length].split(",") : [];
  for (let i = 0; i < PROPS.length; i++)
    if (fa[i] !== fb[i]) return { property: fieldName(i), a: fa[i], b: fb[i] };
  for (let i = 0; i < Math.max(rectA.length, rectB.length); i++)
    if (rectA[i] !== rectB[i])
      return { property: fieldName(PROPS.length + i), a: rectA[i], b: rectB[i] };
  const split = (p) => {
    const m = /^(::before|::after)/.exec(p ?? "");
    return { name: m ? m[1] : "", fields: (m ? p.slice(m[1].length) : (p ?? "")).split("|") };
  };
  for (let i = 0; i < Math.max(pseudoA.length, pseudoB.length); i++) {
    if (pseudoA[i] === pseudoB[i]) continue;
    const pa = split(pseudoA[i]);
    const pb = split(pseudoB[i]);
    if (pa.name !== pb.name)
      return { property: "pseudo-element set", a: pseudoA[i], b: pseudoB[i] };
    for (let j = 0; j < Math.max(pa.fields.length, pb.fields.length); j++)
      if (pa.fields[j] !== pb.fields[j])
        return { property: `${pa.name} ${fieldName(j)}`, a: pa.fields[j], b: pb.fields[j] };
  }
  return { property: "record", a, b };
}

/**
 * Compare two sets of records (`{ "<file>.json": { path: record } }`).
 * Returns `{ total, differences: [{ file, path, property, a, b }], missingFiles: [...] }`.
 */
export function compareRecords(before, after, ignore = {}) {
  const differences = [];
  const missingFiles = [];
  let total = 0;
  for (const file of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(file in before) || !(file in after)) {
      missingFiles.push(file);
      continue;
    }
    const skip = new Set(ignore[file] ?? []);
    const a = before[file];
    const b = after[file];
    for (const path of new Set([...Object.keys(a), ...Object.keys(b)])) {
      total++;
      if (skip.has(path) || a[path] === b[path]) continue;
      differences.push({ file, path, ...firstFieldDifference(a[path], b[path]) });
    }
  }
  return { total, differences, missingFiles };
}

export function readFolder(dir) {
  const out = {};
  for (const f of readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort())
    out[f] = JSON.parse(readFileSync(join(dir, f), "utf8"));
  return out;
}

/** The text report and exit code of a comparison. */
export function report(result, limit = 10) {
  const lines = [];
  for (const f of result.missingFiles) lines.push(`missing in one folder: ${f}`);
  for (const d of result.differences.slice(0, limit))
    lines.push(
      `${d.file} ${d.path}\n  ${d.property}\n  before: ${String(d.a).slice(0, 200)}\n  after:  ${String(d.b).slice(0, 200)}`,
    );
  if (result.differences.length > limit)
    lines.push(`... and ${result.differences.length - limit} more differences`);
  const bad = result.differences.length + result.missingFiles.length;
  lines.push(
    bad
      ? `DIFFERENT (${result.differences.length} elements, ${result.missingFiles.length} missing files)`
      : `IDENTICAL (${result.total} elements)`,
  );
  return { text: lines.join("\n"), code: bad ? 1 : 0 };
}

/** Function run inside the page: every element under <body> keyed by its path. */
function collectInPage({ props, pseudos }) {
  const o = {};
  const walk = (el, path) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    let s =
      props.map((k) => cs.getPropertyValue(k)).join("|") +
      "|" +
      [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(",");
    for (const ps of pseudos) {
      const c = getComputedStyle(el, ps);
      if (c.content && c.content !== "none" && c.content !== "normal")
        s += "||" + ps + props.map((k) => c.getPropertyValue(k)).join("|");
    }
    o[path] = s;
    let i = 0;
    for (const ch of el.children) {
      i++;
      if (["SCRIPT", "STYLE", "NEXTJS-PORTAL"].includes(ch.tagName)) continue;
      walk(ch, `${path}>${ch.tagName.toLowerCase()}:${i}`);
    }
  };
  walk(document.body, "body");
  return o;
}

async function record({ base, out, routes, widths }) {
  const host = new URL(base).hostname;
  if (!["localhost", "127.0.0.1"].includes(host)) {
    console.error(`computed-style-compare: --base must be localhost, got ${host}`);
    return 1;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  const require = createRequire(resolve(here, "..", "..", "e2e", "package.json"));
  const { chromium } = require("@playwright/test");
  mkdirSync(out, { recursive: true });
  for (const width of widths) {
    for (const route of routes) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const browser = await chromium.launch();
        try {
          const ctx = await browser.newContext({
            viewport: { width, height: 900 },
            reducedMotion: "reduce",
            serviceWorkers: "block",
          });
          await ctx.route("**/*", (r) => {
            const h = new URL(r.request().url()).hostname;
            return ["localhost", "127.0.0.1"].includes(h) || r.request().url().startsWith("data:")
              ? r.continue()
              : r.abort();
          });
          const page = await ctx.newPage();
          await page.clock?.setFixedTime(FIXED_TIME).catch?.(() => {});
          await page.goto(base + route, { waitUntil: "load", timeout: 180000 });
          await page.waitForTimeout(2500);
          const res = await page.evaluate(collectInPage, { props: PROPS, pseudos: PSEUDO });
          writeFileSync(join(out, recordName(route, width)), JSON.stringify(res));
          console.log(route, width, Object.keys(res).length);
          await browser.close();
          break;
        } catch (e) {
          console.log("retry", route, width, String(e).slice(0, 120));
          await browser.close().catch(() => {});
          if (attempt === 3) return 1;
        }
      }
    }
  }
  return 0;
}

async function main(argv) {
  const [mode, ...rest] = argv;
  const opt = (name, fallback) => {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? fallback : rest[i + 1];
  };
  if (mode === "compare") {
    const [a, b] = rest.filter((x, i) => !x.startsWith("--") && rest[i - 1] !== "--ignore");
    if (!a || !b) {
      console.error(
        "usage: computed-style-compare.mjs compare <dirBefore> <dirAfter> [--ignore ignore.json]",
      );
      return 64;
    }
    const ign = opt("ignore");
    const r = report(
      compareRecords(
        readFolder(a),
        readFolder(b),
        ign ? JSON.parse(readFileSync(ign, "utf8")) : {},
      ),
    );
    console.log(r.text);
    return r.code;
  }
  if (mode === "record") {
    const file = opt("file");
    const routes = file
      ? readFileSync(file, "utf8")
          .split(/[\s,]+/)
          .filter(Boolean)
      : String(opt("routes", "/")).split(",").filter(Boolean);
    const out = opt("out");
    if (!out) {
      console.error(
        "usage: computed-style-compare.mjs record --base http://localhost:4086 --out <dir> [--routes /a,/b | --file routes.txt] [--widths 1440,390]",
      );
      return 64;
    }
    return record({
      base: opt("base", "http://localhost:4086"),
      out,
      routes,
      widths: String(opt("widths", DEFAULT_WIDTHS.join(",")))
        .split(",")
        .map(Number),
    });
  }
  console.error("usage: computed-style-compare.mjs record|compare ...");
  return 64;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.argv.slice(2)));
}
