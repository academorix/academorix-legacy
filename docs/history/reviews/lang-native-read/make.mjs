#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Writes the glossary sheets: docs/history/reviews/lang-native-read/glossary/<code>.csv, one per language.
 *
 *   node docs/history/reviews/lang-native-read/make.mjs [--lang ar,ru,hi|all]
 *
 * Three parts in each sheet:
 *   BRAND  names that stay in Latin script (glossary.json "keep")
 *   TERM   product words: the approved Arabic / Russian word where a repo source gives one, and for
 *          every language what the app catalog already uses (the most common translation of that
 *          exact word), so the reader confirms one word per concept
 *   SPORT  the sport words each sport registry entry gives (event, venue, squad ...), with the
 *          Arabic and Russian overlay of apps/web/lib/marketing/sport-terms.ts
 * The reader fills "agreed word" and "OK / Fix". Facts only: nothing is invented here.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { GLOSSARY, LANGS, ROOT, loadCatalog, pickLangs, seenTerms, toCsv } from "./lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** `{ sportKey: { name, terminology } }` read from the registry source (no import: it needs installs). */
export function sportRegistry() {
  const text = readFileSync(join(ROOT, "packages/academorix/domain/src/sports.ts"), "utf8");
  const out = {};
  const re = /^ {4}key: "(\w+)",\n {4}name: "([^"]+)"[\s\S]*?terminology: \{([\s\S]*?)\n {4}\},/gm;
  for (const m of text.matchAll(re)) {
    const terms = Object.fromEntries(
      [...m[3].matchAll(/(\w+): "([^"]*)"/g)].map((x) => [x[1], x[2]]),
    );
    out[m[1]] = { name: m[2], terminology: terms };
  }
  return out;
}

/** The Arabic / Russian overlay of `sport-terms.ts`. */
export function sportOverlay(which) {
  const text = readFileSync(join(ROOT, "apps/web/lib/marketing/sport-terms.ts"), "utf8");
  const start = text.indexOf(`const ${which}: Record<SportKey, Words> = {`);
  const end = text.indexOf("\n};", start);
  const body = text.slice(start, end);
  const out = {};
  for (const m of body.matchAll(/^ {2}(\w+): \{([\s\S]*?)\n {2}\},/gm))
    out[m[1]] = Object.fromEntries(
      [...m[2].matchAll(/(\w+): "([^"]*)"/g)].map((x) => [x[1], x[2]]),
    );
  return out;
}

const H = [
  "part",
  "English",
  "approved or current word",
  "app catalog uses",
  "agreed word (reader)",
  "OK / Fix",
  "source or note",
];

export function glossaryRows(lang) {
  const en = loadCatalog("en");
  const seen = seenTerms(lang.code, loadCatalog(lang.code), en);
  const rows = [];
  for (const k of GLOSSARY.keep)
    rows.push({
      part: "BRAND",
      English: k.en,
      "approved or current word": k.en,
      "app catalog uses": "",
      "agreed word (reader)": "",
      "OK / Fix": "",
      "source or note": `Keep as is. ${k.note}`,
    });
  for (const t of GLOSSARY.terms) {
    const approved = lang.code === "ar" ? t.ar : lang.code === "ru" ? t.ru : "";
    const s = seen[t.en];
    rows.push({
      part: "TERM",
      English: t.en,
      "approved or current word": approved ?? "",
      "app catalog uses": s ? `${s.word} (x${s.n})` : "",
      "agreed word (reader)": "",
      "OK / Fix": "",
      "source or note": [
        approved ? t.source : "",
        (!t.noteLang || t.noteLang === lang.code ? t.note : "") ?? "",
        approved || s ? "" : "TO CONFIRM: no word in the repo yet",
      ]
        .filter(Boolean)
        .join(" "),
    });
  }
  const reg = sportRegistry();
  const overlay =
    lang.code === "ar" ? sportOverlay("AR") : lang.code === "ru" ? sportOverlay("RU") : {};
  for (const [key, s] of Object.entries(reg)) {
    for (const [term, english] of Object.entries(s.terminology)) {
      const cur = overlay[key]?.[term] ?? "";
      rows.push({
        part: "SPORT",
        English: `${s.name} / ${term}: ${english}`,
        "approved or current word": cur,
        "app catalog uses": "",
        "agreed word (reader)": "",
        "OK / Fix": "",
        "source or note": cur
          ? "apps/web/lib/marketing/sport-terms.ts"
          : lang.code === "ar" || lang.code === "ru"
            ? "TO CONFIRM: no word in sport-terms.ts"
            : "No overlay: the site shows the English term for this language until a word is agreed",
      });
    }
  }
  return rows;
}

function main() {
  const dir = join(HERE, "glossary");
  mkdirSync(dir, { recursive: true });
  for (const lang of pickLangs()) {
    const rows = glossaryRows(lang);
    writeFileSync(join(dir, `${lang.code}.csv`), toCsv(H, rows));
    console.log(`${lang.code}: ${rows.length} glossary rows`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
export { LANGS };
