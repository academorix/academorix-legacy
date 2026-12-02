#!/usr/bin/env node
/**
 * Interaction states guard for the academy sites (apps/academorix/docs/src/internal/standards/ui.md, "Every interactive element
 * has every state"; owner, 14 Nov 2026). The public site has no component kit: every pressable is a
 * native <a>, <button>, <summary> or <label> styled by a class of `styles/v3/*.css`, so the states
 * live in CSS and this script reads the stylesheet sources.
 *
 * It fails when
 *   1. a pressable selector in styles/v3 (a rule whose last part is an `a`, `button` or `summary`,
 *      or one of the kit's pressable classes: st-btn*, st-link, chip, st-daycard, st-menubtn …)
 *      has no `:hover` rule inside `@media (hover: hover)` that reaches it;
 *   2. a rule takes the focus ring away (`outline: none` / `0`) from a pressable without its own
 *      `:focus-visible` rule (the sheet-wide ring `.ax :focus-visible` covers everything else);
 *   3. a component writes `onClick` on a div, span or li (a clickable box, never a native control).
 *
 * A deliberate exception: a comment `states: <reason>` inside the rule (CSS) or on the line above
 * (TSX).
 *
 *   node scripts/check-states.mjs            (styles/v3, components/site)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { inlineLibrary } from "./build-css.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const STYLES = join(root, "src", "styles", "v3");
const COMPONENTS = join(root, "src", "components", "site");

/** The kit's pressable classes (besides any rule that ends in a, button or summary). */
const PRESSABLE =
  /^(st-btn(-[\w-]+)?|st-link|chip|st-daycard|st-menubtn|st-lang|st-wclose|st-wbtn|st-branchsw|st-dayrow|st-menu-i|menu-i|st-sport|st-card|st-slot)$/;
/** Classes that only make sense on an element that is pressed (a card is a link only as `a.st-card`). */
const NEEDS_ELEMENT = new Set(["st-sport", "st-card", "st-slot", "st-dayrow"]);
/** Pseudo-classes and attributes that describe a state, not a thing. */
const STATE =
  /:(hover|active|focus-visible|focus|focus-within|disabled|checked|first-child|last-child|nth-child\([^)]*\)|empty|popover-open|target)|\[(aria-[\w-]+|disabled|open|data-[\w-]+)(=[^\]]*)?\]|::?(before|after|marker|-webkit-details-marker|placeholder)/g;

// --- a small CSS reader: rules with the @media they sit in -----------------------------------------

function rules(css, file) {
  const out = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => (/states:/.test(c) ? "/*states*/" : ""));
  const walk = (src, media) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf("{", i);
      if (open < 0) break;
      const prelude = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        j++;
      }
      const body = src.slice(open + 1, j - 1);
      if (prelude.startsWith("@media") || prelude.startsWith("@supports"))
        walk(body, [...media, prelude]);
      else if (!prelude.startsWith("@"))
        out.push({ file, media, body, selectors: prelude.split(",").map((s) => s.trim()) });
      i = j;
    }
  };
  walk(text, []);
  return out;
}

/** The last compound of a selector and the class just before it (`.st-foot-links a` → a, st-foot-links). */
function lastPart(sel) {
  const parts = sel
    .replace(/:not\([^)]*\)/g, "")
    .replace(/:has\([^)]*\)/g, "")
    .replace(/:is\(([^)]*)\)/g, "$1")
    .split(/\s*[\s>+~]\s*/)
    .filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  const before = parts[parts.length - 2] ?? "";
  return { last, before };
}

const tokensOf = (compound) => {
  const plain = compound.replace(STATE, "");
  const element = /^[a-z]+/.exec(plain)?.[0] ?? null;
  // `.ax` is the page itself (every rule starts with it), never a context
  const classes = [...plain.matchAll(/\.([\w-]+)/g)].map((m) => m[1]).filter((c) => c !== "ax");
  return { element, classes };
};

