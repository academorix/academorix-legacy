/*
 * Oversight's catalogues, one per language (`assets/lang/<code>/oversight.json`; English is the source).
 * Pure functions shared by `oversight-catalogs.mjs` (coverage manifest, `pnpm academorix verify --static`) and
 * `apps/oversight/oversight/scripts/check-strings.mjs`. A language may hold any subset of English's keys: the
 * app shows English for a key it lacks (never a raw key), so a PARTIAL catalogue is fine; a WRONG
 * one is not:
 *
 *   - every key exists in English (a stale key is an error);
 *   - the message is valid ICU;
 *   - the same named values as English, a date, a time or a select staying what it is (a count may be
 *     a plural, a number or a plain value: a language without plural forms needs no plural);
 *     a message of the authority's own words (`{licence}`, `{Inspections}`, `{unit}` …) may leave a
 *     term out or use it, because the form of a word differs by language;
 *   - a plural names only categories the language has (CLDR, read from `Intl.PluralRules`), has
 *     `other`, and a select keeps English's options.
 */
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";

/** The fifteen languages (LANGUAGES-15.md); the app's registry is `apps/oversight/oversight/src/functions/locales.function.ts`. */
export const LANGUAGES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
];

/** Values that come from the authority's profile: their wording is the language's own. */
const TERM =
  /^(the)?(Licen[cs]e[sd]?|licen[cs]e[sd]?|licensing|Inspections?|inspections?|Inspectors?|inspectors?|Cases?|cases?|Warnings?|warnings?|Area|Areas|area|areas|Unit|Units|unit|units)$/;

const KIND = {
  [TYPE.argument]: "plain",
  [TYPE.number]: "number",
  [TYPE.date]: "date",
  [TYPE.time]: "time",
  [TYPE.plural]: "plural",
  [TYPE.select]: "select",
};

/** Walks a parsed message: `{ args: Map<name, kind>, plurals: [{name, categories}], selects: [{name, options}] }`. */
function walk(elements, out) {
  for (const el of elements) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
    if (el.type === TYPE.tag) {
      walk(el.children, out);
      continue;
    }
    const kind = KIND[el.type] ?? "other";
    if (!out.args.has(el.value) || kind === "plural" || kind === "select")
      out.args.set(el.value, kind);
    if (el.type === TYPE.plural) {
      out.plurals.push({ name: el.value, options: Object.keys(el.options) });
      for (const option of Object.values(el.options)) walk(option.value, out);
    } else if (el.type === TYPE.select) {
      out.selects.push({ name: el.value, options: Object.keys(el.options) });
      for (const option of Object.values(el.options)) walk(option.value, out);
    }
  }
  return out;
}

export function describe(message) {
  return walk(parse(message, { ignoreTag: true }), { args: new Map(), plurals: [], selects: [] });
}

const own = (map) => [...map].filter(([name]) => !TERM.test(name));
/** A language may say a count with a plural, a number or a plain value; a date or a select stays what it is. */
const VALUE = new Set(["plain", "number", "plural"]);
const text = (pairs) =>
  pairs.map(([n, k]) => `{${n}${VALUE.has(k) ? "" : `, ${k}`}}`).join(" ") || "none";

/** CLDR cardinal categories of a language, from the platform's own rules. */
export function pluralCategories(code) {
  return new Intl.PluralRules(code).resolvedOptions().pluralCategories;
}

/*
 * The Arabic glossary (apps/academorix/docs/src/internal/standards/arabic-glossary.md), the two rules a script can see: the
 * product name in Arabic text is أكاديموريكس (owner, 30 Nov 2026, ACA-2947), never the Latin
 * "Academorix" and never a misspelling (أكاديموركس, أكاديمورِكس), except in the "Powered by" badge
 * («بدعم من Academorix», «بدعم من Academorix Oversight»), a lock-up, an address or a domain; and an
 * athlete is رياضي, never لاعب (that is a "player", for a sport whose own terminology says so, and
 * Oversight's words are never one sport's). A stem that merely contains the letters (ملعب, ملاعب a
 * pitch; تلاعب manipulation) is another word.
 */
const ARABIC_PRODUCT_MISSPELLED = /أكاديمورِ?كس/u;
/** Latin "Academorix" that is not the badge or a lock-up ("by Academorix") and not part of an address. */
const LATIN_PRODUCT_NAME = /(?<![\w@/.:#{-])(?<!بدعم من )(?<!\bby )Academorix(?![\w@-]|\.\w)/u;
const ARABIC_PLAYER = /(?<![\u0621-\u064A])(?:(?:ال|لل|ب|و|ف|ك)?لاعب|للاعب)/u;

/** Glossary problems of one Arabic message (an empty list when it follows the glossary). */
export function arabicGlossaryProblems(message) {
  const problems = [];
  if (ARABIC_PRODUCT_MISSPELLED.test(message))
    problems.push("misspells the product name (the glossary says أكاديموريكس)");
  if (LATIN_PRODUCT_NAME.test(message))
    problems.push("writes Academorix in Latin script (the glossary says أكاديموريكس)");
  if (ARABIC_PLAYER.test(message))
    problems.push("says لاعب for an athlete (the glossary says رياضي)");
  return problems;
}

/**
 * Problems of one language's catalogue against English. Returns
 * `{ errors: string[], covered: number, missing: string[] }`.
 */
export function checkCatalogue(en, catalogue, code) {
  const errors = [];
  const allowed = new Set(pluralCategories(code));
  let covered = 0;
  const missing = [];
  for (const key of Object.keys(catalogue))
    if (!(key in en)) errors.push(`${code}: ${key} is not in English`);
  for (const [key, source] of Object.entries(en)) {
    const message = catalogue[key];
    if (message === undefined || (typeof message === "string" && message.trim() === "")) {
      missing.push(key);
      continue;
    }
    covered++;
    if (typeof message !== "string") {
      errors.push(`${code}: ${key} is not a string`);
      continue;
    }
    if (code === "ar")
      for (const problem of arabicGlossaryProblems(message))
        errors.push(`${code}: ${key} ${problem}`);
    let want;
    let got;
    try {
      want = describe(source);
    } catch (e) {
      errors.push(`en: ${key} is not valid ICU (${e.message})`);
      continue;
    }
    try {
      got = describe(message);
    } catch (e) {
      errors.push(`${code}: ${key} is not valid ICU (${e.message})`);
      continue;
    }
    const a = text(own(want.args).sort());
    const b = text(own(got.args).sort());
    if (a !== b) errors.push(`${code}: ${key} uses ${b}, English uses ${a}`);
    for (const p of got.plurals) {
      const named = p.options.filter((o) => !o.startsWith("="));
      if (!named.includes("other"))
        errors.push(`${code}: ${key} plural {${p.name}} has no "other"`);
      const bad = named.filter((o) => !allowed.has(o));
      if (bad.length)
        errors.push(
          `${code}: ${key} plural {${p.name}} uses ${bad.join(", ")}, not a ${code} category`,
        );
    }
    for (const s of got.selects) {
      const was = want.selects.find((x) => x.name === s.name);
      if (was && [...was.options].sort().join() !== [...s.options].sort().join())
        errors.push(`${code}: ${key} select {${s.name}} has other options than English`);
    }
  }
  return { errors, covered, missing };
}

/** Percent of English's keys a catalogue has, to one decimal. */
export function percentOf(covered, total) {
  return total === 0 ? 0 : Math.round((covered / total) * 1000) / 10;
}
