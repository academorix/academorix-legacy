#!/usr/bin/env node
/**
 * Legal and consent text in the landing's on-demand dictionaries (CTO rulings of 29 Nov 2026,
 * ACA-2837): a language with no native review recorded in `@academorix/i18n`
 * (`definitions/locales.ts`, `legalTextWords` "approved") never carries it, so the visitor reads the
 * approved English.
 *
 *   node scripts/land-legal.mjs                  check: exit 1 when a file still carries a legal entry
 *   node scripts/land-legal.mjs --write          strip them from public/i18n/<code>.json
 *   node scripts/land-legal.mjs --write --lang de,tr   only these languages
 *
 * A legal entry (`isLegalEntry`, `src/constants/marketing/content/legal-strings.constant.ts`) is one whose English the
 * snapshot uses only as legal or consent text (`LANDING_LEGAL_TEXTS` and the pinned legal pages), or
 * one that says where academy data is hosted (`check.config.json` `fallbackToEnglish.pattern`). The
 * twelve JSON languages are written by `land-i18n-assemble.mjs`, which runs this with `--write`
 * after it; Arabic and Russian by `gen-dictionary-assets.mjs`, which applies the same filter.
 * Which languages: read from the review records, never listed here. The test is
 * `land-legal.test.mjs`. Needs Node's type transform and re-runs itself with it when started without.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TRANSFORM = "--experimental-transform-types";
const CHECK_CONFIG = join(
  WEB,
  "..",
  "..",
  "..",
  "packages",
  "figentra",
  "i18n",
  "check.config.json",
);

/** The shared data-hosting pattern (`check.config.json` `fallbackToEnglish.pattern`, ACA-2125). */
export function hostingPattern() {
  const config = JSON.parse(readFileSync(CHECK_CONFIG, "utf8"));
  return new RegExp(config.fallbackToEnglish.pattern);
}

/** The landing adapter (TypeScript, read through the type transform). */
export async function landingLegal() {
  await import("../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs");
  const content = join(WEB, "src", "constants", "marketing", "content");
  const [strings, text, dictionaries, locale] = await Promise.all([
    import(join(content, "legal-strings.constant.ts")),
    import(join(content, "legal-text.constant.ts")),
    import(join(content, "dictionaries.constant.ts")),
    import(join(WEB, "src", "functions", "i18n", "locale.function.ts")),
  ]);
  return { ...strings, ...text, toDictionary: dictionaries.toDictionary, ...locale };
}

/**
 * `(locale, dict) => dict` as the language serves it: without its legal entries when it shows the
 * approved English, unchanged with a native review recorded (Arabic). `gen-dictionary-assets.mjs`
 * writes Arabic and Russian through it.
 */
export async function legalFilter() {
  const L = await landingLegal();
  const legalOnly = L.legalOnlyTexts();
  const hosting = hostingPattern();
  return (locale, dict) =>
    L.legalWordsOf(locale) === "approved" ? L.withoutLegalEntries(dict, legalOnly, hosting) : dict;
}

/**
 * The file text of a dictionary asset, `{ strings, marks, scoped? }` (`scoped`, a section's own
 * words by section type, only when the dictionary has any; every language of `public/i18n` reads
 * the same; `gen-dictionary-assets.mjs` writes Arabic and Russian with it).
 */
export function renderAsset(dict) {
  const scoped = dict.scoped && Object.keys(dict.scoped).length ? { scoped: dict.scoped } : {};
  return `${JSON.stringify({ strings: dict.strings, marks: dict.marks, ...scoped }, null, 2)}\n`;
}

/** Where an asset language's dictionary is. */
export const assetFile = (code) => join(WEB, "public", "i18n", `${code}.json`);

/**
 * `{ code, path, text, left }` for every on-demand language that shows the approved English (or
 * only `langs`): its file without legal entries, and how many it carries now.
 */
export async function strippedAssets(langs) {
  const L = await landingLegal();
  const legalOnly = L.legalOnlyTexts();
  const hosting = hostingPattern();
  const machine = new Set(L.machineLandingLocales());
  const out = [];
  for (const code of L.ASSET_LOCALES) {
    if (!machine.has(code) || (langs && !langs.includes(code))) continue;
    const path = assetFile(code);
    const dict = L.toDictionary(JSON.parse(readFileSync(path, "utf8")));
    if (!dict) throw new Error(`public/i18n/${code}.json is not a dictionary`);
    out.push({
      code,
      path,
      text: renderAsset(L.withoutLegalEntries(dict, legalOnly, hosting)),
      left: L.legalEntriesLeft(dict, legalOnly, hosting).length,
    });
  }
  return out;
}

async function main() {
  const write = process.argv.includes("--write");
  const at = process.argv.indexOf("--lang");
  const langs = at >= 0 ? process.argv[at + 1]?.split(",") : undefined;
  const dirty = [];
  for (const { code, path, text, left } of await strippedAssets(langs)) {
    if (readFileSync(path, "utf8") === text) continue;
    if (write) {
      writeFileSync(path, text);
      console.log(
        `public/i18n/${code}.json: ${left} legal entr${left === 1 ? "y" : "ies"} removed`,
      );
    } else dirty.push(`${code} (${left})`);
  }
  if (dirty.length) {
    console.error(
      `Legal or consent text in a language with no native review recorded: ${dirty.join(", ")}. Run node scripts/land-legal.mjs --write`,
    );
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.execArgv.includes(TRANSFORM)) await main();
  else {
    // Same rule as gen-dictionary-assets.mjs: the pinned Node has the flag; a newer one runs on mise's.
    const flags = [TRANSFORM, "--no-warnings=ExperimentalWarning"];
    const pinned = process.allowedNodeEnvironmentFlags.has(TRANSFORM);
    const args = [...flags, fileURLToPath(import.meta.url), ...process.argv.slice(2)];
    const r = pinned
      ? spawnSync(process.execPath, args, { stdio: "inherit" })
      : spawnSync("mise", ["exec", "--", "node", ...args], { stdio: "inherit" });
    process.exit(r.status ?? 1);
  }
}
