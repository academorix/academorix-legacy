#!/usr/bin/env node
/**
 * Words guard (apps/academorix/landing/AGENTS.md rule 1, "Words are content").
 *
 * No user-visible word, label, alt text or `aria-label` is written in a component: it comes from a
 * Sanity document or site copy through the loader. `content-boundary.test.mjs` only guards imports;
 * this guard reads the components themselves and reports a string literal that looks like a word
 * shown to a visitor:
 *   - JSX text with two or more letters (`<p>Hello</p>`), and a string literal written as a JSX child
 *     (`{"Hello"}`, `{open ? "Close" : "Open"}`);
 *   - a literal string with letters given to `aria-label`, `aria-description`,
 *     `aria-roledescription`, `alt`, `title`, `placeholder` or `label` (also inside a braces
 *     expression, a template without substitutions or either branch of a conditional).
 * Other props (`className`, `data-*`, `id`, `href`, `src`, `type`, `name`, `rel`, `target`, `role`,
 * `key`, `variant`, `size` …) are not visible words and are not read. A single character, an icon
 * glyph, a code token (`sr-only`) and a format made only of `{{…}}` tokens pass.
 *
 * Not scanned (the documented last-resort words): `src/components/land/states/last-resort.tsx`
 * and `src/functions/marketing/product-bar.function.ts`. Provider marks are data, not copy.
 *
 * A deliberate exception takes a comment on the same line or the line above:
 *   // words-ok: <reason>          (in JSX, a braces comment with the same words)
 *
 *   node scripts/check-words.mjs [dir …]      (default: components/land app)
 *
 * Exit 0 clean, 1 findings, 2 usage. The parser is the `typescript` package the app already uses.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ALLOW = "words-ok:";
const VISIBLE_PROPS = new Set([
  "aria-label",
  "aria-description",
  "aria-roledescription",
  "alt",
  "title",
  "placeholder",
  "label",
]);
const SKIP_FILES = [
  /(^|\/)states\/last-resort\.tsx$/,
  /(^|\/)lib\/marketing\/product-bar\.ts$/,
  /(^|\/)kit\/provider-marks[^/]*$/,
  /\.(test|spec)\.tsx$/,
];
const SKIP_DIRS = new Set(["node_modules", ".next", ".open-next", "dist"]);

const roots = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["src/components/land", "src/app"];
const files = [];
const walk = (dir) => {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    console.error(`check-words: cannot read ${dir}`);
    process.exit(2);
  }
  for (const name of names) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".tsx")) files.push(p);
  }
};
roots.forEach(walk);

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e] ?? all;
  });

/** True when the text is something a visitor would read: two letters or more, not a code token. */
const looksLikeWords = (raw) => {
  const text = decode(raw)
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/\p{L}{2}/u.test(text)) return false;
  // Identifiers and tokens: `sr-only`, `data_key`, `foo.bar`, `camelCase`, a path or a URL.
  if (/^[a-z0-9]+(?:[-_.:/][a-z0-9]+)+$/.test(text)) return false;
  if (/^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(text)) return false;
  return true;
};

/** The string values an expression yields as written: a literal, a template, a conditional, `a && "x"`. */
const stringsOf = (node) => {
  if (!node) return [];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node))
    return stringsOf(node.expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node];
  if (ts.isTemplateExpression(node)) return [node];
  if (ts.isConditionalExpression(node))
    return [...stringsOf(node.whenTrue), ...stringsOf(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const k = node.operatorToken.kind;
    if (
      k === ts.SyntaxKind.AmpersandAmpersandToken ||
      k === ts.SyntaxKind.BarBarToken ||
      k === ts.SyntaxKind.QuestionQuestionToken
    )
      return [
        ...stringsOf(node.right),
        ...(k === ts.SyntaxKind.AmpersandAmpersandToken ? [] : stringsOf(node.left)),
      ];
  }
  return [];
};

const textOf = (node) => {
  if (ts.isTemplateExpression(node)) {
    // Only the fixed parts count: `${count} items` reads as the word "items".
    return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ");
  }
  return node.text;
};

const findings = [];
for (const file of files) {
  const rel = relative(process.cwd(), file);
  if (SKIP_FILES.some((re) => re.test(rel.replaceAll("\\", "/")))) continue;
  const original = readFileSync(file, "utf8");
  const lines = original.split("\n");
  const sf = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const allowed = (line) => lines[line]?.includes(ALLOW) || lines[line - 1]?.includes(ALLOW);
  const report = (node, text) => {
    const at = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    // The finding may span lines (a long text node): the comment can sit above any of its lines.
    const endAt = sf.getLineAndCharacterOfPosition(node.getEnd()).line;
    for (let l = at; l <= endAt; l++) if (allowed(l)) return;
    findings.push(`${rel}:${at + 1} ${JSON.stringify(text.replace(/\s+/g, " ").trim())}`);
  };

  const visit = (node) => {
    if (ts.isJsxText(node)) {
      if (looksLikeWords(node.text)) report(node, decode(node.text));
    } else if (
      ts.isJsxExpression(node) &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      for (const lit of stringsOf(node.expression))
        if (looksLikeWords(textOf(lit))) report(lit, textOf(lit));
    } else if (ts.isJsxAttribute(node)) {
      const name = ts.isIdentifier(node.name) ? node.name.text : node.name.getText(sf);
      const init = node.initializer;
      if (VISIBLE_PROPS.has(name) && init) {
        const lits = ts.isJsxExpression(init) ? stringsOf(init.expression) : stringsOf(init);
        for (const lit of lits) if (looksLikeWords(textOf(lit))) report(lit, textOf(lit));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (findings.length) {
  console.error(findings.join("\n"));
  console.error(
    `check-words: ${findings.length} word(s) written in a component (AGENTS.md rule 1)`,
  );
  process.exit(1);
}
console.error(`check-words: ok (${files.length} files)`);
