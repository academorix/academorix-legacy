#!/usr/bin/env node
// Arabic clitics join the word that follows (CTO rule, 2 Dec 2026; ACA-2947, ACA-3063).
//
//   node packages/academorix/cli/src/core/scripts/check/check-arabic-clitics.mjs [<file or folder>]...
//
// The one-letter prepositions «بـ», «لـ» and «كـ» are written joined to an Arabic word: «بموافقة», «لآدم»,
// and before the article «ال» the lam drops its alef: «للأكاديميات», never «لـالأكاديميات». The tatweel
// form (the clitic, a kashida «ـ», then the word) stays only before a Latin-script word, a digit or code:
// «بـ Stripe», «لـ QR». This check fails on a tatweel clitic followed by an Arabic letter, directly or
// after one space, also when Markdown or HTML markup sits between them («بـ**حجز**» → «ب**حجز**»).
//
// What it reads by default: the Arabic text of the pitch deck (apps/academorix/pitch: `public/` and the
// deck content in `src/`) and the Arabic source of the Help Centre (apps/academorix/docs/src/content/docs:
// every `*.ar.mdx` and `meta.ar.json`), which the generated help corpora of the assistant service are made
// from. Generated files are never read: fix the source and regenerate. Exit 0 when clean, 1 on a finding.
//
// To run in the box gate (never a GitHub workflow job; GitHub is for deploy and distribution only):
//   node packages/academorix/cli/src/core/scripts/check/check-arabic-clitics.mjs
//
// Reads files only: no network, no secret, no personal data.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(new URL("../../../../../../..", import.meta.url).pathname);

/** Arabic letters: hamza to ghain, feh to yeh, alef wasla to yeh barree (no tatweel, harakat or digits). */
const LETTER = "ء-غف-يٱ-ۓ";
const TATWEEL = "ـ";
/** Markup that may sit between the clitic and its word: Markdown emphasis or code, or an HTML tag. */
const MARKUP = "(?:\\*{1,3}|_{1,2}|`|<[^<>\\n]{0,200}>)*";

/**
 * A clitic in tatweel form before an Arabic letter. Groups: 1 a leading «و» or «ف», 2 the clitic letter
 * (ب ل ك), 3 the markup kept in place. The clitic must start a word (no Arabic letter or tatweel before it).
 */
const CLITIC = new RegExp(
  `(?<![${LETTER}${TATWEEL}])([\\u0648\\u0641]?)([\\u0628\\u0644\\u0643])${TATWEEL}+[ \\u00A0]?(${MARKUP})(?=[${LETTER}])`,
  "gu",
);

/** Text files the default targets may hold. */
const TEXT = new Set([".html", ".htm", ".json", ".md", ".mdx", ".txt", ".svg"]);

/** The default targets, relative to the repository: [folder, does this file name count]. */
export const DEFAULT_TARGETS = [
  ["apps/academorix/pitch/public", (name) => TEXT.has(extname(name))],
  ["apps/academorix/pitch/src", (name) => TEXT.has(extname(name))],
  [
    "apps/academorix/docs/src/content/docs",
    (name) => name.endsWith(".ar.mdx") || name === "meta.ar.json",
  ],
];

/**
 * Pure: the text with every tatweel clitic before an Arabic word joined to it; markup between them stays
 * where it is, and «لـ» before «ال» drops the article's alef.
 *
 * @param {string} text
 * @returns {string}
 */
export function joinClitics(text) {
  let out = "";
  let from = 0;
  for (const m of text.matchAll(CLITIC)) {
    const [whole, lead, clitic, markup] = m;
    const end = m.index + whole.length;
    out += `${text.slice(from, m.index)}${lead}${clitic}${markup}`;
    // «لـ» + «ال…» reads «لل…»: the article's alef goes.
    from = clitic === "ل" && text.startsWith("ال", end) ? end + 1 : end;
  }
  return out + text.slice(from);
}

/**
 * Pure: every tatweel clitic before an Arabic word in `text`, with its 1-based line and column, the text
 * found and what it should read.
 *
 * @param {string} text
 * @returns {{ line: number, column: number, found: string, fix: string }[]}
 */
export function cliticFindings(text) {
  const out = [];
  for (const m of text.matchAll(CLITIC)) {
    const before = text.slice(0, m.index);
    const line = before.split("\n").length;
    const column = m.index - before.lastIndexOf("\n");
    // The word that follows, to show the whole join (up to the next space or markup).
    const word = /^[^\s*_`<>]*/u.exec(text.slice(m.index + m[0].length))?.[0] ?? "";
    const found = `${m[0]}${word}`;
    out.push({ line, column, found, fix: joinClitics(found) });
  }
  return out;
}

/** Every file under `dir` the filter keeps, as absolute paths (generated and dependency folders skipped). */
function walk(dir, keep) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "generated" || name.startsWith(".")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path, keep);
    return keep(name) ? [path] : [];
  });
}

/**
 * The files to read: the named files or folders (every text file in a folder), or the default targets.
 *
 * @param {string[]} named
 * @param {string} [root]
 */
export function targetFiles(named, root = repo) {
  if (named.length) {
    return named.flatMap((n) => {
      const abs = resolve(process.cwd(), n);
      return statSync(abs).isDirectory() ? walk(abs, (name) => TEXT.has(extname(name))) : [abs];
    });
  }
  return DEFAULT_TARGETS.flatMap(([dir, keep]) => walk(join(root, dir), keep));
}

export function main(argv = process.argv.slice(2), root = repo) {
  const files = targetFiles(argv, root).sort();
  let count = 0;
  for (const file of files) {
    for (const f of cliticFindings(readFileSync(file, "utf8"))) {
      count += 1;
      console.error(`${relative(root, file)}:${f.line}:${f.column}  «${f.found}» → «${f.fix}»`);
    }
  }
  if (count) {
    console.error(
      `check-arabic-clitics: ${count} clitic(s) written apart: «بـ», «لـ», «كـ» join the Arabic word that follows (tatweel only before Latin).`,
    );
    return 1;
  }
  console.log(`check-arabic-clitics: ${files.length} files, every clitic joined.`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main();
}
