#!/usr/bin/env node
/*
 * i18n check — `pnpm --filter @academorix/i18n check`.
 *   1. every key of the source catalog exists in each target catalog, with the same ICU
 *      arguments and valid syntax (stale extra keys and untranslated copies are warnings);
 *   2. the shell files listed in check.config.json have no hard-coded user-facing strings;
 *   3. every literal key those files pass to t() exists in the source catalog;
 *   4. no catalog repeats a key (JSON.parse would silently keep the last one), and no key is both in a
 *      language's main file and in one of its parts (assets/lang/<lang>/<part>.json, assets/lang/parts.json).
 *   A language's catalogue is its main file plus its parts: every check below reads it whole.
 *   5. legal-fallback.keys is the legal detector's output, and no catalogue but the approved ones
 *      (en, ar) carries a key it lists (ACA-2987: the reader sees the approved English), main file
 *      and parts alike; the same for the catalogues check.config.json legalNamespaces names (the
 *      desktop app's apps/academorix/console/src/constants/desktop-strings/*.json), whose keys it
 *      lists as `desktop:<dotted key>`.
 * Exit 1 on any error. Node 24 runs the TS module directly (type stripping).
 *
 * --ratchet (pnpm academorix check locale-baseline): exit 1 only on an error that .generated/locale-coverage-baseline.json
 * does not hold (or, with --base <ref>, a baseline count above the one at <ref>); --ratchet --write lowers the
 * baseline to the errors there are now and refuses a new one (packages/academorix/cli/src/core/scripts/deploy/locale-coverage-baseline.mjs).
 */
