#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * Media day strings (ACA-1133, MD-13): the review sheets and the string checks, from the real catalogues.
 *
 *   node docs/history/reviews/media-day-strings-2026-11-26/make.mjs            write sheets (needs the keys to exist)
 *   node docs/history/reviews/media-day-strings-2026-11-26/make.mjs --check    only check; exit 1 on a problem
 *   node docs/history/reviews/media-day-strings-2026-11-26/make.mjs --check --json   same, problems as JSON
 *   ... --prefix mobile.walletPass.   try it on other keys (comma list); default is the Media day prefixes
 *
 * The Media day screens are not built yet, so today no key has these prefixes and the sheets are empty.
 * The build lane adds English keys, Arabic and Russian drafts and the screen in one change; then run this.
 *
 * Reads   packages/figentra/i18n/locales/{en,ar,ru}.json, docs/standards/arabic-glossary.md, ./hints.json
 * Writes  ./sheet-ar.md  ./sheet-ru.md  ./media-day-strings.csv   (only in this folder; never with --check)
 *
 * Checks (the same ones the i18n package runs, plus Media day's own):
 *   1. every English key has an Arabic and a Russian text (the i18n check demands it; no per-key fallback),
 *   2. the same {named values} in all three,
 *   3. plural messages carry the categories the language needs (ru: one, few, many, other; ar: other + one, two, few, many),
 *   4. the Arabic glossary rows that can be checked by text (athlete is رياضي, not لاعب, unless the sport's
 *      terminology says so: the build lane lists such a key in hints.json "allowPlayerWord"),
 *   5. Academorix stays in Latin script in Arabic, and Russian text holds no Arabic letters (and the reverse),
 *   6. no text is identical to English unless hints.json "sameAsEnglish" lists the key (names, Latin brands),
 *   7. no word baked into a picture: no key may end in ".image" or ".svg" or hold HTML (owner rule 19 Nov).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const PREFIXES = opt("--prefix", "console.mediaDay.,mobile.mediaDay.").split(",");

const catalog = (l) =>
  JSON.parse(readFileSync(resolve(root, `packages/figentra/i18n/locales/${l}.json`), "utf8"));
const en = catalog("en");
const ar = catalog("ar");
const ru = catalog("ru");
const hints = JSON.parse(readFileSync(resolve(here, "hints.json"), "utf8"));

const keys = Object.keys(en).filter((k) => PREFIXES.some((p) => k.startsWith(p)));

const names = (s) =>
  [...new Set([...String(s).matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((m) => m[1]))].sort();
const categories = (s) => [
  ...new Set([...String(s).matchAll(/\b(zero|one|two|few|many|other)\s*\{/g)].map((m) => m[1])),
];
const hasPlural = (s) => /\{\s*[A-Za-z0-9_]+\s*,\s*(plural|selectordinal)\b/.test(s);
const ARABIC = /[؀-ۿ]/;
const CYRILLIC = /[Ѐ-ӿ]/;
const same = new Set(hints.sameAsEnglish ?? []);
const allowPlayer = new Set(hints.allowPlayerWord ?? []);

const problems = [];
const bad = (key, rule, msg) => problems.push({ key, rule, msg });
for (const k of keys) {
  for (const [lang, cat] of [
    ["ar", ar],
    ["ru", ru],
  ])
    if (!cat[k]) bad(k, "missing", `no ${lang} text`);
  const e = en[k];
  if (/\.(image|svg)$/.test(k) || /<\w+[^>]*>/.test(e))
    bad(k, "no-words-in-pixels", "key or text suggests markup or a picture with words");
  for (const [lang, cat] of [
    ["ar", ar],
    ["ru", ru],
  ]) {
    const t = cat[k];
    if (!t) continue;
    if (names(t).join() !== names(e).join())
      bad(k, "values", `${lang} uses {${names(t)}}, English uses {${names(e)}}`);
    if (hasPlural(e)) {
      const need =
        lang === "ru" ? ["one", "few", "many", "other"] : ["one", "two", "few", "many", "other"];
      const got = categories(t);
      const lack = need.filter((c) => !got.includes(c));
      if (lack.length) bad(k, "plural", `${lang} plural lacks ${lack.join(", ")}`);
    }
    if (t === e && !same.has(k) && /\p{L}/u.test(e.replace(/\{[^}]*\}/g, "")))
      bad(k, "same-as-english", `${lang} is identical to English`);
  }
  if (ar[k]) {
    if (/أكاديموركس/.test(ar[k])) bad(k, "glossary", "Academorix must stay in Latin script");
    if (/لاعب/.test(ar[k]) && !allowPlayer.has(k))
      bad(
        k,
        "glossary",
        "athlete is رياضي; لاعب only where the sport's terminology says player (list the key in hints.json allowPlayerWord)",
      );
    if (CYRILLIC.test(ar[k])) bad(k, "script", "Arabic text holds Cyrillic letters");
  }
  if (ru[k] && ARABIC.test(ru[k])) bad(k, "script", "Russian text holds Arabic letters");
}

if (flag("--check")) {
  if (flag("--json"))
    console.log(JSON.stringify({ prefixes: PREFIXES, keys: keys.length, problems }, null, 2));
  else {
    console.log(`Media day strings: ${keys.length} keys under ${PREFIXES.join(" ")}`);
    for (const p of problems) console.error(`  x ${p.key} [${p.rule}] ${p.msg}`);
    if (!keys.length) console.log("  (none yet: the screens are not built)");
  }
  process.exit(problems.length ? 1 : 0);
}

// ---- sheets -----------------------------------------------------------------------------------------
const GLOSSARY = readFileSync(resolve(root, "docs/standards/arabic-glossary.md"), "utf8")
  .split("\n")
  .filter((l) => l.startsWith("| ") && !l.startsWith("| English") && !l.startsWith("| ---"))
  .map((l) => l.split("|").map((c) => c.trim()))
  .map(([, english, arabic, not]) => ({ word: english.split(" (")[0].toLowerCase(), arabic, not }));
const glossaryHint = (t) =>
  GLOSSARY.filter(
    (g) =>
      g.word.length > 3 && g.word !== "register" && new RegExp(`\\b${g.word}s?\\b`, "i").test(t),
  )
    .map((g) => `AR glossary: ${g.word} = ${g.arabic}${g.not ? ` (not ${g.not})` : ""}`)
    .join("; ");
const seedHint = (t) =>
  (hints.glossarySeed ?? [])
    .filter((g) => new RegExp(`\\b${g.en}s?\\b`, "i").test(t))
    .map((g) => `Seed: ${g.en} = ${g.ar} / ${g.ru} (${g.source})`)
    .join("; ");

const rows = keys.map((k) => {
  const h = hints.keys?.[k] ?? {};
  const screen = Object.entries(hints.screens ?? {}).find(([p]) => k.includes(p))?.[1] ?? "";
  return {
    key: k,
    screen: h.screen ?? screen,
    en: en[k],
    ar: ar[k] ?? "",
    ru: ru[k] ?? "",
    arVowelled: h.arVowelled ?? "",
    hint: [glossaryHint(en[k]), seedHint(en[k]), h.note].filter(Boolean).join(" "),
    chars: `en ${en[k].length} / ar ${(ar[k] ?? "").length} / ru ${(ru[k] ?? "").length}`,
  };
});

const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csvCols = [
  ["key", "key"],
  ["screen_context", "screen"],
  ["english", "en"],
  ["arabic_current", "ar"],
  ["arabic_possessives_vowelled_PROPOSAL", "arVowelled"],
  ["russian_current", "ru"],
  ["characters", "chars"],
  ["glossary_hint_or_question", "hint"],
];
const review = ["ar_OK_or_Fix", "ar_change_to", "ru_OK_or_Fix", "ru_change_to"];
writeFileSync(
  resolve(here, "media-day-strings.csv"),
  `${[[...csvCols.map((c) => c[0]), ...review].join(","), ...rows.map((r) => [...csvCols.map(([, f]) => q(r[f])), ...review.map(() => '""')].join(","))].join("\n")}\n`,
);

const md = (v) =>
  String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
function sheet(label, field, vowelled) {
  const head = [
    "key",
    "screen / context",
    "English",
    `${label} now`,
    ...(vowelled ? ["possessives vowelled (proposal)"] : []),
    "glossary / question",
    "OK / Fix",
    "change to",
  ];
  const lines = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const r of rows)
    lines.push(
      `| ${[`\`${r.key}\``, r.screen, r.en, r[field], ...(vowelled ? [r.arVowelled] : []), r.hint, "", ""].map(md).join(" | ")} |`,
    );
  if (!rows.length)
    lines.push(
      `| _No Media day keys exist yet (the screens are not built). Run this again when the build lane has added them._ |${" |".repeat(head.length - 1)}`,
    );
  return lines.join("\n");
}
const intro = (who) =>
  `Draft for review. Reviewer: ${who}. Read README.md first.\n\nGenerated by make.mjs from the catalogues on this branch (${rows.length} strings). Mark OK or Fix and write the new text under "change to".\n`;
writeFileSync(
  resolve(here, "sheet-ar.md"),
  `# Media day strings: Arabic sheet\n\n${intro("Qossai (native Arabic reader)")}\n${sheet("Arabic", "ar", true)}\n`,
);
writeFileSync(
  resolve(here, "sheet-ru.md"),
  `# Media day strings: Russian sheet\n\n${intro("a native Russian reader (name TO CONFIRM)")}\n${sheet("Russian", "ru", false)}\n`,
);
console.log(
  `wrote ${rows.length} rows; ${problems.length} problems${problems.length ? " (run with --check to list them)" : ""}`,
);
