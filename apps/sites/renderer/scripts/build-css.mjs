#!/usr/bin/env node
/*
 * Builds the academy sites' one stylesheet, `public/v3/site.css`, from `styles/v3/*.css` (in name
 * order). The sources are the design canvas's classes as drawn: boards are fixed width and show a
 * phone page with `.st-phone` and a dark page with `.ax.dark`. On a real page:
 *
 *   - every rule that names `.st-phone` is copied into `@media (max-width: 767.98px)` with `.ax.ax`
 *     where `.ax .st-phone` was, so a phone gets the phone layout at the weight the board gave it
 *     (a phone rule still beats the base rule it overrides, such as `.ax a.st-link`); the board's
 *     own `.st-phone` selector stays only while the code can draw `st-phone` (today it never does);
 *   - every rule that names `.ax.dark` is kept (the site's "always dark" and the Night preset) and
 *     copied into `@media (prefers-color-scheme: dark)` as `.ax.st-auto`, the site that follows the
 *     visitor's setting;
 *   - a selector naming a class no page can draw is dropped (the kit is the whole canvas; the site
 *     uses part of it): a class counts as used when its name appears as a word anywhere in the
 *     site's code (`app`, `components`, `lib`, the scripts in `public`) or the brand drawings it imports,
 *     or matches one of the class patterns the code builds (`p-${kind}`, `st-btn-${look}` …,
 *     DYNAMIC below). A class added to the code is in the next build: the test that compares
 *     public/v3/site.css with a fresh build fails until the sheet is rebuilt;
 *   - comments and blank space are dropped, declarations written tight (`a:b;c:d`);
 *   - `@import "@academorix/theming/<sheet>";` is replaced by that sheet of the library (a part of
 *     the kit kept in packages/figentra/theming/assets/css/site), resolved through the package's exports,
 *     so its rules keep the place the import holds in the cascade.
 *
 *   node scripts/build-css.mjs          write public/v3/site.css and public/v3/generated/<sheet>.css
 *   node scripts/build-css.mjs --check  fail when a committed sheet is not what the sources make
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "src", "styles", "v3");
const themingDir = join(root, "..", "..", "..", "packages", "figentra", "theming");
const outFile = join(root, "public", "v3", "site.css");

/** The file behind `@academorix/theming/<sub>`, through the package's `exports` (an exact key or a `/*` pattern). */
export function librarySheet(sub) {
  const exportsMap = JSON.parse(readFileSync(join(themingDir, "package.json"), "utf8")).exports;
  const key = `./${sub}`;
  let target = exportsMap[key];
  if (target === undefined)
    for (const [k, v] of Object.entries(exportsMap))
      if (k.endsWith("/*") && typeof v === "string" && key.startsWith(k.slice(0, -1)))
        target = v.replace("*", key.slice(k.length - 1));
  if (typeof target !== "string" || !target.endsWith(".css"))
    throw new Error(`@academorix/theming does not export the stylesheet ${sub}`);
  return join(themingDir, target);
}

/** A source with each `@import "@academorix/theming/<sheet>";` replaced by that library sheet. */
export const inlineLibrary = (css) =>
  css.replace(/@import\s+"@academorix\/theming\/([^"]+)"\s*;/g, (_, sub) =>
    readFileSync(librarySheet(sub), "utf8"),
  );

/** Top-level statements of a stylesheet without nested blocks: `{ prelude, body }` or an at-rule. */
export function statements(css) {
  const out = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open < 0) break;
    const prelude = text.slice(i, open).trim();
    // Find the matching close brace (an at-rule such as @media nests one level).
    let depth = 1;
    let j = open + 1;
    while (j < text.length && depth > 0) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") depth--;
      j++;
    }
    const body = text.slice(open + 1, j - 1).trim();
    out.push({ prelude, body });
    i = j;
  }
  return out;
}

const PHONE = "@media (max-width: 767.98px)";
const DARK = "@media (prefers-color-scheme: dark)";

const squash = (s) => s.replace(/\s+/g, " ").trim();
/** The selectors of a list: a comma inside `:is()`, `:not()`, `[attr="a,b"]` or a string is not a split. */
export const selectors = (prelude) =>
  splitTop(prelude, ",")
    .map((s) => squash(s))
    .filter(Boolean);

/**
 * A selector with `.st-phone` taken out at the same weight: `.ax.st-phone x` and `.ax .st-phone x`
 * become `.ax.ax x` (two classes, as before), so the phone copy keeps the board's specificity.
 */
