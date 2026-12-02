#!/usr/bin/env node
/**
 * The edge's own pages are drawn from the repository's packages, never by hand (ACA-3025, ui.md
 * "Full-page states always carry a brand illustration"). This script reads three sources and writes ONE
 * generated module, `src/functions/edge-pages.generated.ts`, so the Worker stays import-free at runtime
 * (no fetch, no database, no storage; the words, tokens and drawings are in the bundle):
 *
 *   1. WORDS   the catalogue keys `edge.page.*` of @academorix/i18n (`assets/lang/<language>.json`, the
 *              fifteen languages named by that package's check.config.json). ONLY those keys are bundled.
 *              A language that lacks a key is simply absent from the bundle: the page falls back to
 *              English by the one shared rule (`word()` in src/functions/language.function.ts).
 *   2. TOKENS  the brand package's `assets/css/tokens.css`: light and dark, the surface ladder, the one
 *              lime action, the type families (system fallback in the stack: no web-font fetch on an
 *              outage page) and the illustration tones. Only the tokens the pages use, with every
 *              variable they refer to, are carried.
 *   3. DRAWING the brand illustration set (`illustrationSvg` of the brand package), left to right and
 *              mirrored, plus the two brand wordmarks (light, dark).
 *
 *   node scripts/gen-edge-pages.mjs           write src/functions/edge-pages.generated.ts
 *   node scripts/gen-edge-pages.mjs --check   fail when the file is stale (lint / box gate)
 *
 * It reads the packages by relative path (a Worker with no build step beyond wrangler carries no
 * dependency on them) and runs on Node's own type stripping.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ILLUSTRATION_TOKENS,
  illustrationSvg,
} from "../../../../packages/academorix/brand/src/core/illustrations.ts";
import { dirOf } from "../../../../packages/figentra/i18n/src/core/rtl.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");
const OUT = join(here, "..", "src", "functions", "edge-pages.generated.ts");
const i18n = join(root, "packages", "figentra", "i18n");
const brand = join(root, "packages", "academorix", "brand");

/** The catalogue keys the edge pages read; nothing else of the catalogue is bundled. */
export const EDGE_KEY_PREFIX = "edge.page.";

/** Which brand drawing each state takes. The set has no `not-found` or `maintenance` drawing yet: ui.md maps both to `error`. */
export const EDGE_ART = { notFound: "error", outage: "error" };

/** The tokens the pages use (the brand package's names); every variable they refer to comes with them. */
const TOKEN_ROOTS = [
  "background",
  "foreground",
  "surface",
  "surface-foreground",
  "muted",
  "border",
  "accent",
  "accent-foreground",
  "focus",
  "radius",
  "radius-lg",
  "space-1",
  "space-2",
  "space-3",
  "space-4",
  "space-6",
  "space-8",
  "font-sans",
  "font-arabic",
];

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

