#!/usr/bin/env node
/*
 * Picker rule for the website (ui.md "Choosing a value", AGENTS.md rule 11), as a lint step.
 *
 *   - A native `<select>` (and a Pro `NativeSelect`) never passes.
 *   - A HeroUI `Select` passes only for a short list: at most seven options (more than seven is the
 *     searchable picker, a HeroUI `ComboBox`, see `sections/integrations/category-picker.tsx`).
 *   - Every file that imports a HeroUI `Select` is named in `scripts/check-pickers-allow.json` with a
 *     reason and `maxOptions` (7 or fewer), or `exception: true` for a case the owner drew that way.
 *     An entry whose file no longer imports `Select` is stale and fails too, so the list stays true.
 *   - Options written as JSX in the file (`<ListBox.Item>` elements, or a `.map` over an array written
 *     in the file) are counted; an entry whose `maxOptions` is smaller than that count fails. Options
 *     that come from content cannot be counted here: the entry's number is what a reviewer checks.
 *
 * The files are read with the `typescript` parser (as `check-words.mjs` does), so a word inside a
 * string, a template or a comment is never a finding.
 *
 *   node scripts/check-pickers.mjs                       (part of `pnpm lint`; roots components, app, lib)
 *   node scripts/check-pickers.mjs components            (other roots, relative to apps/academorix/landing)
 *   node scripts/check-pickers.mjs --base <dir> --allow <file> <root…>   (a fixture, for the test)
 *
 * Exit 0 clean, 1 findings, 2 usage (a root cannot be read, or no file was scanned: a scan of nothing
 * must never pass).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

/** The longest list a HeroUI `Select` may hold (ui.md: more than seven options gets the search field). */
export const MAX_SHORT_LIST = 7;

const SKIP_DIRS = new Set(["node_modules", ".open-next", "dist"]);

const isJsx = (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);

/** The static facts of one file: [{ line, why }] findings, `imports` (a HeroUI Select), `counted` options. */
export function readSource(text, fileName = "file.tsx") {
  const sf = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const findings = [];
  let importLine = 0;
  let counted = 0;

  // Arrays written in the file (`const OPTIONS = [...]`), so `OPTIONS.map(...)` can be counted.
  const arrays = new Map();
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer && ts.isArrayLiteralExpression(d.initializer)) {
        arrays.set(d.name.text, d.initializer.elements.length);
      }
    }
  }

  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier.text;
      const named = node.importClause?.namedBindings;
      if (named && ts.isNamedImports(named)) {
        for (const el of named.elements) {
          const name = (el.propertyName ?? el.name).text;
          if (from === "@heroui/react" && name === "Select") importLine ||= lineOf(el);
          if (name === "NativeSelect") {
            findings.push({
              line: lineOf(el),
              why: "NativeSelect: use the searchable picker (a HeroUI ComboBox)",
            });
          }
        }
      }
      if (/native-select/.test(from)) {
        findings.push({
          line: lineOf(node),
          why: "NativeSelect import: use the searchable picker (a HeroUI ComboBox)",
        });
      }
    }
    if (isJsx(node)) {
      const tag = node.tagName.getText(sf);
      if (tag === "select") {
        findings.push({
          line: lineOf(node),
          why: "native <select>: use the searchable picker (a HeroUI ComboBox)",
        });
      }
      if (tag === "ListBox.Item" || tag === "Select.Item") counted += 1;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "map"
    ) {
      // Items made inside a map callback are counted from the array it maps, when that is written here.
      const r = node.expression.expression;
      let n = null;
      if (ts.isArrayLiteralExpression(r)) n = r.elements.length;
      else if (ts.isIdentifier(r) && arrays.has(r.text)) n = arrays.get(r.text);
      const before = counted;
      ts.forEachChild(node, visit);
      const inside = counted - before;
      counted = before + (inside > 0 && n !== null ? n : 0);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { findings, importLine, counted };
}

/**
 * The findings for one file's source. `entry` is its allow-list entry or undefined.
 * Returns [{ line, why }].
 */
