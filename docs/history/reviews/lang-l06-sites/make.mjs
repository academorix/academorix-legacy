#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * ACA-1381 (LANG-L06): native read sheets for academy sites and the site editor, one per language.
 *
 *   node --no-warnings docs/history/reviews/lang-l06-sites/make.mjs [--lang ar,ru,hi|all]   write sheets/<code>.csv
 *   node docs/history/reviews/lang-l06-sites/make.mjs --status                              count OK / Fix / open in sheets/
 *   node docs/history/reviews/lang-l06-sites/make.mjs --ingest <returned.csv> --lang ar     write fixes/<code>.json
 *
 * Two parts, from the real sources (needs no install; Node 22.18+ strips the types itself):
 *   FRAME   the words an academy site says itself: apps/sites/lib/labels.ts and v2-labels.ts.
 *           Only en, ar and ru exist in code (SiteLocale = en | ar | ru). For the other twelve the
 *           sheet pre-fills a word only when the landing dictionary has that exact English text,
 *           and says so in the "source" column.
 *   EDITOR  the console website editor and its settings: the catalog keys console.website.*,
 *           console.settings.website.*, console.onb.website.*, settings.item.website*,
 *           console.settings.domains.*. Translations come from the language's own catalog.
 * Academy content (page text, news, names) is the academy's own and is not on these sheets.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  ROOT,
  LANGS,
  arg,
  flagsFor,
  hintFor,
  keyUsageIndex,
  loadCatalog,
  loadDictionary,
  pickLangs,
  readReturned,
  seenTerms,
  tally,
  toCsv,
} from "../lang-native-read/lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SHEETS = join(HERE, "sheets");

export const HEADERS = [
  "id",
  "area",
  "English",
  "current translation",
  "source",
  "flags",
  "where it shows",
  "glossary hint",
  "OK / Fix",
  "change to",
  "reader note",
];

const EDITOR_KEYS =
  /^(console\.website\.|console\.settings\.website\.|console\.onb\.website\.|settings\.item\.website|console\.settings\.domains\.)/;

/** Which part of the editor a catalog key belongs to, in words. */
function areaOf(key) {
  const p = key.split(".");
  if (key.startsWith("console.website.")) return `Editor > ${p[2] ?? ""}`;
  if (key.startsWith("console.settings.website.")) return `Settings > Website > ${p[3] ?? ""}`;
  if (key.startsWith("console.onb.website.")) return "Onboarding > website step";
  if (key.startsWith("settings.item.website")) return "Settings list > Website";
  if (key.startsWith("console.settings.domains.")) return "Settings > Domains";
  return p.slice(0, 3).join(".");
}

async function frameStrings() {
  const [{ LABELS }, { V2_LABELS }] = await Promise.all([
    import(pathToFileURL(join(ROOT, "apps/sites/lib/labels.ts")).href),
    import(pathToFileURL(join(ROOT, "apps/sites/lib/v2-labels.ts")).href),
  ]);
  const flat = (o, p) =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "object" ? flat(v, `${p}.${k}`) : [[`${p}.${k}`, v]],
    );
  const get = (code) => {
    const c = code === "ar" || code === "ru" ? code : "en";
    return Object.fromEntries([
      ...flat(LABELS[c], "sites.frame"),
      ...flat(V2_LABELS[c], "sites.v2"),
    ]);
  };
  return { en: get("en"), get };
}

/** First apps/sites file that reads a frame label, e.g. `labels.skip` or `l.eventBook`. */
function frameUsage(key) {
  const leaf = key.split(".").pop();
  const dir = join(ROOT, "apps/sites");
  const hits = [];
  const walk = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      if (n.name === "node_modules" || n.name.startsWith(".")) continue;
      const p = join(d, n.name);
      if (n.isDirectory()) walk(p);
      else if (
        /\.tsx?$/.test(n.name) &&
        !/\.test\./.test(n.name) &&
        p !== join(dir, "lib/labels.ts") &&
        p !== join(dir, "lib/v2-labels.ts")
      )
        hits.push(p);
    }
  };
  walk(dir);
  const re = new RegExp(`\\.${leaf}\\b`);
  const f = hits.find((p) => re.test(readFileSync(p, "utf8")));
  return f ? relative(ROOT, f) : "";
}