export const unphone = (sel) =>
  squash(
    sel
      .replace(/\.ax\.st-phone\b/g, ".ax.ax")
      .replace(/\.ax \.st-phone(?=[\s.:[>+~]|$)/g, ".ax.ax")
      .replace(/\.st-phone\b/g, ".ax"),
  );

/** Splits `text` on `sep` outside quotes and brackets. */
function splitTop(text, sep) {
  const out = [];
  let depth = 0;
  let quote = null;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === sep && depth === 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  out.push(text.slice(from));
  return out;
}

/** A value with the blank around commas dropped outside quotes (`a, b` → `a,b`). */
function tightValue(v) {
  let out = "";
  let quote = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (quote) {
      out += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    if (c === ",") {
      out = out.trimEnd() + ",";
      while (v[i + 1] === " ") i++;
      continue;
    }
    out += c;
  }
  return out;
}

/** Declarations written tight: `a: b; c: d;` → `a:b;c:d`. */
export function tightDecl(body) {
  return splitTop(squash(body), ";")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(":");
      if (at < 0) return d;
      return `${d.slice(0, at).trim()}:${tightValue(d.slice(at + 1).trim())}`;
    })
    .join(";");
}

/**
 * A selector with blank around child, sibling and list marks dropped (`a > b` → `a>b`), and inside
 * a grouped `:is(a, b)` the blank around commas and the brackets (`:is( a, b )` → `:is(a,b)`).
 */
const tightSel = (sel) =>
  tightValue(squash(sel))
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s*([>+~])\s*(?![^(]*\))/g, "$1");

/** Class names the code builds from a value (`p-${kind}`, `st-btn-${look}`, `s${size}` …). */
export const DYNAMIC =
  /^(?:f-|g-|ld-|org-a-|p-|photo-|s-|sc-|st-btn-|st-r-|st-t-|t-|tile-|trial-)|^s\d+$|^st-n\d+$|^st-(?:sm|lg)$/;

/** Where the site's markup is written: every word there may be a class. */
const CODE = [
  join(root, "src", "app"),
  join(root, "src", "components"),
  join(root, "src", "functions"),
  join(root, "src", "constants"),
  join(root, "src", "types"),
  join(root, "public"),
  join(root, "..", "..", "packages", "academorix", "brand", "src", "core", "illustrations.ts"),
  join(root, "..", "..", "packages", "academorix", "brand", "src", "core", "avatars.ts"),
  join(root, "..", "..", "packages", "academorix", "brand", "src", "core", "pictograms.ts"),
];

/**
 * Every word in the site's code (a superset of the class names it can draw). Block comments are
 * left out: a class only a comment names is not drawn by anything.
 */
export function codeWords(paths = CODE) {
  const words = new Set();
  const walk = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const f of readdirSync(p)) if (f !== "node_modules") walk(join(p, f));
    } else if (/\.(tsx?|m?js)$/.test(p))
      for (const w of readFileSync(p, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .match(/[A-Za-z0-9_-]+/g) ?? [])
        words.add(w);
  };
  for (const p of paths) walk(p);
  return words;
}

/**
 * Brand-kit classes whose names are ordinary words the code uses for something else (`small` a
 * prop, `grid` a variable, `num` a field): no page draws them as a class, so their rules never
 * ship. A page that starts to draw one takes it off this list (the test in scripts/__tests__/site-v2.test.mjs
 * fails when a component writes one of them as a class).
 */
export const NOT_DRAWN = new Set([
  "cap",
  "clip",
  "crest",
  "display",
  "empty",
  "grid",
  "nowrap",
  "num",
  "rule",
  "scrim",
  "sheet",
  "small",
  "sp",
  "stripe",
  "tick",
  "who",
]);

/** Whether a selector only names classes the code can draw. */
const drawable = (sel, words) =>
  (sel.replace(/\[[^\]]*\]/g, "").match(/\.-?[A-Za-z_][A-Za-z0-9_-]*/g) ?? []).every((c) => {
    const name = c.slice(1);
    // `.st-phone` marks a phone rule (copied into the phone query without it), never markup.
    return name === "st-phone" || (words.has(name) && !NOT_DRAWN.has(name)) || DYNAMIC.test(name);
  });

/**
 * A selector without the members of its `:is()` / `:where()` groups that name a class no page
 * can draw (they never match, so the group matches what is left); null when a group is left empty.
 */
