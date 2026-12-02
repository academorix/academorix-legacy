#!/usr/bin/env node
/*
 * No Stackra in the console (ACA-2863, ADR 0052 decisions 2 and 3): the console depends on no @stackra/* package and
 * imports nothing from one. What it needs from Stackra is copied into its own code with a NOTICE (see
 * src/styles/mcp-apps/NOTICE and src/styles/peripherals/NOTICE); a new need is copied the same way, never imported.
 * This check fails on
 *
 *   - a @stackra/* entry in package.json (dependencies, devDependencies, peerDependencies, optionalDependencies),
 *   - an import, export-from, dynamic import or require of a @stackra/* specifier in src/ and scripts/, and
 *   - a CSS @import or @source that names @stackra/.
 *
 * Tests are not scanned (their fixtures spell imports). Words in comments and the NOTICE files (a source named for credit) are not imports and are not flagged.
 *
 *   node scripts/check-no-stackra.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const consoleDir = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The dependency fields of a package.json that may not name a Stackra package. */
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

const SPECIFIER =
  /(?:\b(?:import|export)\b[^"'`;]*?\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|(?<!@)\bimport\s+)["'](@stackra\/[^"']*)["']/g;
const CSS_RULE = /@(?:import|source|plugin)\s+(?:url\()?["'][^"']*@stackra\/[^"']*["']/g;

/**
 * The Stackra packages a package.json lists.
 *
 * @param {string} json - the text of the package.json
 * @returns {{ name: string, field: string }[]} one entry per listed @stackra/* package
 */
export function stackraDependencies(json) {
  const pkg = JSON.parse(json);
  return DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(pkg[field] ?? {})
      .filter((name) => name.startsWith("@stackra/"))
      .map((name) => ({ name, field })),
  );
}

/**
 * The @stackra/* imports of one source file, with their line.
 *
 * @param {string} source - the text of a .ts, .tsx, .mts, .mjs, .js or .css file
 * @returns {{ line: number, text: string }[]} the specifiers and CSS rules that name a Stackra package
 */
export function stackraImports(source) {
  const out = [];
  for (const re of [SPECIFIER, CSS_RULE]) {
    for (const m of source.matchAll(re)) {
      out.push({ line: source.slice(0, m.index).split("\n").length, text: m[1] ?? m[0] });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "__tests__") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(?:[cm]?[jt]sx?|css)$/.test(e.name)) yield p;
  }
}

/**
 * Every Stackra import and dependency under a console folder.
 *
 * @param {string} dir - the console's folder
 * @returns {string[]} one message per finding
 */
export function findStackra(dir) {
  const found = [];
  for (const d of stackraDependencies(readFileSync(join(dir, "package.json"), "utf8")))
    found.push(`package.json: ${d.name} in ${d.field}`);
  for (const top of ["src", "scripts"]) {
    for (const file of walk(join(dir, top))) {
      for (const f of stackraImports(readFileSync(file, "utf8")))
        found.push(`${relative(dir, file)}:${f.line}: ${f.text}`);
    }
  }
  return found;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const found = findStackra(consoleDir);
  if (found.length) {
    console.error(
      `check-no-stackra: the console takes nothing from @stackra/* (ADR 0052; copy it with a NOTICE instead):\n  ${found.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log("check-no-stackra: ok");
}