/** The fifteen languages, in the catalogue's order: the source first, then the targets. */
function languages() {
  const cfg = readJson(join(i18n, "check.config.json"));
  const file = (p) => p.replace(/^assets\/lang\//, "").replace(/\.json$/, "");
  return [cfg.source, ...cfg.targets, ...(cfg.partialTargets ?? [])].map(file);
}

/** WORDS: `edge.page.*` per language, sorted by key. */
function words(langs) {
  const out = {};
  for (const l of langs) {
    const cat = readJson(join(i18n, "assets", "lang", `${l}.json`));
    out[l] = Object.fromEntries(
      Object.keys(cat)
        .filter((k) => k.startsWith(EDGE_KEY_PREFIX))
        .sort()
        .map((k) => [k, cat[k]]),
    );
  }
  return out;
}

/** The declarations (`--name: value;`) of the blocks a selector list names, later blocks over earlier. */
function declarations(source, match) {
  const decls = new Map();
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /(?:^|\n)([^{}@/\n][^{}]*?)\{([^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const selectors = m[1].split(",").map((s) => s.trim().replace(/\s+/g, " "));
    if (!match(selectors)) continue;
    const body = m[2];
    for (const d of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
      decls.set(d[1], d[2].replace(/\s+/g, " ").trim());
  }
  return decls;
}

/** TOKENS: light in `:root`, dark in the colour-scheme media query, with every variable they refer to. */
function tokensCss() {
  const css = readFileSync(join(brand, "assets", "css", "tokens.css"), "utf8");
  const light = declarations(css, (s) => s.includes(":root"));
  const dark = declarations(css, (s) => s.includes(".dark"));
  const tones = (theme) =>
    Object.entries(ILLUSTRATION_TOKENS[theme]).map(([tone, t]) => [
      `--illustration-${tone}`,
      t.css,
    ]);
  const lightTones = tones("light");
  const darkTones = tones("dark");
  const wanted = new Set(TOKEN_ROOTS.map((n) => `--${n}`));
  const refs = (v) => [...v.matchAll(/var\((--[\w-]+)/g)].map((r) => r[1]);
  for (const [, v] of [...lightTones, ...darkTones]) for (const r of refs(v)) wanted.add(r);
  const queue = [...wanted];
  while (queue.length) {
    const name = queue.pop();
    for (const v of [light.get(name), dark.get(name)])
      for (const r of v ? refs(v) : [])
        if (!wanted.has(r)) {
          wanted.add(r);
          queue.push(r);
        }
  }
  for (const n of wanted)
    if (!light.has(n) && !n.startsWith("--illustration-"))
      throw new Error(`gen-edge-pages: ${n} is not a token of the brand package's tokens.css`);
  const pick = (map, extra) =>
    [...[...map].filter(([n]) => wanted.has(n)), ...extra].map(([n, v]) => `${n}:${v}`).join(";");
  return `:root{color-scheme:light dark;${pick(light, lightTones)}}@media(prefers-color-scheme:dark){:root{${pick(dark, darkTones)}}}`;
}

/** The markup as an HTML page inlines it: the SVG namespace attribute dropped (implied there). */
const inline = (svg) => svg.replace(' xmlns="http://www.w3.org/2000/svg"', "");

/** The set's own markup per drawing, left to right and mirrored, painted by the `--illustration-*` variables. */
function art() {
  const colours = Object.fromEntries(
    Object.keys(ILLUSTRATION_TOKENS.light).map((t) => [t, `var(--illustration-${t})`]),
  );
  const names = [...new Set(Object.values(EDGE_ART))];
  return Object.fromEntries(
    names.map((name) => [
      name,
      {
        ltr: inline(illustrationSvg(name, { colours })),
        rtl: inline(illustrationSvg(name, { colours, mirrored: true })),
      },
    ]),
  );
}

/** A brand wordmark as inline markup: comments and the namespace out. */
const wordmark = (theme) =>
  inline(
    readFileSync(join(brand, "assets", `wordmark.${theme}.svg`), "utf8")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/>\s+</g, "><")
      .trim(),
  );

/** The whole generated module. */
export function edgePagesModule() {
  const langs = languages();
  const w = words(langs);
  const keys = Object.keys(w.en ?? {});
  if (keys.length === 0) throw new Error(`gen-edge-pages: no ${EDGE_KEY_PREFIX}* key in en.json`);
  const rtl = langs.filter((l) => dirOf(l) === "rtl");
  const literal = (v) => JSON.stringify(v, null, 2);
  const drawings = art();
  const drawingNames = Object.keys(drawings)
    .map((n) => JSON.stringify(n))
    .join(" | ");
  return `// GENERATED by scripts/gen-edge-pages.mjs from @academorix/i18n (the \`${EDGE_KEY_PREFIX}*\` catalogue keys) and
// @academorix/brand (tokens.css, the illustration set, the wordmarks). Do not edit by hand; run
// \`node scripts/gen-edge-pages.mjs\` (the test and the box gate run it with --check).
// This is the one place the edge's words, colours and drawings enter the Worker: bundled at build time,
// no fetch, no database, no storage at runtime.

/** The catalogue keys the edge pages read. */
export type EdgeKey =
${keys.map((k) => `  | ${JSON.stringify(k)}`).join("\n")};

/** The fifteen languages of the catalogue. */
export type EdgeLang =
${langs.map((l) => `  | ${JSON.stringify(l)}`).join("\n")};

/** The languages the catalogue sets right to left. */
export const EDGE_RTL: readonly EdgeLang[] = ${literal(rtl)};

/** The catalogue's words, only the edge's keys; a language lacking a key shows English for it. */
export const EDGE_WORDS: Readonly<Record<EdgeLang, Readonly<Partial<Record<EdgeKey, string>>>>> = ${literal(w)};

/** The brand's tokens, light and dark, as the page's custom properties. */
export const EDGE_TOKENS_CSS = ${JSON.stringify(tokensCss())};

/** The brand drawing of each state: the set's own markup, left to right and mirrored. */
export const EDGE_ART: Readonly<Record<${drawingNames}, Readonly<Record<"ltr" | "rtl", string>>>> = ${literal(drawings)};

/** Which drawing each state takes (ui.md, the full-page state table). */
export const EDGE_STATE_ART = ${literal(EDGE_ART)} as const;

/** The brand wordmark per theme. */
export const EDGE_WORDMARK: Readonly<Record<"light" | "dark", string>> = ${literal({ light: wordmark("light"), dark: wordmark("dark") })};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const next = edgePagesModule();
  if (process.argv.includes("--check")) {
    let now = "";
    try {
      now = readFileSync(OUT, "utf8");
    } catch {
      /* missing: stale */
    }
    if (now !== next) {
      console.error(
        "gen-edge-pages: src/functions/edge-pages.generated.ts is stale (the catalogue's edge.page.* keys, the brand tokens or the illustration set changed). Run: node scripts/gen-edge-pages.mjs",
      );
      process.exit(1);
    }
    console.log("gen-edge-pages: ok");
  } else {
    writeFileSync(OUT, next);
    console.log(`gen-edge-pages: wrote ${OUT}`);
  }
}
