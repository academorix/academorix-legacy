#!/usr/bin/env node
/**
 * Hard-coded UI string scanner (spec 050, task 3.3). AST-scans `app/**` and `components/**` for JSX
 * text, string literals in `title|label|accessibilityLabel|placeholder|...` props and `Alert.alert`
 * string args (a line marked `i18n-ignore` is skipped). Prints a count per file; `--max N` fails when the total exceeds N (ratchet: only down).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));
const PROPS = new Set([
  "title",
  "label",
  "accessibilityLabel",
  "accessibilityHint",
  "placeholder",
  "description",
  "subtitle",
  "eyebrow",
  "headerTitle",
]);
const BRAND = new Set(["Academorix", "Figentra", "Footbar", "Apple", "Google"]);

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

// A literal needs translating when it has a letter and is not a lone brand word.
const visible = (s) => /\p{L}/u.test(s) && !BRAND.has(s.trim());

function count(file) {
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let n = 0;
  // Same opt-out as @academorix/i18n's check: a line carrying `i18n-ignore` is skipped.
  const lines = sf.text.split("\n");
  const ignored = (node) =>
    lines[sf.getLineAndCharacterOfPosition(node.getStart()).line].includes("i18n-ignore");
  const visit = (node) => {
    if (ignored(node)) return ts.forEachChild(node, visit);
    if (ts.isJsxText(node) && visible(node.text.trim())) n++;
    else if (
      ts.isJsxAttribute(node) &&
      PROPS.has(node.name.getText()) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      visible(node.initializer.text)
    )
      n++;
    else if (ts.isCallExpression(node) && node.expression.getText() === "Alert.alert")
      n += node.arguments
        .slice(0, 2)
        .filter((a) => ts.isStringLiteral(a) && visible(a.text)).length;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

/** Development-only screens whose words are English literals on purpose (the kit gallery). */
const DEV_ONLY_FILES = new Set(["src/app/kit.tsx"]);
const files = ["src/app", "src/components"]
  .flatMap((d) => walk(join(root, d)))
  .filter(
    (f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx") && !DEV_ONLY_FILES.has(relative(root, f)),
  );
const per = files
  .map((f) => [relative(root, f), count(f)])
  .filter(([, n]) => n > 0)
  .sort((a, b) => b[1] - a[1]);
const total = per.reduce((s, [, n]) => s + n, 0);
for (const [f, n] of per) console.log(`${String(n).padStart(4)}  ${f}`);
console.log(`total ${total} literals in ${per.length} files`);

const i = process.argv.indexOf("--max");
if (i > 0) {
  const max = Number(process.argv[i + 1]);
  if (!(total <= max)) {
    console.error(`i18n literal count ${total} exceeds ratchet ${max}`);
    process.exit(1);
  }
}