/** What a pressable selector is: its element and classes, and its context for a bare element. */
function pressableKey(sel) {
  if (/::(before|after|marker|placeholder)|::-webkit/.test(sel)) return null;
  if (/\[(disabled|aria-disabled)/.test(sel)) return null;
  const { last, before } = lastPart(sel);
  const { element, classes } = tokensOf(last);
  // the modifiers of a button are buttons too (st-btn-ghost is always on an st-btn)
  const all = classes.flatMap((c) => (c.startsWith("st-btn-") ? [c, "st-btn"] : [c]));
  const kit = all.filter((c) => PRESSABLE.test(c) && (!NEEDS_ELEMENT.has(c) || element === "a"));
  const native = element === "a" || element === "button" || element === "summary";
  if (!kit.length && !native) return null;
  const context = kit.length ? null : (tokensOf(before).classes[0] ?? null);
  // a sheet-wide reset (`.ax a`, `.ax button`) is no pressable of its own
  if (!kit.length && !context && !classes.length) return null;
  return { element, classes: all, context, name: `${before ? `${before} ` : ""}${last}`.trim() };
}

/** Does this hover / focus selector reach the pressable? */
function reaches(sel, key) {
  const { last, before } = lastPart(sel);
  const { element, classes } = tokensOf(last);
  if (element && key.element && element !== key.element) return false;
  if (element && !key.element && !key.classes.length) return false;
  if (!classes.every((c) => key.classes.includes(c))) return false;
  if (!classes.length && !element) return true; // `.ax :focus-visible`
  if (key.context) {
    if (classes.length) return true;
    return tokensOf(before).classes.includes(key.context);
  }
  return classes.length > 0;
}

// --- 1 and 2: the stylesheet ---------------------------------------------------------------------

const all = readdirSync(STYLES)
  .filter((f) => f.endsWith(".css"))
  .sort()
  // a library sheet a source imports is read in its place, as the build does
  .flatMap((f) => rules(inlineLibrary(readFileSync(join(STYLES, f), "utf8")), f));

const hoverMedia = (m) => m.some((x) => /\(hover:\s*hover\)/.test(x));
const hovers = all
  .filter((r) => hoverMedia(r.media))
  .flatMap((r) => r.selectors.filter((s) => /:hover/.test(s)));
const focuses = all.flatMap((r) => r.selectors.filter((s) => /:focus-visible/.test(s)));
const ringEverywhere = focuses.some((s) => /^\.ax\s+:focus-visible$/.test(s.trim()));

const problems = [];
const seen = new Set();
for (const r of all) {
  if (r.body.includes("/*states*/")) continue;
  if (r.media.some((m) => /print|\(hover:\s*none\)|prefers-reduced-motion/.test(m))) continue;
  for (const sel of r.selectors) {
    if (/:hover|:active|:focus/.test(sel)) continue;
    const key = pressableKey(sel);
    if (!key) continue;
    const id = `${key.name}`;
    const takesRing = /outline\s*:\s*(none|0)\b/.test(r.body);
    // a ring for everything (`.ax :focus-visible`, `.st-hero-brand :focus-visible`) does not count
    // here: the rule that takes the ring away may win the cascade
    const own = (f) => {
      const t = tokensOf(lastPart(f).last);
      return (t.element || t.classes.length) && reaches(f, key);
    };
    if (takesRing && !focuses.some(own))
      problems.push(`${r.file}: ${sel}: removes the focus ring without a :focus-visible rule`);
    if (seen.has(id)) continue;
    seen.add(id);
    if (!hovers.some((h) => reaches(h, key)))
      problems.push(`${r.file}: ${sel}: no :hover inside @media (hover: hover)`);
  }
}
if (!ringEverywhere)
  problems.push("src/styles/v3: the sheet-wide `.ax :focus-visible` ring is missing");

// --- 3: clickable boxes in the components ---------------------------------------------------------

const files = [];
const walkDir = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkDir(p);
    else if (name.endsWith(".tsx")) files.push(p);
  }
};
walkDir(COMPONENTS);
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const tag = /<(div|span|li)\b(?:[^>]|=>|\{[^}]*\})*?\sonClick=/g;
  let m;
  while ((m = tag.exec(src))) {
    const line = src.slice(0, m.index).split("\n").length;
    if (/states:/.test(src.split("\n")[line - 2] ?? "")) continue;
    problems.push(
      `${relative(root, file)}:${line}: onClick on a <${m[1]}> (use a <button> or <a>)`,
    );
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`check-states: ${problems.length} problem(s)`);
  process.exit(1);
}
console.error(
  `check-states: ok (${seen.size} pressables in styles/v3, ${files.length} components)`,
);
