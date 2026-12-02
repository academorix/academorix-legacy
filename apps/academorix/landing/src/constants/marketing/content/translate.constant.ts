/**
 * Applies a translation dictionary to a content value (document, navigation, site settings).
 *
 * Shared by every dictionary locale (`./ar`, `./ru`), the loader's local fallback and
 * `apps/academorix/cms/scripts/seed.ts` (which writes the same translations as
 * `seed/landing-ar-full.ndjson`), so `/ar` reads the same before and after the Arabic import.
 *
 * Rules:
 * - every string is looked up by its exact English text in `strings`; inside a section whose `_type`
 *   has words of its own in `scoped` (the Apps store's "Paid" is a price, not the invoice status the
 *   rest of the site means), those words are read first, for that section and everything in it;
 *   a key `<_type>.<field>` holds words for one field of such a section (the store's category page
 *   says "Free" as the pair of its "Paid", the home's sample panel as one app's price), read first
 *   inside that field and everything in it;
 * - technical fields are never translated: `_`-prefixed system fields and `TECHNICAL_KEYS` always,
 *   `IDENTIFIER_KEYS` when the
 *   value looks like an identifier (`football`, `owner`, `end`);
 * - `titleMark` must stay a substring of the translated `title`: it comes from `marks`, keyed by
 *   the English title, else from `strings` when the result is a substring, else it is dropped;
 * - a string with letters that has no entry is kept in English and reported in `missing`.
 */

import { PLAN_TOKEN } from "../prices/plan-tokens.constant";
import { PRICE_TOKEN } from "../prices/tokens.constant";
import { ROLLOUT_TOKEN } from "../regions/rollout.constant";

import { legalWordsOf, type ReviewRecords } from "./legal-text.constant";
import { isPinnedDoc } from "./legal-pin.constant";

export interface Dictionary {
  /** English text → translation. Map a brand name or code to itself to mark it as final. */
  strings: Readonly<Record<string, string>>;
  /** English section/hero title → the translated `titleMark` (a substring of the translated title). */
  marks: Readonly<Record<string, string>>;
  /**
   * Section type (`_type`, such as `appsStoreHome`) → English text → its translation in that
   * section only, read before `strings` for the section and everything inside it. For the few words
   * one section says differently from the rest of the site; absent when no part has any. A key
   * `<_type>.<field>` (`appsStoreHome.categoryPage`) holds one field's words, read before the
   * section's inside that field.
   */
  scoped?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export interface TranslateResult<T> {
  value: T;
  /** English strings that had no translation (paths, for reports). */
  missing: { path: string; text: string }[];
}

/** One file of a locale's dictionary (`ar/site.constant.ts`, `ru/legal.constant.ts`, …). */
export interface DictionaryPart {
  STRINGS: Readonly<Record<string, string>>;
  MARKS: Readonly<Record<string, string>>;
  /** A section's own words (`Dictionary.scoped`), by section type; most parts have none. */
  SCOPED?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** The parts' section words merged by section type (`Dictionary.scoped`). */
function mergeScoped(parts: readonly DictionaryPart[]): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const p of parts)
    for (const [type, words] of Object.entries(p.SCOPED ?? {}))
      out[type] = { ...out[type], ...words };
  return out;
}

/** A locale's merged dictionary. A later part never silently overrides an earlier one (`conflicts`). */
export function mergeParts(parts: readonly DictionaryPart[]): Dictionary {
  const scoped = mergeScoped(parts);
  return {
    strings: Object.assign({}, ...parts.map((p) => p.STRINGS)) as Record<string, string>,
    marks: Object.assign({}, ...parts.map((p) => p.MARKS)) as Record<string, string>,
    ...(Object.keys(scoped).length ? { scoped } : {}),
  };
}

/**
 * Same English text translated differently by two parts (the seed fails on these). A section's own
 * word (`SCOPED`) is no conflict with the shared one, that is its purpose; two parts giving the same
 * section two words for one English text are, listed as `<type>: <English>`.
 */
export function conflicts(parts: readonly DictionaryPart[]): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  const note = (key: string, tr: string) => {
    const prev = seen.get(key);
    if (prev !== undefined && prev !== tr) out.push(key);
    seen.set(key, tr);
  };
  for (const p of parts) {
    for (const [en, tr] of Object.entries(p.STRINGS)) note(en, tr);
    for (const [type, words] of Object.entries(p.SCOPED ?? {}))
      for (const [en, tr] of Object.entries(words)) note(`${type}: ${en}`, tr);
  }
  return out;
}

