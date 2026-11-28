/**
 * The Academorix AI sidekick section's words in the page's language (ACA-2386; ui.md 5e Frames,
 * "Product pictures speak the visitor's language"). Read on the server and handed to the client
 * island, so the first render is the same on both.
 *
 * Every English copy (`lib/marketing/content/ai-sidekick-*.ts`) and every fixture word (names,
 * places, the academy's own titles, dates) is read through the language's website dictionary, the
 * same lookup as the content (`translate`), in all fifteen languages. A counted phrase (`Plural`)
 * takes the language's extra forms from the dictionary: `<other> (zero|one|two|few|many)` (Arabic
 * and Russian need them; `Intl.PluralRules` picks the form in the demo). The family's phone answers
 * in the page's language and in a second one: Arabic, or English on a right-to-left page.
 */
import { LOCALE_META, type Locale } from "@/lib/i18n/locale";
import { AI_SIDEKICK_COACH } from "@/lib/marketing/content/ai-sidekick-coach";
import { AI_SIDEKICK_FAMILY } from "@/lib/marketing/content/ai-sidekick-family";
import { OWNER_COPY } from "@/lib/marketing/content/ai-sidekick-owner";
import { AI_SIDEKICK_SHELL } from "@/lib/marketing/content/ai-sidekick-shell";
import { AI_SIDEKICK_VISION } from "@/lib/marketing/content/ai-sidekick-vision";
import { loadDictionary } from "@/lib/marketing/content/dictionaries";
import { NO_TRANSLATION, translate, type Dictionary } from "@/lib/marketing/content/translate";
import { siteTerminology } from "@/lib/marketing/sport-terms";

import { COACH_SPORT, COACH_WORDS } from "./fixtures-coach";
import { FAMILY_WORDS } from "./fixtures-family";
import { OWNER_WORDS } from "./fixtures-owner";
import type { FamilyPhone, SidekickCopy } from "./types";
import { fill } from "./words";

/** The plural forms a language may add to English's `one` and `other`. */
const EXTRA_FORMS = ["zero", "one", "two", "few", "many"] as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A `Plural`: an object of plural forms with `other`. */
const isPlural = (v: unknown): v is Record<string, string> =>
  isRecord(v) &&
  typeof v.other === "string" &&
  Object.entries(v).every(
    ([k, form]) => typeof form === "string" && (k === "other" || EXTRA_FORMS.some((f) => f === k)),
  );

/**
 * Adds to each `Plural` of `out` (the translation of `en`) the forms the dictionary gives for its
 * English `other` ("{n} families (few)"). `out` is the fresh value `translate` returned.
 */
export function addPluralForms(en: unknown, out: unknown, dict: Dictionary): void {
  if (isPlural(en) && isRecord(out)) {
    for (const form of EXTRA_FORMS) {
      const hit = dict.strings[`${en.other} (${form})`];
      if (hit !== undefined) out[form] = hit;
    }
    return;
  }
  if (Array.isArray(en) && Array.isArray(out)) {
    en.forEach((item, i) => addPluralForms(item, out[i], dict));
    return;
  }
  if (isRecord(en) && isRecord(out))
    for (const [k, v] of Object.entries(en)) addPluralForms(v, out[k], dict);
}

/** `value` read through `dict`, with the language's plural forms. */
export function localize<T>(value: T, dict: Dictionary): T {
  const out = translate(value, dict).value;
  addPluralForms(value, out, dict);
  return out;
}

/** English words → their translation in `dict` (English where it has none). */
export function wordsIn(words: readonly string[], dict: Dictionary): Record<string, string> {
  const out = translate(words, dict).value;
  return Object.fromEntries(words.map((en, i) => [en, out[i] ?? en]));
}

/** The coach's sport words: the language's own (`siteTerminology`), else the dictionary's. */
export function coachTerms(locale: Locale, dict: Dictionary): SidekickCopy["coachTerms"] {
  const en = siteTerminology(COACH_SPORT, "en");
  const own = siteTerminology(COACH_SPORT, locale);
  const word = (k: "venue" | "event") =>
    own[k] !== en[k] ? own[k] : (dict.strings[en[k]] ?? en[k]);
  return { venue: word("venue"), event: word("event") };
}

/** A language's dictionary; English (or one that cannot be read) translates nothing. */
async function dictionary(locale: Locale): Promise<Dictionary> {
  if (locale === "en") return NO_TRANSLATION;
  return (await loadDictionary(locale)) ?? NO_TRANSLATION;
}

/** The phone's second language: Arabic, or English when the page is already right to left. */
export function secondLanguage(locale: Locale): Locale {
  return LOCALE_META[locale].dir === "rtl" ? "en" : "ar";
}

/** The switch's short name: a Latin or Cyrillic language by its code ("EN"), the others by name. */
function shortName(locale: Locale): string {
  const meta = LOCALE_META[locale];
  return meta.script === "latin" || meta.script === "cyrillic"
    ? (locale.split("-")[0] ?? locale).toUpperCase()
    : meta.label;
}

function phone(locale: Locale, dict: Dictionary): FamilyPhone {
  return {
    locale,
    label: LOCALE_META[locale].label,
    short: shortName(locale),
    copy: localize(AI_SIDEKICK_FAMILY.phone, dict),
    words: wordsIn(FAMILY_WORDS, dict),
  };
}

/** The whole section's words in `locale`. */
export async function sidekickCopy(locale: Locale): Promise<SidekickCopy> {
  const second = secondLanguage(locale);
  const [dict, secondDict] = await Promise.all([dictionary(locale), dictionary(second)]);
  const page = localize(AI_SIDEKICK_FAMILY.page, dict);
  const shell = localize(AI_SIDEKICK_SHELL, dict);
  // The two languages the phone answers in, named in the page's language ("English or Arabic").
  const languages = fill(page.notes.language.title, {
    first: LOCALE_META[locale].label,
    second: page.names[second === "ar" ? "ar" : "en"],
  });
  return {
    shell: {
      ...shell,
      roles: {
        ...shell.roles,
        family: { ...shell.roles.family, desc: fill(shell.roles.family.desc, { languages }) },
      },
    },
    owner: localize(OWNER_COPY, dict),
    coach: localize(AI_SIDEKICK_COACH, dict),
    coachTerms: coachTerms(locale, dict),
    vision: localize(AI_SIDEKICK_VISION, dict),
    family: {
      page: {
        ...page,
        notes: { ...page.notes, language: { ...page.notes.language, title: languages } },
      },
      phones: [phone(locale, dict), phone(second, secondDict)],
    },
    words: wordsIn([...OWNER_WORDS, ...COACH_WORDS], dict),
  };
}
