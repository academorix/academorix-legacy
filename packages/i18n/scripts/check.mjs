#!/usr/bin/env node
/*
 * i18n check — `pnpm --filter @academorix/i18n check`.
 *   1. every key of the source catalog exists in each target catalog, with the same ICU
 *      arguments and valid syntax (stale extra keys and untranslated copies are warnings);
 *   2. the shell files listed in check.config.json have no hard-coded user-facing strings;
 *   3. every literal key those files pass to t() exists in the source catalog.
 * Exit 1 on any error. Node 24 runs the TS module directly (type stripping).
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { compareCatalogs, findHardcodedStrings, usedKeys } from "../src/check/check.ts";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(pkg, "..", "..");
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
  for (const k of r.untranslated) warn(`${target}: "${k}" is identical to the source`);
}

console.log(`Shell files (${config.shellFiles.length})`);
for (const file of config.shellFiles) {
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
