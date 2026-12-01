import type { SiteLocale, SiteWordsPayload } from "@academorix/domain";

import { sitePlural } from "./intl.function.ts";
import { LOCALES, LOCALE_VIEW, isolateLatin, viewOf } from "./locales.function.ts";
import type {
  BookingStrings,
  ContentStrings,
  FormsStrings,
  FrameLabels,
  FrameStrings,
  KindsStrings,
  LiveStrings,
  NewsStrings,
  OrgStrings,
  ResultsStrings,
  SectionStrings,
  V2Labels,
  WidgetStrings,
} from "../types/words-types.type";

export type {
  BookingStrings,
  ContentStrings,
  FormsStrings,
  FrameLabels,
  FrameStrings,
  KindsStrings,
  LiveStrings,
  NewsStrings,
  OrgStrings,
  ResultsStrings,
  SectionStrings,
  V2Labels,
  WidgetStrings,
} from "../types/words-types.type";

/*
 * Every word a visitor reads comes from the backend (content control, 15 Nov 2026). The platform's
 * word catalogue (services/academorix/comms/marketing, edited by Academorix staff in Ops, with the academy's
 * own overrides for a fixed list of phrases) is served inside the site data. This file turns it into
 * the shapes the components read: `wordsFor(data, locale)` gives `Words`, one object per group
 * (`frame`, `labels`, `content`, `forms` …) in the visited language.
 *
 * No word lives in the app. Only the languages' own names (`LANGUAGE_NAMES`, never translated) and
 * the placeholder and plural helpers below are code.
 */

/**
 * The three languages every phrase of the seed is written in today. The catalogue holds up to fifteen
 * (`LOCALES`): a phrase with no text in a language falls back to English, and wave 9 adds the other
 * twelve; `hasOwnWords` says which languages a payload carries.
 */
export const WORD_LOCALES: readonly SiteLocale[] = ["en", "ar", "ru"];

/** True when the payload carries phrases of its own in `locale` (English always does). */
export const hasOwnWords = (data: SiteWordsData, locale: SiteLocale): boolean =>
  locale === "en" || Object.keys(data.words[locale] ?? {}).length > 0;

/**
 * What the site data carries (`words` of `/sites/resolve` and `/sites/data`, domain `SiteWordsPayload`):
 * per language, every phrase by its dotted key (`content.filters`; a list entry `kinds.faq.0.q`; a
 * counted word `org.title.other`), the academy's own words and its trial setting already applied
 * by the server. `version` names the catalogue and the academy's words (the cache key).
 */
export type SiteWordsData = SiteWordsPayload;

/** The words of one language, grouped as the components read them. */
export interface Words {
  frame: FrameStrings;
  labels: FrameLabels;
  v2: V2Labels;
  content: ContentStrings;
  kinds: KindsStrings;
  forms: FormsStrings;
  sections: SectionStrings;
  news: NewsStrings;
  org: OrgStrings;
  results: ResultsStrings;
  live: LiveStrings;
  widgets: WidgetStrings;
  booking: BookingStrings;
}

/** Each language's own name, for the language switcher (never translated, so not a catalogue phrase). */
export const LANGUAGE_NAMES: Record<SiteLocale, string> = Object.fromEntries(
  LOCALES.map((l) => [l, LOCALE_VIEW[l].native]),
) as Record<SiteLocale, string>;

/**
 * `{key}` placeholders filled from `vars`. Given the visited `locale`, a right-to-left language
 * (Arabic, Urdu, Persian) isolates a text value that holds Latin letters (an academy, branch, team or
 * programme name written in English) the way a phone number is isolated (`isolate`, src/functions/locales.function.ts): the
 * name keeps its own order and the punctuation after it stays where the sentence puts it. Numbers and
 * texts with no Latin letter are left as they are, and a left-to-right language gets the plain text.
 */
export const fill = (
  s: string,
  vars: Record<string, string | number>,
  locale?: SiteLocale | string,
): string =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined || v === null) return "";
    return locale && typeof v === "string" ? isolateLatin(v, locale) : String(v);
  });

/** A counted word: one text per plural form of the language. */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/**
 * The plural form of `p` for `count` in `locale` (CLDR categories of the language: Arabic zero to many,
 * Russian one few many, French, Spanish and Portuguese one many other, Chinese other only), with `{count}`
 * filled in Latin digits (spelled out up to ten when asked). A category the phrase holds no text for
 * reads `other`, which every phrase has.
 */