export function checkSource(text, entry, fileName = "file.tsx") {
  const { findings, importLine, counted } = readSource(text, fileName);
  const out = [...findings];
  if (importLine) {
    if (!entry) {
      out.push({
        line: importLine,
        why: `HeroUI Select not in the allow list: at most ${MAX_SHORT_LIST} options is allowed, name the file with a reason in scripts/check-pickers-allow.json, or use the searchable picker`,
      });
    } else if (!entry.exception && !(entry.maxOptions <= MAX_SHORT_LIST)) {
      out.push({
        line: importLine,
        why: `HeroUI Select allowed for ${MAX_SHORT_LIST} options or fewer (entry says ${entry.maxOptions ?? "no count"}): use the searchable picker`,
      });
    } else if (!entry.exception && counted > entry.maxOptions) {
      out.push({
        line: importLine,
        why: `the file writes ${counted} options but its allow entry says maxOptions ${entry.maxOptions}`,
      });
    }
  }
  return out;
}

/** Problems with the allow list itself (a missing reason, a bad count, a file listed twice). */
export function checkAllowList(list) {
  const problems = [];
  const seen = new Set();
  for (const e of list) {
    if (!e.file) problems.push("allow entry without a file");
    else if (seen.has(e.file)) problems.push(`${e.file}: listed twice`);
    else seen.add(e.file);
    if (!e.reason || !String(e.reason).trim())
      problems.push(`${e.file}: allow entry needs a reason`);
    if (
      !e.exception &&
      !(Number.isInteger(e.maxOptions) && e.maxOptions > 0 && e.maxOptions <= MAX_SHORT_LIST)
    ) {
      problems.push(
        `${e.file}: allow entry needs maxOptions of ${MAX_SHORT_LIST} or fewer, or exception: true`,
      );
    }
  }
  return problems;
}

/** Walks the roots (paths under `base`) and returns { problems, scanned, usage } for the allow list. */
export function scan(base, roots, allow) {
  const byFile = new Map(allow.map((e) => [e.file, e]));
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (SKIP_DIRS.has(name) || name.startsWith(".next")) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?|mjs)$/.test(name) && !/\.(test|spec)\./.test(name)) files.push(p);
    }
  };
  for (const r of roots) {
    try {
      walk(isAbsolute(r) ? r : join(base, r));
    } catch {
      return { problems: [], scanned: 0, usage: `cannot read ${r}` };
    }
  }
  const problems = checkAllowList(allow);
  const importers = new Set();
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    // Cheap pre-filter: a file that never writes the word cannot hold a select (the parser reads the rest).
    if (!/select/i.test(text)) continue;
    const rel = relative(base, f).split("\\").join("/");
    const entry = byFile.get(rel);
    if (readSource(text, f).importLine) importers.add(rel);
    for (const { line, why } of checkSource(text, entry, f))
      problems.push(`${rel}:${line}  ${why}`);
  }
  for (const e of allow) {
    if (!importers.has(e.file)) {
      problems.push(`${e.file}: stale allow entry (the file no longer imports a HeroUI Select)`);
    }
  }
  return { problems, scanned: files.length, usage: null };
}

function main() {
  const args = process.argv.slice(2);
  const take = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? null : args.splice(i, 2)[1];
  };
  const webDir = fileURLToPath(new URL("..", import.meta.url));
  const base = take("--base") ?? webDir;
  const allowFile = take("--allow") ?? join(webDir, "scripts/check-pickers-allow.json");
  const roots = args.length ? args : ["src"];
  const allow = JSON.parse(readFileSync(allowFile, "utf8"));

  const { problems, scanned, usage } = scan(base, roots, allow);
  if (usage || scanned === 0) {
    console.error(
      `check-pickers: ${usage ?? "no file was scanned"} (a scan of nothing must not pass)`,
    );
    process.exit(2);
  }
  if (problems.length) {
    console.error(`check-pickers: ${problems.length} problem(s)\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error(
      "\nSee apps/academorix/docs/src/internal/standards/ui.md, Choosing a value, and AGENTS.md rule 11.",
    );
    process.exit(1);
  }
  console.log(`check-pickers: ok (${scanned} files, ${allow.length} allowed Select files)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