/**
 * Whether a document in `locale` is a legal draft: a legal document whose translation into that
 * locale is not approved as final (`translationFinal`), or whose locale has no native review
 * recorded (`legalWordsOf` "approved": fail closed, CTO rulings of 29 Nov 2026). A draft carries the
 * notice and `noindex` (English prevails). Shared by the loader, the seed and `draftDoc`.
 */
export function isLegalDraft(
  doc: { _type: string; translationFinal?: readonly string[] },
  locale: string,
): boolean {
  if (doc._type !== "legal") return false;
  return !(doc.translationFinal ?? []).includes(locale) || legalWordsOf(locale) === "approved";
}

/** A dictionary with no entries: everything stays in English. */
export const NO_TRANSLATION: Dictionary = { strings: {}, marks: {} };

/**
 * The dictionary a document is drafted with in `locale`. A versioned legal document (one that
 * lists the locales its translation is final in, `translationFinal`) that is not final in `locale`
 * is shown in full English, never a mix of an older translation and the new English text: it gets
 * `NO_TRANSLATION`, and stays a draft (notice, `noindex`, see `isLegalDraft`). Shared by
 * `draftDoc`, the loader's on-demand languages and the seed (ACA-2108).
 *
 * Fail closed (CTO rulings of 29 Nov 2026, ACA-2837): every pinned legal page (`./legal-pin.constant.ts`)
 * gets `NO_TRANSLATION` too in a language with no native review recorded (`legalWordsOf`
 * "approved", read from `@academorix/i18n`'s review records, or `records` in a test), whatever
 * `translationFinal` says.
 */
export function dictionaryFor(
  doc: { _type: string; slug?: string; translationFinal?: readonly string[] },
  dict: Dictionary,
  locale: string,
  records?: ReviewRecords,
): Dictionary {
  if (doc._type === "legal" && doc.translationFinal && !doc.translationFinal.includes(locale))
    return NO_TRANSLATION;
  return isPinnedDoc(doc) && legalWordsOf(locale, records) === "approved" ? NO_TRANSLATION : dict;
}

/**
 * The translated draft of an English document in `locale`. A legal document stays marked
 * `translationPending` (English prevails) and out of the index unless its translation into `locale`
 * is final (`isLegalDraft`); any other document is pending only when a string had no translation
 * (the English document changed after the dictionary was written).
 */
export function draftDoc<
  D extends {
    _type: string;
    translationPending?: boolean;
    translationFinal?: readonly string[];
    seo: object;
  },
>(en: D, dict: Dictionary, locale: string): TranslateResult<D> {
  const { value, missing } = translate(en, dictionaryFor(en, dict, locale));
  const legalDraft = isLegalDraft(en, locale);
  const doc: D = {
    ...value,
    translationPending: legalDraft || missing.length > 0,
    seo: legalDraft ? { ...value.seo, noIndex: true } : value.seo,
  };
  return { value: doc, missing };
}

/** Never translated, whatever the value. */
export const TECHNICAL_KEYS: ReadonlySet<string> = new Set([
  "_id",
  "_type",
  "_key",
  "_ref",
  "_createdAt",
  "href",
  "url",
  "anchor",
  "slug",
  "current",
  // The registered company: a legal name, its city and country code are facts, never translated.
  "legalName",
  "addressLocality",
  "addressCountry",
  "path",
  "language",
  // The locales a legal translation is final in (`LegalDoc.translationFinal`): codes, not text.
  "translationFinal",
  "id",
  "planIds",
  "extraBranchAddOn",
  // A product shot's picture and a library photo's id (`ProductShot.src`, `PhotoRef.photo`).
  "src",
  "photo",
  // Text kept in its own language on every page (the press paragraph in English and Arabic).
  "verbatim",
]);

/** Translated only when the value is prose, not an identifier (`"owner"` stays, `"Owner"` is looked up). */
export const IDENTIFIER_KEYS: ReadonlySet<string> = new Set([
  "key",
  "sport",
  "sports",
  "persona",
  "phone",
  "console",
  "assistant",
  "mockupSide",
  "status",
  "kind",
  "layout",
  "variant",
  "tone",
  "icon",
  "pictogram",
  "theme",
  "tint",
  "motif",
  "pattern",
  "visual",
  "heroVariant",
  "motion",
  "mockup",
  "verdict",
  "currency",
  "programme",
  "card",
  "accent",
  "platform",
  "role",
  "badge",
  "screen",
  "illustration",
  // The redesign's enums: a shot's frame, a part of the platform, who it is for.
  "frame",
  "module",
  "who",
]);