import { readFileSync, existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { languageOfFile, partPath, readCatalogue, readPartsConfig } from "./catalogue-parts.mjs";
import {
  compareCatalogs,
  duplicateKeys,
  findHardcodedStrings,
  legalTextKeys,
  usedKeys,
} from "../src/core/check/check.ts";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(pkg, "..", "..", "..");
const config = JSON.parse(readFileSync(join(pkg, "check.config.json"), "utf8"));
const readJson = (p) => JSON.parse(readFileSync(join(pkg, p), "utf8"));
// A shared catalogue (assets/lang/<lang>.json) is read with its parts; any other file (Oversight's own) as it is.
const readCatalog = (p) => {
  const lang = languageOfFile(p);
  return lang ? readCatalogue(pkg, lang) : readJson(p);
};

let errors = 0;
let warnings = 0;
/** Every error line, for the ratchet. */
const errorLines = [];
const error = (msg) => {
  errors++;
  errorLines.push(msg);
  console.error(`  ✗ ${msg}`);
};
const warn = (msg) => {
  warnings++;
  console.warn(`  ! ${msg}`);
};

const source = readCatalog(config.source);
const partialTargets = config.partialTargets ?? [];
// Keys a full target may leave to English on purpose (ACA-2125 hosting texts wait for a native reader).
const fallback = config.fallbackToEnglish ?? { targets: [], keys: [] };
const fallbackPattern = fallback.pattern ? new RegExp(fallback.pattern) : null;
const hostingText = (target, key) =>
  (fallback.targets ?? []).includes(target) &&
  ((fallback.keys ?? []).includes(key) || (fallbackPattern?.test(source[key]) ?? false));
// Legal and consent texts a machine-translated catalogue leaves to the approved language (CTO ruling 29 Nov 2026).
const legal = config.legalTexts ?? { targets: [], patterns: [], keys: {}, except: {} };
const legalKeys = new Set(legalTextKeys(source, legal));
// legal-fallback.keys (ACA-2987): the keys the legal detector generates, plus the legalTexts ones,
// absent from every catalogue but the approved ones it names (en, ar). Read only where the package
// has the file (a test copy of this script may not); the package's own tests require it.
const legalFallbackFile = join(pkg, "legal-fallback.keys");
// The catalogues outside locales/ the detector scans too (legalNamespaces: the desktop app's own).
// Loaded only when the config names one (a test copy of this script may lack the generator).
const legalNamespaceReader = config.legalNamespaces
  ? await import(pathToFileURL(join(pkg, "scripts", "legal-fallback-keys.mjs")).href)
  : null;
const legalNamespaces = legalNamespaceReader?.readLegalNamespaces(config, pkg) ?? {};
const legalNamespaceSources = legalNamespaceReader?.namespaceSources(legalNamespaces) ?? {};
const legalFallback = existsSync(legalFallbackFile)
  ? await (async () => {
      const detector = await import(
        pathToFileURL(join(pkg, "src", "core", "check", "legal-detector.ts")).href
      );
      const file = detector.parseLegalFallbackKeys(readFileSync(legalFallbackFile, "utf8"));
      const generated = detector.legalFallbackKeys(
        source,
        detector.parseLegalReview(readJson("legal-detector.json")),
        [...legalKeys],
        legalNamespaceSources,
      );
      if (generated.join("\n") !== file.keys.join("\n"))
        error(
          "legal-fallback.keys is not the legal detector's output: run node packages/figentra/i18n/scripts/legal-fallback-keys.mjs --write",
        );
      // Each namespace's listed keys without the prefix (desktop → console.desktop.menu.privacy …).
      const byNamespace = Object.fromEntries(
        Object.keys(legalNamespaces).map((ns) => [ns, detector.legalFallbackKeysOf(file.keys, ns)]),
      );
      return { approved: file.approved, keys: new Set(file.keys), byNamespace };
    })()
  : null;
// Rule 5 for the legalNamespaces catalogues (the desktop app's own): a file that is not approved
// carries none of its namespace's listed keys, so the desktop app shows the approved English.
if (legalFallback !== null)
  for (const [ns, n] of Object.entries(legalNamespaces))
    for (const t of n.targets)
      if (!legalFallback.approved.includes(t.code))
        for (const k of legalFallback.byNamespace[ns] ?? [])
          if (Object.hasOwn(t.catalog, k))
            error(
              `${t.file}: carries the legal or consent text "${ns}:${k}" (legal-fallback.keys); remove it so the reader sees the approved English`,
            );
const approvedForLegal = (target) =>
  legalFallback !== null &&
  legalFallback.approved.includes(target.replace(/^.*\//, "").replace(/\.json$/, ""));
const listedLegal = (target, key) =>
  legalFallback !== null && !approvedForLegal(target) && legalFallback.keys.has(key);
const legalText = (target, key) =>
  ((legal.targets ?? []).includes(target) && legalKeys.has(key)) || listedLegal(target, key);
const fallsBack = (target, key) => hostingText(target, key) || legalText(target, key);
for (const file of [config.source, ...config.targets, ...partialTargets])
  for (const k of duplicateKeys(readFileSync(join(pkg, file), "utf8")))
    error(`${file}: duplicate key "${k}" (only the last value is kept)`);
// Parts: each part file is a catalogue of its own (no repeated key), and its keys are not also in the main file.
const parts = Object.keys(readPartsConfig(pkg).parts);
for (const file of [config.source, ...config.targets, ...partialTargets]) {
  const lang = languageOfFile(file);
  const main = readJson(file);
  for (const part of parts) {
    const rel = `assets/lang/${lang}/${part}.json`;
    if (!existsSync(partPath(pkg, lang, part))) {
      error(`${rel}: missing (every language has a file for every part; an empty one is {})`);
      continue;
    }
    for (const k of duplicateKeys(readFileSync(partPath(pkg, lang, part), "utf8")))
      error(`${rel}: duplicate key "${k}" (only the last value is kept)`);
    for (const k of Object.keys(readJson(rel)))
      if (k in main) error(`${file} and ${rel} both have "${k}" (a key lives in one file)`);
  }
}
console.log(`Catalogs (source ${config.source}, ${Object.keys(source).length} keys)`);
// A partial target (a language still being filled) may lack keys: the translator shows English for each
// one. Everything else (ICU syntax, arguments) is checked as for a full target, and the gap is reported
// as one line with the percent present. Move the file to `targets` when it is complete.
for (const target of [...config.targets, ...partialTargets]) {
  const partial = partialTargets.includes(target);
  const catalog = readCatalog(target);
  const r = compareCatalogs(source, catalog, { allowIdentical: config.allowIdentical });
  if (legalFallback !== null && !approvedForLegal(target))
    for (const k of legalFallback.keys)
      if (Object.hasOwn(catalog, k))
        error(
          `${target}: carries the legal or consent text "${k}" (legal-fallback.keys); remove it so the reader sees the approved English`,
        );
  if (partial) {
    const total = Object.keys(source).length;
    console.log(
      `  ${target}: ${total - r.missing.length} of ${total} keys present (${r.missing.length} fall back to English), ${r.untranslated.length} identical to English`,
    );
  } else {
    const kept = r.missing.filter((k) => fallsBack(target, k));
    for (const k of r.missing) if (!kept.includes(k)) error(`${target}: missing "${k}"`);
    const hosting = kept.filter((k) => hostingText(target, k)).length;
    const legalKept = kept.length - hosting;
    if (hosting)
      console.log(`  ${target}: ${hosting} hosting text(s) fall back to English (ACA-2125)`);
    if (legalKept)
      console.log(
        `  ${target}: ${legalKept} legal or consent text(s) show the approved language until sign-off`,
      );
  }
  for (const i of r.invalid)
    error(
      `${i.side === "source" ? config.source : target}: "${i.key}" is not valid ICU — ${i.error}`,
    );
  for (const m of r.argumentMismatch)
    error(
      `${target}: "${m.key}" uses {${m.target.join(", ")}}, the source uses {${m.source.join(", ")}}`,
    );
  for (const k of r.extra) warn(`${target}: "${k}" is not in the source (stale?)`);
  // Identical-to-English is only a smell where the language shares no words with English (Arabic, Russian);
  // French, Spanish, Portuguese and the like share many (Studio, Menu, Total), so `sharedWords` skips the warning.
  if (!partial && !(config.sharedWords ?? []).includes(target))
    for (const k of r.untranslated) warn(`${target}: "${k}" is identical to the source`);
}

/** Every non-test .ts/.tsx under a directory (repo-relative) — a whole app tree counts as shell. */
function sourceFilesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$|\.d\.ts$/.test(name))
        out.push(relative(root, p));
    }
  };
  if (existsSync(join(root, dir))) walk(join(root, dir));
  else warn(`${dir}: directory not found (moved? update check.config.json)`);
  return out;
}
// Dev-only screens (the kit gallery: redirects away outside __DEV__) show sample text, not product copy.
const devOnly = new Set(config.devOnlyFiles ?? []);
// Folders inside a shell tree that are not its screens (an app's Cloudflare Worker, which writes server-side HTML).
const notShell = (config.notShellDirs ?? []).map((entry) => `${entry.dir}/`);
const shellFiles = [
  ...new Set([...config.shellFiles, ...(config.shellDirs ?? []).flatMap(sourceFilesUnder)]),
].filter((f) => !devOnly.has(f) && !notShell.some((dir) => f.startsWith(dir)));

