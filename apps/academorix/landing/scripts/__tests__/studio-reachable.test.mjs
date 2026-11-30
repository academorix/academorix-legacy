// The Studio seed (apps/academorix/cms/scripts/*) imports the content layer by relative path and does not know the
// web app's `@/` alias. A file the seed reaches that imports through `@/` breaks the Studio typecheck and the
// seed itself. This guard lists those files and fails on an alias import (parsed with the `typescript` package,
// so a multi-line import is seen) or on a listed file that does not exist (the list is the contract).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

// What the seed reaches: the whole content layer and the plain-data files its documents import.
// `content/index.ts` is the runtime loader (it reads Sanity and the website service through `@/`); the seed
// imports `local`, `ar`, `ru`, `library`, `translate`, `dictionaries` and `schema` instead, never the loader.
const loader = join(root, "src", "constants", "marketing", "content", "index.ts");
const files = [
  ...walk(join(root, "src", "constants", "marketing", "content")).filter((f) => f !== loader),
  join(root, "src", "functions", "marketing", "plan-facts.function.ts"),
  join(root, "src", "functions", "marketing", "residency.function.ts"),
  join(root, "src", "components", "land", "sections", "integrations", "catalogue.ts"),
  join(root, "src", "components", "land", "sections", "integrations", "marks.ts"),
  join(root, "src", "functions", "sanity", "normalize.function.ts"),
];

test("the seed reaches a sensible number of files (the guard cannot pass on an empty list)", () => {
  assert.ok(files.length > 50, `only ${files.length} files`);
});

/**
 * Every module specifier of `text` that starts with `@/`: static imports, re-exports (`export ... from`) and
 * dynamic `import("@/x")` with a string literal. Returns `{ spec, line }` (1-based).
 */
function aliasSpecifiers(text, fileName = "x.tsx") {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (node, spec) => {
    if (spec.startsWith("@/")) {
      found.push({ spec, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
    }
  };
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      add(node, node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      add(node, node.arguments[0].text);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      add(node, node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

test("every listed file exists (the list is the contract, nothing is skipped)", () => {
  const missing = files.filter((f) => {
    try {
      return !statSync(f).isFile();
    } catch {
      return true;
    }
  });
  assert.deepEqual(
    missing.map((f) => relative(root, f)),
    [],
    "a file the Studio seed reaches is missing: fix the list in this test",
  );
});

test("no file the Studio seed reaches imports through the web-only @/ alias", () => {
  const bad = [];
  for (const file of files) {
    for (const { spec, line } of aliasSpecifiers(readFileSync(file, "utf8"), file)) {
      bad.push(`${relative(root, file)}:${line}: ${spec}`);
    }
  }
  assert.deepEqual(
    bad,
    [],
    `use a relative import in files the Studio seed reaches:\n${bad.join("\n")}`,
  );
});

test("the scan catches a multi-line alias import, a re-export, a dynamic import and ignores strings and comments", () => {
  const caught = aliasSpecifiers(
    [
      "import {",
      "  a,",
      "  b,",
      '} from "@/lib/x";',
      'export * from "@/lib/y";',
      'export { c } from "@/lib/z";',
      'const m = await import("@/lib/w");',
      'import type { T } from "./ok";',
      '// import { d } from "@/lib/comment";',
      "const s = \"import { e } from '@/lib/string'\";",
    ].join("\n"),
  );
  assert.deepEqual(
    caught.map((c) => c.spec),
    ["@/lib/x", "@/lib/y", "@/lib/z", "@/lib/w"],
  );
  assert.equal(caught[0].line, 1);
});
