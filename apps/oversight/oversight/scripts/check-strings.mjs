#!/usr/bin/env node
/*
 * Oversight strings (AGENTS.md "Strings", the repo's i18n rules applied to the module catalogue):
 *
 *   1. English and Arabic hold the same keys, and each message keeps the same {values}. Every
 *      other language's file that exists (the translation run adds them) holds a subset of
 *      English's keys, with the same values, valid plural categories for the language and the
 *      same select options (`packages/figentra/i18n/scripts/oversight-catalogs-lib.mjs`).
 *   2. Every key the app names exists (literal keys, and the fixed prefix of a built key).
 *   3. No screen writes a word of one jurisdiction: such words come from the authority's profile
 *      (`useI18n()` fills them in). The catalogue itself may not hold them either.
 *   4. No user-facing text is written in a screen: JSX text and the text props
 *      (aria-label, title, placeholder, alt, label) are catalogue messages.
 *   5. The `@production` wordings of the catalogue are sound (`scripts/mode-catalogue.mjs`): each has its key,
 *      the same {values}, no demo word, and Arabic has exactly the ones English has.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  LANGUAGES,
  checkCatalogue,
  describe,
} from "../../../../packages/figentra/i18n/scripts/oversight-catalogs-lib.mjs";
import { modeCatalogueProblems, PRODUCTION_SUFFIX } from "./mode-catalogue.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const locales = join(app, "../../../packages/figentra/i18n/assets/lang");
const en = JSON.parse(readFileSync(join(locales, "en/oversight.json"), "utf8"));
const ar = JSON.parse(readFileSync(join(locales, "ar/oversight.json"), "utf8"));
const findings = [];

// 1. parity
// The named values, read with the ICU parser: a select or plural branch whose words are a bare
// `{on}` / `{off}` is text, not a value. A message that does not parse falls back to the pattern.
const values = (m) => {
  try {
    return [...describe(m).args.keys()].sort();
  } catch {
    return [
      ...new Set([...m.matchAll(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,}]/g)].map((x) => x[1])),
    ].sort();
  }
};
for (const key of Object.keys(en)) {
  if (!(key in ar)) findings.push(`ar is missing ${key}`);
  else {
    // Plural branches differ by language; compare the names of the values only.
    const a = values(en[key]);
    const b = values(ar[key]);
    const terms =
      /^(the)?(Licen[cs]e[sd]?|licen[cs]e[sd]?|licensing|Inspections?|inspections?|Inspectors?|inspectors?|Cases?|cases?|Warnings?|warnings?|Area|Areas|area|areas|Unit|Units|unit|units)$/;
    const own = (list) => list.filter((v) => !terms.test(v));
    if (own(a).join() !== own(b).join())
      findings.push(
        `${key}: values differ (en: ${own(a).join(", ") || "none"}; ar: ${own(b).join(", ") || "none"})`,
      );
  }
}
for (const key of Object.keys(ar)) if (!(key in en)) findings.push(`en is missing ${key}`);

// 5. the production wordings (keys `X@production`)
for (const [code, catalogue] of [
  ["en", en],
  ["ar", ar],
])
  for (const problem of modeCatalogueProblems(catalogue)) findings.push(`${code} ${problem}`);
for (const key of Object.keys(en))
  if (key.endsWith(PRODUCTION_SUFFIX) && !(key in ar))
    findings.push(`ar is missing the production wording ${key}`);

// The other thirteen languages: any part of the catalogue, and what is there is right.
const others = {};
for (const code of LANGUAGES) {
  const file = join(locales, code, "oversight.json");
  if (code === "en" || code === "ar" || !existsSync(file)) continue;
  others[code] = JSON.parse(readFileSync(file, "utf8"));
  findings.push(...checkCatalogue(en, others[code], code).errors);
}

// 3. jurisdiction words (also checked in the catalogue)
const PLACE_WORDS =
  /\b(emirates?|UAE|Dubai|Abu Dhabi|Sharjah|Ajman|Fujairah|UAE PASS|Nafath|eIDAS|AED|dirhams?|999|911|112|Lisboa|Lisbon|Porto|Faro|Set[úu]bal|Leiria|Aveiro|Viana do Castelo|Algarve|Alc[áa]cer|Alcoutim|Aljezur|Melga[çc]o|Sobral|Gr[âa]ndola|Paredes de Coura|Monchique|Albufeira|Loul[ée]|Olh[ãa]o|Sintra)\b/i;
const AR = "[\\u0600-\\u06FF]";
const PLACE_WORDS_AR = new RegExp(
  `(?<!${AR})(الإمارات|الإمارة|إمارة|دبي|أبوظبي|الشارقة|درهم)(?!${AR})`,
);
for (const [key, message] of Object.entries(en))
  if (PLACE_WORDS.test(message))
    findings.push(`en ${key}: a jurisdiction's word belongs to the profile`);
for (const [key, message] of Object.entries(ar))
  if (PLACE_WORDS_AR.test(message) || PLACE_WORDS.test(message))
    findings.push(`ar ${key}: a jurisdiction's word belongs to the profile`);
for (const [code, catalogue] of Object.entries(others))
  for (const [key, message] of Object.entries(catalogue))
    if (PLACE_WORDS.test(message))
      findings.push(`${code} ${key}: a jurisdiction's word belongs to the profile`);

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
      out.push(p);
  }
  return out;
}

const keys = Object.keys(en);
for (const file of files(join(app, "src"))) {
  const rel = relative(app, file);
  const source = readFileSync(file, "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, (m) => m.replace(/[^\n]/g, " "));
  const lineOf = (index) => code.slice(0, index).split("\n").length;

  // 2. keys
  for (const m of code.matchAll(/["'`](oversight\.[A-Za-z0-9_.]*)(\$\{)?/g)) {
    const [, key, built] = m;
    if (built || key.endsWith(".")) {
      if (!keys.some((k) => k.startsWith(key)))
        findings.push(`${rel}:${lineOf(m.index)}: no key starts with ${key}`);
    } else if (!(key in en)) findings.push(`${rel}:${lineOf(m.index)}: unknown key ${key}`);
  }

  // 3. jurisdiction words in code (the map's tile attribution names its provider, not a place)
  code.split("\n").forEach((line, i) => {
    if (PLACE_WORDS.test(line) || PLACE_WORDS_AR.test(line))
      findings.push(`${rel}:${i + 1}: a jurisdiction's word in a screen; read it from the profile`);
  });

  // 4. hard-coded text
  if (file.endsWith(".tsx")) {
    for (const m of code.matchAll(/>\s*([A-Za-z؀-ۿ][^<>{}\n]*[A-Za-z؀-ۿ.!?])\s*</g)) {
      const text = m[1].trim();
      if (text.length < 2 || /^[A-Z_]+$/.test(text)) continue;
      // A generic type argument (`useState<Mode>`) or an arrow's return type is not text.
      if (/[A-Za-z0-9_\])=]$/.test(code.slice(0, m.index))) continue;
      findings.push(
        `${rel}:${lineOf(m.index)}: text in a screen ("${text.slice(0, 40)}"); use the catalogue`,
      );
    }
    for (const m of code.matchAll(
      /\b(aria-label|title|placeholder|alt|label)="([^"{}]*[A-Za-z؀-ۿ]{2,}[^"{}]*)"/g,
    ))
      findings.push(
        `${rel}:${lineOf(m.index)}: ${m[1]}="${m[2].slice(0, 40)}" is text; use the catalogue`,
      );
  }
}

if (findings.length) {
  console.error(`check-strings: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log(
  `check-strings: ok (${keys.length} keys, en + ar${Object.keys(others).length ? ` + ${Object.keys(others).join(", ")}` : ""})`,
);
