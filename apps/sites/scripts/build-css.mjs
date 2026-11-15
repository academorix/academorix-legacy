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
 *   - comments and blank space are dropped, declarations written tight (`a:b;c:d`).
 *
 *   node scripts/build-css.mjs          write public/v3/site.css
 *   node scripts/build-css.mjs --check  fail when the committed file is not what the sources make
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "styles", "v3");
const outFile = join(root, "public", "v3", "site.css");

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
const selectors = (prelude) =>
  prelude
    .split(",")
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

/** A selector with blank around child, sibling and list marks dropped (`a > b` → `a>b`). */
const tightSel = (sel) => squash(sel).replace(/\s*([>+~])\s*(?![^(]*\))/g, "$1");

/** Class names the code builds from a value (`p-${kind}`, `st-btn-${look}`, `s${size}` …). */
export const DYNAMIC =
  /^(?:f-|g-|ld-|org-a-|p-|photo-|s-|sc-|st-btn-|st-r-|t-|tile-|trial-)|^s\d+$|^st-n\d+$|^st-(?:sm|lg)$/;

/** Where the site's markup is written: every word there may be a class. */
const CODE = [
  join(root, "app"),
  join(root, "components"),
  join(root, "lib"),
  join(root, "public"),
  join(root, "..", "..", "packages", "academorix", "brand", "illustrations.ts"),
  join(root, "..", "..", "packages", "academorix", "brand", "avatars.ts"),
  join(root, "..", "..", "packages", "academorix", "brand", "pictograms.ts"),
];

/** Every word in the site's code (a superset of the class names it can draw). */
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
      for (const w of readFileSync(p, "utf8").match(/[A-Za-z0-9_-]+/g) ?? []) words.add(w);
  };
  for (const p of paths) walk(p);
  return words;
}

/** Whether a selector only names classes the code can draw. */
const drawable = (sel, words) =>
  (sel.replace(/\[[^\]]*\]/g, "").match(/\.-?[A-Za-z_][A-Za-z0-9_-]*/g) ?? []).every((c) => {
    const name = c.slice(1);
    // `.st-phone` marks a phone rule (copied into the phone query without it), never markup.
    return name === "st-phone" || words.has(name) || DYNAMIC.test(name);
  });

/** The rules of an at-rule's body, tight and without the selectors no page can draw. */
function nested(body, words) {
  return statements(body)
    .map(({ prelude, body: b }) => {
      if (prelude.startsWith("@")) return `${squash(prelude)}{${nested(b, words)}}`;
      const sels = selectors(prelude).filter((s) => drawable(s, words));
      return sels.length ? `${sels.map(tightSel).join(",")}{${tightDecl(b)}}` : "";
    })
    .join("");
}

export function build(sources, words = codeWords()) {
  const lines = [
    "/* Generated by apps/sites/scripts/build-css.mjs from apps/sites/styles/v3/*.css: edit those, then run it. */",
  ];
  for (const { prelude, body } of sources.flatMap(statements)) {
    if (prelude.startsWith("@")) {
      // A block of rules (@media, @supports) or a descriptor block (@font-face).
      const inner = body.includes("{") ? nested(body, words) : tightDecl(body);
      if (inner) lines.push(`${squash(prelude)}{${inner}}`);
      continue;
    }
    const sels = selectors(prelude)
      .filter((s) => !s.includes(".st-mini"))
      .filter((s) => drawable(s, words))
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

function sourceFiles() {
  return readdirSync(srcDir)
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => readFileSync(join(srcDir, f), "utf8"));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const css = build(sourceFiles());
  if (process.argv.includes("--check")) {
    let committed = "";
    try {
      committed = readFileSync(outFile, "utf8");
    } catch {}
    if (committed !== css) {
      console.error("public/v3/site.css is out of date: run node apps/sites/scripts/build-css.mjs");
      process.exit(1);
    }
    console.log(`site.css is current (${css.length} bytes)`);
  } else {
    writeFileSync(outFile, css);
    console.log(`wrote public/v3/site.css (${css.length} bytes)`);
  }
}