export const pruneGroups = (sel, words) => {
  let empty = false;
  const out = sel.replace(/:(is|where)\(([^()]*)\)/g, (all, fn, list) => {
    const keep = splitTop(list, ",")
      .map(squash)
      .filter((m) => m && drawable(m, words));
    if (!keep.length) empty = true;
    return `:${fn}(${keep.join(", ")})`;
  });
  return empty ? null : out;
};

/** The rules of an at-rule's body, tight and without the selectors no page can draw. */
function nested(body, words) {
  return statements(body)
    .map(({ prelude, body: b }) => {
      if (prelude.startsWith("@")) return `${squash(prelude)}{${nested(b, words)}}`;
      const sels = selectors(prelude)
        .map((s) => pruneGroups(s, words))
        .filter((s) => s && drawable(s, words));
      return sels.length ? `${sels.map(tightSel).join(",")}{${tightDecl(b)}}` : "";
    })
    .join("");
}

export function build(sources, words = codeWords()) {
  const lines = [
    "/* Generated by apps/sites/renderer/scripts/build-css.mjs from apps/sites/renderer/src/styles/v3/*.css: edit those, then run it. */",
  ];
  for (const { prelude, body } of sources.map(inlineLibrary).flatMap(statements)) {
    if (prelude.startsWith("@")) {
      // A block of rules (@media, @supports) or a descriptor block (@font-face).
      const inner = body.includes("{") ? nested(body, words) : tightDecl(body);
      if (inner) lines.push(`${squash(prelude)}{${inner}}`);
      continue;
    }
    const sels = selectors(prelude)
      .filter((s) => !s.includes(".st-mini"))
      .map((s) => pruneGroups(s, words))
      .filter((s) => s && drawable(s, words))
      .map(tightSel);
    if (!sels.length) continue;
    const decl = tightDecl(body);
    const phone = sels.filter((s) => s.includes(".st-phone"));
    // The board's own `.st-phone` selector stays only when the code can put `st-phone` on a page;
    // otherwise the phone query's copy is the whole rule.
    const base = words.has("st-phone") ? sels : sels.filter((s) => !s.includes(".st-phone"));
    if (base.length) lines.push(`${base.join(",")}{${decl}}`);
    if (phone.length)
      lines.push(`${PHONE}{${[...new Set(phone.map(unphone))].join(",")}{${decl}}}`);
    const dark = sels.filter((s) => s.includes(".ax.dark"));
    if (dark.length)
      lines.push(
        `${DARK}{${dark.map((s) => s.replace(/\.ax\.dark\b/g, ".ax.st-auto")).join(",")}{${decl}}}`,
      );
  }
  return `${lines.join("\n")}\n`;
}

function sourceFiles(dir = srcDir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8"));
}

/**
 * The sheets: the site's one sheet from `styles/v3/*.css`, and one sheet per folder of
 * `styles/v3` (wave 3f: `app` for the app section, page, done band and phone picture; `blocks` for
 * the link blocks and partners), each linked only by the parts that draw it, so the site's sheet
 * keeps its budget. Same rules for all.
 */
export const SHEETS = [
  { name: "site.css", dir: srcDir, out: outFile },
  ...readdirSync(srcDir)
    .filter((f) => statSync(join(srcDir, f)).isDirectory())
    .sort()
    .map((f) => ({
      name: `${f}.css`,
      dir: join(srcDir, f),
      // under `generated/`, which the formatter leaves alone (.oxfmtrc.json)
      out: join(root, "public", "v3", "generated", `${f}.css`),
    })),
];

if (import.meta.url === `file://${process.argv[1]}`) {
  const words = codeWords();
  let stale = false;
  for (const sheet of SHEETS) {
    const css = build(sourceFiles(sheet.dir), words);
    if (process.argv.includes("--check")) {
      let committed = "";
      try {
        committed = readFileSync(sheet.out, "utf8");
      } catch {}
      if (committed !== css) {
        console.error(
          `${sheet.name} is out of date: run node apps/sites/renderer/scripts/build-css.mjs`,
        );
        stale = true;
      } else console.log(`${sheet.name} is current (${css.length} bytes)`);
    } else {
      writeFileSync(sheet.out, css);
      console.log(`wrote ${sheet.name} (${css.length} bytes)`);
    }
  }
  if (stale) process.exit(1);
}
