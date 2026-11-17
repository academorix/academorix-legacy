#!/usr/bin/env node
/*
 * Picker rule for the website (ui.md "Choosing a value", AGENTS.md rule 11), as a lint step.
 *
 *   - A native `<select>` (and a Pro `NativeSelect`) never passes.
 *   - A HeroUI `Select` passes only for a short list: up to eight options. Longer lists are the
 *     searchable picker (a HeroUI `ComboBox`, see `sections/integrations/category-picker.tsx`).
 *   - Every file that imports a HeroUI `Select` is named in `scripts/check-pickers-allow.json` with a
 *     reason and `maxOptions` (8 or fewer), or `exception: true` for a case the owner drew that way.
 *     An entry whose file no longer imports `Select` is stale and fails too, so the list stays true.
 *
 *   node scripts/check-pickers.mjs                 (part of `pnpm lint`)
 *   node scripts/check-pickers.mjs components app  (other roots)
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const MAX_SHORT_LIST = 8;

const SELECT_IMPORT = /import\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*["']@heroui\/react["']/s;
const NATIVE = [
  { re: /<select[\s>]/, why: "native <select>: use the searchable picker (a HeroUI ComboBox)" },
  { re: /\bNativeSelect\b/, why: "NativeSelect: use the searchable picker (a HeroUI ComboBox)" },
];

/** Source without comments, so a sentence that names `<select>` is not a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

/**
 * The findings for one file's source. `entry` is its allow-list entry or undefined.
 * Returns [{ line, why }].
 */
export function checkSource(text, entry) {
  const code = stripComments(text);
  const out = [];
  for (const { re, why } of NATIVE) {
    const m = re.exec(code);
    if (m) out.push({ line: lineOf(code, m.index), why });
  }
  const m = SELECT_IMPORT.exec(code);
  if (m) {
    const line = lineOf(code, m.index);
    if (!entry) {
      out.push({
        line,
        why: `HeroUI Select not in the allow list: up to ${MAX_SHORT_LIST} options is allowed, name the file with a reason in scripts/check-pickers-allow.json, or use the searchable picker`,
      });
    } else if (!entry.exception && !(entry.maxOptions <= MAX_SHORT_LIST)) {
      out.push({
        line,
        why: `HeroUI Select allowed for ${MAX_SHORT_LIST} options or fewer (entry says ${entry.maxOptions ?? "no count"}): use the searchable picker`,
      });
    }
  }
  return out;
}

/** Problems with the allow list itself (a missing reason, a bad count, a file that is not listed once). */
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

function main() {
  const webDir = fileURLToPath(new URL("..", import.meta.url));
  const roots = process.argv.slice(2).length ? process.argv.slice(2) : ["components", "app"];
  const allow = JSON.parse(readFileSync(join(webDir, "scripts/check-pickers-allow.json"), "utf8"));
  const byFile = new Map(allow.map((e) => [e.file, e]));
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) files.push(p);
    }
  };
  for (const r of roots) walk(join(webDir, r));

  const problems = checkAllowList(allow);
  const importers = new Set();
  for (const f of files) {
    const rel = relative(webDir, f);
    const text = readFileSync(f, "utf8");
    if (SELECT_IMPORT.test(stripComments(text))) importers.add(rel);
    for (const { line, why } of checkSource(text, byFile.get(rel)))
      problems.push(`${rel}:${line}  ${why}`);
  }
  for (const e of allow) {
    if (!importers.has(e.file))
      problems.push(`${e.file}: stale allow entry (the file no longer imports a HeroUI Select)`);
  }

  if (problems.length) {
    console.error(`check-pickers: ${problems.length} problem(s)\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error("\nSee docs/standards/ui.md, Choosing a value, and AGENTS.md rule 11.");
    process.exit(1);
  }
  console.log(`check-pickers: ok (${files.length} files, ${allow.length} allowed Select files)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
