#!/usr/bin/env node
/**
 * Content control guard for the academy sites (owner, 15 Nov 2026; plan CONTENT-CONTROL.md):
 * every word a visitor reads comes from the backend, either the academy's own content and records or
 * the platform's word catalogue (`ctx.words.<group>.<key>`, served in the site data). Code holds
 * structure only. This script reads the app's TSX and fails on a visible literal:
 *
 *   - text written between JSX tags (`<p>Book a trial</p>`);
 *   - a string given to `alt`, `aria-label`, `aria-description`, `title`, `placeholder` or `label`
 *     (`aria-label="Close"`, `title={"Menu"}`, a template with no placeholder in it);
 *   - the loader (`src/assets/embed/loader.src.js`) and the Worker entry never carry words either: the loader
 *     reads its words from `/embed/v1/words` (frame data), checked by the loader's own test.
 *
 * A literal that is not a word passes: no letters at all (punctuation, digits, a middle dot), or a
 * proper name on the allowed list (the product's own name in "Powered by Academorix"). A deliberate
 * exception is a comment `no-copy: <reason>` inside the element's line or on the line above.
 *
 *   node scripts/check-no-copy.mjs            (app, components)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDERS = ["src/app", "src/components"];
/** Attributes whose string is read by a person (or a screen reader). */
const VISIBLE = new Set(["alt", "aria-label", "aria-description", "title", "placeholder", "label"]);
/** Proper names that are not words (the product mark). */
const NAMES = new Set(["Academorix"]);

/** True when `s` is a word a person would read: it has a letter and is not an allowed name. */
export function isWords(s) {
  const t = s.replace(/\s+/g, " ").trim();
  if (!/\p{L}/u.test(t)) return false;
  const rest = t.split(/[\s·|/]+/).filter((w) => w && !NAMES.has(w));
  return rest.some((w) => /\p{L}/u.test(w));
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (name.endsWith(".tsx")) yield p;
  }
}

/** The violations of one source text: `{ line, kind, text }`. */
export function violations(file, source) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const out = [];
  const excepted = (node) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    return /no-copy:/.test(lines[line] ?? "") || /no-copy:/.test(lines[line - 1] ?? "");
  };
  const report = (node, kind, text) => {
    if (excepted(node)) return;
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    out.push({ line, kind, text: text.replace(/\s+/g, " ").trim().slice(0, 60) });
  };
  const literal = (expr) => {
    if (!expr) return null;
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
    if (ts.isJsxExpression(expr)) return literal(expr.expression);
    if (ts.isTemplateExpression(expr)) {
      // a template: its fixed pieces are words only if it is not just placeholders
      const fixed = [expr.head.text, ...expr.templateSpans.map((s) => s.literal.text)].join(" ");
      return fixed;
    }
    return null;
  };
  const walk = (node) => {
    if (ts.isJsxText(node)) {
      if (isWords(node.text)) report(node, "text", node.text);
    } else if (ts.isJsxAttribute(node) && VISIBLE.has(node.name.getText(sf))) {
      const s = literal(node.initializer);
      if (s !== null && isWords(s)) report(node, node.name.getText(sf), s);
    } else if (ts.isJsxExpression(node) && node.parent && ts.isJsxElement(node.parent)) {
      // {"words"} between tags
      const s = literal(node.expression);
      if (s !== null && isWords(s)) report(node, "text", s);
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let bad = 0;
  for (const folder of FOLDERS)
    for (const file of files(join(root, folder))) {
      for (const v of violations(file, readFileSync(file, "utf8"))) {
        bad++;
        console.error(`${relative(root, file)}:${v.line}  ${v.kind}: "${v.text}"`);
      }
    }
  if (bad) {
    console.error(
      `\ncheck-no-copy: ${bad} visible literal(s). A word a visitor reads comes from the word catalogue ` +
        "(ctx.words.<group>.<key>) or the academy's own content, never from code.",
    );
    process.exit(1);
  }
  console.log("check-no-copy: no visible literal in app or components");
}