console.log(`Shell files (${shellFiles.length})`);
for (const file of shellFiles) {
  const path = join(root, file);
  if (!existsSync(path)) {
    warn(`${file}: not found (moved? update check.config.json)`);
    continue;
  }
  const text = readFileSync(path, "utf8");
  for (const hit of findHardcodedStrings(text, { allow: config.allow }))
    error(`${relative(root, path)}:${hit.line} hard-coded ${hit.kind}: "${hit.text}"`);
  for (const key of usedKeys(text))
    if (!(key in source)) error(`${file}: t("${key}") is not in ${config.source}`);
}

// Key directories: apps and packages whose screens are not a shell tree (no hard-coded-string rule) but whose literal t("key")
// calls must exist in their catalogue: en.json by default, or the catalogue the entry names (Oversight's own).
const catalogues = new Map([[config.source, source]]);
const catalogueOf = (path) => {
  if (!catalogues.has(path)) catalogues.set(path, readCatalog(path));
  return catalogues.get(path);
};
for (const entry of config.keyDirs ?? []) {
  const catalogue = catalogueOf(entry.source ?? config.source);
  const files = sourceFilesUnder(entry.dir);
  console.log(`Key files (${entry.dir}, ${entry.source ?? config.source}): ${files.length}`);
  for (const file of files)
    for (const key of usedKeys(readFileSync(join(root, file), "utf8")))
      if (!(key in catalogue))
        error(`${file}: t("${key}") is not in ${entry.source ?? config.source}`);
}

const argv = process.argv.slice(2);
if (argv.includes("--ratchet")) {
  // Loaded only here: the plain check also runs from a copy of this package (check-cli.test.ts).
  const {
    BASELINE_PATH,
    buildBaseline,
    compareToBaseline,
    ratchetProblems,
    readBaseline,
    readBaselineAt,
    render,
  } = await import(
    pathToFileURL(
      join(root, "packages/academorix/cli/src/core/scripts/deploy/locale-coverage-baseline.mjs"),
    ).href
  );
  const baseline = readBaseline(root);
  if (argv.includes("--write")) {
    try {
      const doc = buildBaseline({ previous: baseline, errors: errorLines });
      writeFileSync(join(root, BASELINE_PATH), render(doc));
      console.log(`\nwrote ${BASELINE_PATH}: ${doc.count} error(s), ${warnings} warning(s)`);
      process.exit(0);
    } catch (e) {
      console.error(`\n${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    }
  }
  const at = argv.indexOf("--base");
  const base = at >= 0 && argv[at + 1] ? readBaselineAt(argv[at + 1], root) : null;
  const { newErrors, fixed } = compareToBaseline({ baseline, errors: errorLines });
  const problems = ratchetProblems({ baseline, errors: errorLines, base });
  console.log(
    `\nlocale-coverage ratchet: ${errors} error(s), baseline ${baseline?.count ?? "missing"}, ${newErrors.length} new, ${fixed.length} fixed, ${warnings} warning(s)`,
  );
  for (const p of problems) console.error(`  ✗ ${p}`);
  if (fixed.length && !problems.length)
    console.log(
      `  ${fixed.length} known error(s) fixed: run \`pnpm academorix check locale-baseline --write\` to lower the baseline.`,
    );
  process.exit(problems.length ? 1 : 0);
}
console.log(
  errors ? `\n${errors} error(s), ${warnings} warning(s)` : `\nOK — ${warnings} warning(s)`,
);
process.exit(errors ? 1 : 0);