export function plural(
  locale: SiteLocale,
  p: Plural,
  count: number,
  spelled?: readonly string[],
): string {
  const form = p[sitePlural(viewOf(locale).intl, count)] ?? p.other;
  const word = spelled && count < spelled.length && spelled[count] ? spelled[count] : String(count);
  return form.replace("{count}", word);
}

type Tree = Record<string, unknown> | unknown[];

/** `a.b.0.c` into nested objects and lists (a numeric step makes a list). */
function unflatten(flat: Record<string, string>): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const key of Object.keys(flat).sort()) {
    const steps = key.split(".");
    let at: Tree = root;
    steps.forEach((step, i) => {
      if (step === "__proto__" || step === "constructor" || step === "prototype") return;
      const last = i === steps.length - 1;
      const next = /^\d+$/.test(steps[i + 1] ?? "x") ? [] : {};
      const slot = Array.isArray(at) ? Number(step) : step;
      const box = at as Record<string | number, unknown>;
      if (last) box[slot] = flat[key];
      else {
        if (typeof box[slot] !== "object" || box[slot] === null) box[slot] = next;
        at = box[slot] as Tree;
      }
    });
  }
  return root;
}

/**
 * A catalogue key has no hyphen, so the open day widget's phrases are written `openDay`; the code
 * names that widget `open-day` (its address and element), so each group that is keyed by widget
 * gets the second spelling too.
 */
function widgetSpelling(words: Record<string, unknown>) {
  const w = words.widgets as Record<string, Record<string, unknown> | undefined> | undefined;
  if (!w) return;
  const groups = [
    w.title,
    w.seeAll,
    (w.loader?.open ?? undefined) as never,
    (w.loader?.title ?? undefined) as never,
  ];
  for (const g of groups as (Record<string, unknown> | undefined)[])
    if (g && g.openDay !== undefined) g["open-day"] = g.openDay;
}

const built = new WeakMap<SiteWordsData, Map<SiteLocale, Words>>();

/**
 * The words in `locale`. A phrase the catalogue lacks in that language falls back to English (an
 * empty one never reaches a page: the catalogue validates every phrase in all three languages).
 */
export function wordsFor(data: SiteWordsData, locale: SiteLocale): Words {
  let byLocale = built.get(data);
  if (!byLocale) built.set(data, (byLocale = new Map()));
  const hit = byLocale.get(locale);
  if (hit) return hit;
  const en = data.words.en ?? {};
  const own = data.words[locale] ?? {};
  const flat: Record<string, string> = { ...en };
  for (const [k, v] of Object.entries(own)) if (typeof v === "string" && v !== "") flat[k] = v;
  const tree = unflatten(flat);
  widgetSpelling(tree);
  const out = tree as unknown as Words;
  byLocale.set(locale, out);
  return out;
}

/**
 * The classic (schema 1) site must not change at all (plan sites-builder-2026-11-12 §11). Its four
 * Arabic frame words were first written in code and were then moved into the catalogue, where the
 * revamp's Arabic speaks to the reader in the plural (one address across the site). The classic
 * site keeps the words it always had; the revamped site keeps the catalogue's. English and Russian
 * were never different, so only Arabic is pinned. A frozen text, not a phrase to edit in Ops.
 */
const CLASSIC_AR: Pick<FrameLabels, "skip" | "eventFree" | "eventBook" | "eventsNone"> = {
  skip: "انتقل إلى المحتوى",
  eventFree: "مجاناً",
  eventBook: "احجز مكاناً",
  eventsNone: "لا توجد مواعيد قادمة حالياً. عُد قريباً.",
};

/** The frame words of a classic site's page: the catalogue's, with the classic Arabic kept as it was. */
export const classicLabels = (labels: FrameLabels, locale: SiteLocale): FrameLabels =>
  locale === "ar" ? { ...labels, ...CLASSIC_AR } : labels;

/** A page's language when the data may be missing (the not-found view of an unknown host has none). */
export const hasWords = (data: SiteWordsData | null | undefined): data is SiteWordsData =>
  !!data && typeof data === "object" && !!data.words && typeof data.words.en === "object";