export async function buildRows(lang, shared) {
  const { enFrame, frameOf, usage, enCat, seen } = shared;
  const cat = loadCatalog(lang.code);
  const dict = lang.code === "ar" || lang.code === "ru" ? {} : loadDictionary(lang);
  const rows = [];
  const frame = frameOf(lang.code);
  for (const [key, english] of Object.entries(enFrame)) {
    const tr = lang.code === "ar" || lang.code === "ru" ? frame[key] : (dict[english] ?? "");
    const source =
      lang.code === "ar" || lang.code === "ru"
        ? "site code (labels.ts)"
        : tr
          ? "landing dictionary, exact English"
          : "none yet";
    rows.push({
      id: key,
      area: key.startsWith("sites.v2")
        ? "Site frame > redesigned site"
        : "Site frame > classic site",
      English: english,
      "current translation": tr,
      source,
      flags: flagsFor(english, tr),
      "where it shows": usage(key),
      "glossary hint": hintFor(english, lang.code, seen),
    });
  }
  for (const [key, english] of Object.entries(enCat)) {
    if (!EDITOR_KEYS.test(key)) continue;
    const tr = cat[key] ?? "";
    rows.push({
      id: key,
      area: areaOf(key),
      English: english,
      "current translation": tr,
      source: tr ? `app catalog (${lang.catalog})` : "none yet",
      flags: flagsFor(english, tr),
      "where it shows": usage.keys(key),
      "glossary hint": hintFor(english, lang.code, seen),
    });
  }
  return rows;
}

async function main() {
  if (arg("status")) return status();
  if (arg("ingest")) return ingest();
  mkdirSync(SHEETS, { recursive: true });
  const enCat = loadCatalog("en");
  const { en: enFrame, get: frameOf } = await frameStrings();
  const keys = keyUsageIndex([join(ROOT, "apps/console/src")]);
  const usage = Object.assign((k) => frameUsage(k), { keys });
  for (const lang of pickLangs()) {
    const seen = seenTerms(lang.code, loadCatalog(lang.code), enCat);
    const rows = await buildRows(lang, { enFrame, frameOf, usage, enCat, seen });
    writeFileSync(join(SHEETS, `${lang.code}.csv`), toCsv(HEADERS, rows));
    const t = tally(rows);
    console.log(
      `${lang.code}: ${t.rows} rows, ${t.missing} to translate first, ${t.same} same as English, ${t.placeholder} placeholder checks`,
    );
  }
}

function status() {
  for (const lang of LANGS) {
    const p = join(SHEETS, `${lang.code}.csv`);
    if (!existsSync(p)) continue;
    const r = readReturned(readFileSync(p, "utf8"));
    console.log(`${lang.code}\t${r.rows} rows\tOK ${r.ok}\tFix ${r.fix}\topen ${r.open}`);
  }
}

function ingest() {
  const file = arg("ingest");
  const lang = pickLangs()[0];
  const r = readReturned(readFileSync(file, "utf8"));
  mkdirSync(join(HERE, "fixes"), { recursive: true });
  writeFileSync(join(HERE, "fixes", `${lang.code}.json`), `${JSON.stringify(r.fixes, null, 1)}\n`);
  console.log(
    `${lang.code}: ${r.fix} fixes (${Object.keys(r.fixes).length} with text), ${r.fixWithoutText.length} marked Fix without text, ${r.open} still open`,
  );
  console.log(
    "Keys starting console., settings. or mobile. go into the language's catalog file; keys starting sites. go into apps/sites/lib/labels.ts / v2-labels.ts.",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
