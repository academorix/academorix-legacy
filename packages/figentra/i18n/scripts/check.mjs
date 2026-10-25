#!/usr/bin/env node
/*
 * i18n check — `pnpm --filter @academorix/i18n check`.
 *   1. every key of the source catalog exists in each target catalog, with the same ICU
 *      arguments and valid syntax (stale extra keys and untranslated copies are warnings);
 *   2. the shell files listed in check.config.json have no hard-coded user-facing strings;
 *   3. every literal key those files pass to t() exists in the source catalog;
 *   4. no catalog repeats a key (JSON.parse would silently keep the last one);
 *   5. namespaced catalogs (locales/<lang>/<ns>.json, e.g. server) are complete in ar and ru.
 * A Russian value identical to English (outside allowIdentical) is an error.
 * Exit 1 on any error. Node 24 runs the TS module directly (type stripping).
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  compareCatalogs,
  duplicateKeys,
  findHardcodedStrings,
  usedKeys,
} from "../src/check/check.ts";
import { serverTextArguments } from "../src/core/server-text.ts";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(pkg, "..", "..", "..");
const config = JSON.parse(readFileSync(join(pkg, "check.config.json"), "utf8"));
const readJson = (p) => JSON.parse(readFileSync(join(pkg, p), "utf8"));

let errors = 0;
let warnings = 0;
const error = (msg) => {
  errors++;
  console.error(`  ✗ ${msg}`);
};
const warn = (msg) => {
  warnings++;
  console.warn(`  ! ${msg}`);
};

const source = readJson(config.source);
for (const file of [config.source, ...config.targets])
  for (const k of duplicateKeys(readFileSync(join(pkg, file), "utf8")))
    error(`${file}: duplicate key "${k}" (only the last value is kept)`);
console.log(`Catalogs (source ${config.source}, ${Object.keys(source).length} keys)`);
for (const target of config.targets) {
  const r = compareCatalogs(source, readJson(target), { allowIdentical: config.allowIdentical });
  for (const k of r.missing) error(`${target}: missing "${k}"`);
  for (const i of r.invalid)
    error(
      `${i.side === "source" ? config.source : target}: "${i.key}" is not valid ICU — ${i.error}`,
    );
  for (const m of r.argumentMismatch)
    error(
      `${target}: "${m.key}" uses {${m.target.join(", ")}}, the source uses {${m.source.join(", ")}}`,
    );
  for (const k of r.extra) warn(`${target}: "${k}" is not in the source (stale?)`);
  // Russian is a full day-one language (2026-10-25): an English copy in it is an error.
  for (const k of r.untranslated)
    (target.includes("ru") ? error : warn)(`${target}: "${k}" is identical to the source`);
}

// Namespaced catalogs (locales/<lang>/<ns>.json): server = English sentences services emit,
// matched by localizeServerText; `{pN}` slots, not ICU — a translation may drop a slot (an
// English plural "s"), never invent one.
for (const [ns, opts] of Object.entries(config.namespaces ?? {})) {
  if (ns.startsWith("$")) continue;
  const src = readJson(`locales/en/${ns}.json`);
  const allow = new Set(opts.allowIdentical ?? []);
  console.log(`Namespace ${ns} (${Object.keys(src).length} keys)`);
  for (const lang of ["ar", "ru"]) {
    const file = `locales/${lang}/${ns}.json`;
    for (const k of duplicateKeys(readFileSync(join(pkg, file), "utf8")))
      error(`${file}: duplicate key "${k}"`);
    const tgt = readJson(file);
    for (const [k, en] of Object.entries(src)) {
      const t = tgt[k];
      if (typeof t !== "string" || !t.trim()) error(`${file}: missing "${k}"`);
      else {
        const known = new Set(serverTextArguments(en));
        const unknown = serverTextArguments(t).filter((a) => !known.has(a));
        if (unknown.length)
          error(`${file}: "${k}" uses {${unknown.join(", ")}} the source does not`);
        if (t === en && !allow.has(k))
          (lang === "ru" ? error : warn)(`${file}: "${k}" is identical to the source`);
      }
    }
    for (const k of Object.keys(tgt)) if (!(k in src)) warn(`${file}: "${k}" is not in the source`);
  }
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
const shellFiles = [
  ...new Set([...config.shellFiles, ...(config.shellDirs ?? []).flatMap(sourceFilesUnder)]),
];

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

console.log(
  errors ? `\n${errors} error(s), ${warnings} warning(s)` : `\nOK — ${warnings} warning(s)`,
);
process.exit(errors ? 1 : 0);