const IDENTIFIER = /^[a-z][a-zA-Z0-9-]*$/;
const HAS_LETTERS = /[A-Za-z]/;
const ISO_CODE = /^[A-Z]{2}$/;

export function isTechnical(key: string | undefined, value: string): boolean {
  if (key === undefined) return false;
  // Sanity system fields (`_id`, `_rev`, `_updatedAt`…) and array keys are never text.
  if (key.startsWith("_") || TECHNICAL_KEYS.has(key)) return true;
  // `email` holds an address (never translated) or, in a form's words, the field's label ("Work
  // email", "Email") or its error note ("Enter an email address, like name@example.com."), which
  // are prose: only an `@` with no space, or a lowercase identifier, is an address.
  if (key === "email" && ((value.includes("@") && !/\s/.test(value)) || IDENTIFIER.test(value)))
    return true;
  // A flag's ISO code (`US`, `EU`, `AE`) is an option-list value, never text: `"US"` is also a map
  // label the dictionary translates, so the code is told apart by the field, not by the value.
  if ((key === "flag" || key === "country") && ISO_CODE.test(value)) return true;
  return IDENTIFIER_KEYS.has(key) && IDENTIFIER.test(value);
}

/**
 * Whether an untranslated string counts as missing (prose, not a code or identifier). A price,
 * plan-value or rollout token is no prose: a string that is only tokens ("{{price:plan.pro.month}}",
 * "{{opens:ksa}}") needs no translation, its words come in the visitor's language when it is filled.
 */
function isProse(text: string): boolean {
  const words = text.replace(PRICE_TOKEN, "").replace(PLAN_TOKEN, "").replace(ROLLOUT_TOKEN, "");
  return HAS_LETTERS.test(words) && !IDENTIFIER.test(words);
}

/** The translation of an English text where it is read, or `undefined` when there is none. */
type Lookup = (text: string) => string | undefined;

/** `words`' own entry for `text`, never one inherited from `Object.prototype` ("constructor"). */
function own(words: Readonly<Record<string, string>>, text: string): string | undefined {
  return Object.hasOwn(words, text) ? words[text] : undefined;
}

export function translate<T>(value: T, dict: Dictionary): TranslateResult<T> {
  const missing: TranslateResult<T>["missing"] = [];
  const shared: Lookup = (text) => own(dict.strings, text);

  const str = (text: string, key: string | undefined, path: string, words: Lookup): string => {
    if (isTechnical(key, text)) return text;
    const hit = words(text);
    if (hit !== undefined) return hit;
    if (isProse(text)) missing.push({ path, text });
    return text;
  };

  /** The lookup inside `src`: its section's own words first when its `_type` has any. */
  const within = (src: Record<string, unknown>, words: Lookup): Lookup => {
    const scope = typeof src._type === "string" ? dict.scoped?.[src._type] : undefined;
    return scope ? (text) => own(scope, text) ?? words(text) : words;
  };

  /** The lookup inside field `key` of `src`: that field's own words (`<_type>.<key>`) first. */
  const inField = (src: Record<string, unknown>, key: string, words: Lookup): Lookup => {
    const scope = typeof src._type === "string" ? dict.scoped?.[`${src._type}.${key}`] : undefined;
    return scope ? (text) => own(scope, text) ?? words(text) : words;
  };

  const walk = (v: unknown, key: string | undefined, path: string, words: Lookup): unknown => {
    if (typeof v === "string") return str(v, key, path, words);
    if (Array.isArray(v)) return v.map((item, i) => walk(item, key, `${path}[${i}]`, words));
    if (!v || typeof v !== "object") return v;
    const src = v as Record<string, unknown>;
    const inner = within(src, words);
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(src)) {
      if (k === "titleMark") continue;
      out[k] = walk(child, k, path ? `${path}.${k}` : k, inField(src, k, inner));
    }
    if (typeof src.titleMark === "string") {
      const enTitle = typeof src.title === "string" ? src.title : "";
      const arTitle = typeof out.title === "string" ? out.title : "";
      const fromMarks = dict.marks[enTitle];
      const fromStrings = inner(src.titleMark);
      const mark = [fromMarks, fromStrings].find((m) => m !== undefined && arTitle.includes(m));
      if (mark !== undefined) out.titleMark = mark;
      else if (arTitle === enTitle) out.titleMark = src.titleMark;
      else missing.push({ path: `${path}.titleMark`, text: src.titleMark });
    }
    return out;
  };

  return { value: walk(value, undefined, "", shared) as T, missing };
}
