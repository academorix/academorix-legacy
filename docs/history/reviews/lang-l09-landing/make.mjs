#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * ACA-1384 (LANG-L09): native read sheets for the landing dictionaries, one per language.
 *
 *   node --no-warnings docs/history/reviews/lang-l09-landing/make.mjs [--lang ar,ru,hi|all]   write sheets/<code>.csv + dead-keys.csv
 *   node docs/history/reviews/lang-l09-landing/make.mjs --status                              count OK / Fix / open in sheets/
 *   node docs/history/reviews/lang-l09-landing/make.mjs --ingest <returned.csv> --lang ar     write fixes/<code>.json
 *
 * Source: apps/web/public/i18n/<code>.json, `{ strings: { "<English>": "<translation>" } }`.
 * The dictionaries are keyed by the exact English text. "The current English" is the key set of the
 * Arabic dictionary: `apps/web/scripts/locale-parity.test.mjs` keeps Arabic and Russian equal to the
 * English the site renders, and `gen-dictionary-assets.mjs --check` keeps the two JSON files equal to
 * their TypeScript. (The exact export, `land-i18n-missing.mjs`, needs `pnpm install`; run it to
 * confirm the lists below before the Sanity import.)
 *
 *   MISSING rows   English with no translation yet: translate first, then read (the sheet lists them last)
 *   dead-keys.csv  entries a dictionary holds that the current English no longer has
 * The "where it shows" column is the content file that holds the English text (first match).
 * Needs no install: Node 22.18+ is enough.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ROOT,
  LANGS,
  arg,
  flagsFor,
  hintFor,
  literalIndex,
  loadCatalog,
  loadDictionary,
  parseCsv,
  pickLangs,
  readReturned,
  seenTerms,
  stringId,
  tally,
  toCsv,
} from "../lang-native-read/lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SHEETS = join(HERE, "sheets");

export const HEADERS = [
  "id",
  "part",
  "English",
  "current translation",
  "flags",
  "where it shows",
  "glossary hint",
  "OK / Fix",
  "change to",
  "reader note",
];

/** Parts that carry more risk, with the reader note they get. Order = reading order of the sheet. */
const PART_RULES = [
  {
    part: "1 safety and trust",
    re: /\/(safety|trust|verification)\.ts$/,
    note: "Safeguarding and trust claims: keep the meaning exact.",
  },
  {
    part: "2 legal",
    re: /\/(legal|legal-v1\.generated)\.ts$/,
    note: "Legal text: counsel owns the meaning; the reader checks the language only.",
  },
  {
    part: "3 pricing and plans",
    re: /\/(pricing|addons[\w-]*|founding)\.ts$/,
    note: "Money: amounts and plan names must match the English exactly.",
  },
];
/** The sheet part of a content file: a risk group, else "4 <page name>" (the file's name), else "5 unplaced". */
function partOf(file) {
  const hit = PART_RULES.find((r) => r.re.test(`/${file}`));
  if (hit) return hit;
  if (!file)
    return {
      part: "5 unplaced",
      note: "No content file holds this exact text (built in code or joined from pieces).",
    };
  return { part: `4 ${file.split("/").pop().replace(/\.ts$/, "")}`, note: "" };
}

/** Current English: the Arabic dictionary's keys, in its (content) order. */
const currentEnglish = () => Object.keys(loadDictionary(LANGS.find((l) => l.code === "ar")));

export function buildRows(lang, ctx) {
  const dict = loadDictionary(lang);
  const rows = [];
  for (const english of ctx.english) {
    const tr = Object.hasOwn(dict, english) ? dict[english] : "";
    const where = ctx.where.get(english) ?? "";
    const p = partOf(where);
    rows.push({
      id: stringId(english),
      part: p.part,
      English: english,
      "current translation": tr,
      flags: flagsFor(english, tr),
      "where it shows": where,
      "glossary hint": hintFor(english, lang.code, ctx.seen[lang.code]),
      "reader note": p.note,
    });
  }
  const rank = (r) => (r.flags.includes("MISSING") ? 1 : 0);
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.r.part.localeCompare(b.r.part) || a.i - b.i)
    .map((x) => x.r);
}

function main() {
  if (arg("status")) return status();
  if (arg("ingest")) return ingest();
  mkdirSync(SHEETS, { recursive: true });
  const english = currentEnglish();
  const set = new Set(english);
  // English files first (content/docs, content/library ...); the Arabic and Russian files only as the fallback.
  const content = join(ROOT, "apps/web/lib/marketing/content");
  const englishDirs = readdirSync(content, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !["ar", "ru"].includes(d.name))
    .map((d) => join(content, d.name));
  const where = literalIndex(englishDirs);
  for (const [k, v] of literalIndex([join(ROOT, "apps/web/lib/marketing")]))
    if (!where.has(k)) where.set(k, v);
  const en = loadCatalog("en");
  const seen = Object.fromEntries(
    LANGS.map((l) => [l.code, seenTerms(l.code, loadCatalog(l.code), en)]),
  );
  const dead = new Map();
  for (const lang of pickLangs()) {
    const rows = buildRows(lang, { english, where, seen });
    writeFileSync(join(SHEETS, `${lang.code}.csv`), toCsv(HEADERS, rows));
    const t = tally(rows);
    console.log(
      `${lang.code}: ${t.rows} rows, ${t.missing} to translate first, ${t.same} same as English, ${t.placeholder} placeholder checks, ${t.numbers} number checks`,
    );
  }
  for (const lang of LANGS) {
    for (const k of Object.keys(loadDictionary(lang)))
      if (!set.has(k)) dead.set(k, [...(dead.get(k) ?? []), lang.code]);
  }
  const deadRows = [...dead].map(([k, langs]) => ({
    English: k,
    "in languages": langs.join(" "),
    count: langs.length,
  }));
  writeFileSync(join(HERE, "dead-keys.csv"), toCsv(["English", "in languages", "count"], deadRows));
  console.log(
    `dead-keys.csv: ${deadRows.length} English texts held by a dictionary but not in the current English`,
  );
}

function status() {
  for (const lang of LANGS) {
    const p = join(SHEETS, `${lang.code}.csv`);
    if (!existsSync(p)) continue;
    const r = readReturned(readFileSync(p, "utf8"));
    console.log(`${lang.code}\t${r.rows} rows\tOK ${r.ok}\tFix ${r.fix}\topen ${r.open}`);
  }
}

/** A returned sheet to `fixes/<code>.json`, `{ "<English>": "<change to>" }`: the dictionary's own shape. */
function ingest() {
  const lang = pickLangs()[0];
  const rows = parseCsv(readFileSync(arg("ingest"), "utf8"));
  const fixes = {};
  let noText = 0;
  for (const r of rows) {
    const v = (r["OK / Fix"] ?? "").trim().toLowerCase();
    const to = (r["change to"] ?? "").trim();
    if (v === "fix" || (!v && to)) {
      if (to) fixes[r.English] = to;
      else noText++;
    }
  }
  mkdirSync(join(HERE, "fixes"), { recursive: true });
  writeFileSync(join(HERE, "fixes", `${lang.code}.json`), `${JSON.stringify(fixes, null, 1)}\n`);
  console.log(
    `${lang.code}: ${Object.keys(fixes).length} fixes with text, ${noText} marked Fix without text`,
  );
  console.log(
    lang.code === "ar" || lang.code === "ru"
      ? "Merge into apps/web/lib/marketing/content/<code>/ (TypeScript), then run gen-dictionary-assets.mjs."
      : "Merge into apps/web/public/i18n/<dict>.json under strings (or re-run land-i18n-assemble.mjs).",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
