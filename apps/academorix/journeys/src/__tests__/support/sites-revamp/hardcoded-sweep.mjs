#!/usr/bin/env node
/**
 * Part A of the backend-control matrix: a sweep for visible English or Arabic sentences written in
 * code instead of read from the word catalogue, the domain or the academy's records.
 *
 *   node apps/academorix/journeys/src/__tests__/support/sites-revamp/hardcoded-sweep.mjs [--json]
 *
 * It parses every .ts / .tsx file under the three areas and reports, per file and line:
 *   - jsx-text         words between JSX tags;
 *   - jsx-attr         a literal given to alt, aria-label, title, placeholder, label, aria-description;
 *   - prop             a string literal assigned to a property a person reads (label, title, text,
 *                      heading, description, message, body, caption, hint, placeholder, question,
 *                      answer, tagline, name) that looks like a sentence (two or more words) or is
 *                      Arabic script;
 *   - call             a literal argument of toast(...) / notify(...) / alert(...).
 * Skipped: test files, type-only files, strings inside t("…") / t.dynamic(...) calls (catalogue keys
 * or their English fallback in the console), `no-copy:` exceptions, class names, urls, ids, css.
 * This is a finder, not a judge: the matrix report lists what it found and what was done.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "..");
const AREAS = [
  "apps/sites/renderer/src/app",
  "apps/sites/renderer/src",
  "apps/academorix/console/src/components/website",
  "apps/academorix/console/src/routes/website",
  "apps/academorix/ops/src",
];
const VISIBLE_ATTR = new Set([
  "alt",
  "aria-label",
  "aria-description",
  "title",
  "placeholder",
  "label",
]);
const PROPS = new Set([
  "label",
  "title",
  "text",
  "heading",
  "description",
  "message",
  "body",
  "caption",
  "hint",
  "placeholder",
  "question",
  "answer",
  "tagline",
  "subtitle",
  "eyebrow",
  "summary",
  "cta",
]);
const SKIP_FILE = /(\.test\.|\.spec\.|\.d\.ts$|\/fixtures\/|\/__tests__\/|\.stories\.)/;
const ARABIC = /[؀-ۿ]/;
const WIDE = process.argv.includes("--wide");
const words = (s) => s.replace(/\s+/g, " ").trim();
const sentence = (s) => {
  const t = words(s);
  if (!/\p{L}/u.test(t)) return false;
  if (ARABIC.test(t)) return true;
  if (/^(https?:|\/|#|\.|[a-z0-9_.:-]+$)/i.test(t) && !/\s/.test(t)) return false;
  return t.split(" ").filter((w) => /\p{L}{2,}/u.test(w)).length >= 2;
};

function* files(dir) {
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const p = join(dir, name);
    if (name === "node_modules" || name === "dist") continue;
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(ts|tsx)$/.test(name) && !SKIP_FILE.test(p)) yield p;
  }
}

function lit(expr) {
  if (!expr) return null;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  return null;
}

export function sweep(file, source) {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = source.split("\n");
  const out = [];
  const excepted = (node) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    return /no-copy:/.test(lines[line] ?? "") || /no-copy:/.test(lines[line - 1] ?? "");
  };
  const add = (node, kind, text) => {
    if (excepted(node)) return;
    out.push({
      file: relative(root, file),
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      kind,
      text: words(text).slice(0, 90),
    });
  };
  const insideT = (node) => {
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isCallExpression(p)) {
        const c = p.expression.getText(sf);
        if (
          /^(t|t\.dynamic|useT|i18n\.t|tx|translate|catalogue)$/.test(c) ||
          /\bt\.dynamic$/.test(c)
        )
          return true;
      }
      if (ts.isImportDeclaration(p) || ts.isTypeNode(p)) return true;
    }
    return false;
  };
  const walk = (node) => {
    if (
      ts.isImportDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isInterfaceDeclaration(node)
    )
      return;
    if (ts.isJsxText(node)) {
      if (sentence(node.text) || (/\p{L}{2,}/u.test(node.text) && ARABIC.test(node.text)))
        add(node, "jsx-text", node.text);
      else if (/\p{L}{3,}/u.test(node.text) && words(node.text).length > 2)
        add(node, "jsx-text", node.text);
    } else if (ts.isJsxAttribute(node) && VISIBLE_ATTR.has(node.name.getText(sf))) {
      const s = node.initializer
        ? ts.isJsxExpression(node.initializer)
          ? lit(node.initializer.expression)
          : lit(node.initializer)
        : null;
      if (s !== null && /\p{L}/u.test(s) && !insideT(node))
        add(node, "jsx-attr", `${node.name.getText(sf)}=${s}`);
    } else if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
    ) {
      const k = node.name.text;
      const s = lit(node.initializer);
      if (PROPS.has(k) && s !== null && sentence(s) && !insideT(node))
        add(node, "prop", `${k}: ${s}`);
    } else if (ts.isCallExpression(node)) {
      const c = node.expression.getText(sf);
      if (/^(toast|toast\.\w+|notify|alert)$/.test(c)) {
        const s = lit(node.arguments[0]);
        if (s !== null && /\p{L}/u.test(s)) add(node, "call", `${c}("${s}")`);
      }
    } else if (
      WIDE &&
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      !insideT(node)
    ) {
      const t = node.text;
      const par = node.parent;
      const isClass =
        ts.isJsxAttribute(par) &&
        /^(className|class|id|key|href|src|type|role|name|value|data-.*)$/.test(
          par.name.getText(sf),
        );
      if (
        !isClass &&
        sentence(t) &&
        /^[A-Z\u0600-\u06FF]/.test(words(t)) &&
        words(t).split(" ").length >= 3 &&
        !/[{}<>;=]|https?:/.test(t)
      )
        add(node, "wide", t);
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return out;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const all = [];
  for (const a of AREAS)
    for (const f of files(join(root, a))) all.push(...sweep(f, readFileSync(f, "utf8")));
  if (process.argv.includes("--json")) console.log(JSON.stringify(all, null, 1));
  else {
    for (const r of all) console.log(`${r.file}:${r.line}\t${r.kind}\t${r.text}`);
    console.log(`\n${all.length} finding(s) in ${AREAS.length} areas`);
  }
}
