import { SITE_LOCALES, type SiteLocale, type SitePolicyKind } from "./site";
import { checkIcu } from "./site-icu";
import {
  SITE_LOCALE_INFO,
  siteLimitAtLeast,
  siteLimitsFor,
  type SitePluralCategory,
} from "./site-locales";

/*
 * The platform word catalogue (sites revamp wave 3g, CONTENT-CONTROL.md; boards OpsWordCatalogue,
 * EditorWords): every word an academy website, widget or family email says itself, per language,
 * versioned and edited by Academorix staff in Ops, with a fixed list of phrases an academy may
 * reword in the Website editor. Code holds structure only: the sites app reads these words from
 * the `words` part of `/sites/resolve` and `/sites/data`, the family emails from the same catalogue.
 *
 * Key rule (SITE_WORD_KEY): `<area>.<path>`, the area is the file the phrase lived in (`frame`,
 * `live`, `forms`, ... `email`), the path is its property path with dots, a list item is its index
 * (`kinds.feats.0`). A phrase has its text in a language only when that language needs it: Arabic
 * and Russian have plural forms English lacks (`org.title.few`), so the catalogue is complete when
 * every language has the forms its `Intl.PluralRules` can pick (`wordNeeds`).
 *
 * A claim about an academy's business (a trial is free, a price, VAT) is never stated by a plain
 * phrase: the claim-bearing phrases come in two forms, the neutral one and a `<key>.free` form the
 * server swaps in only for an academy whose own trial setting says "free" (`SITE_FREE_SUFFIX`,
 * `resolveWordsFor`). The site just reads `<key>`; the answer it gets already follows the academy.
 */

export type SiteWordLocale = SiteLocale;
export const SITE_WORD_LOCALES = SITE_LOCALES;

/** `<area>.<path>`: letters, digits and underscores in each part, two to six parts, at most 80. */
export const SITE_WORD_KEY = /^[a-z][a-z0-9]*(\.[A-Za-z0-9_]+){1,5}$/;
export const SITE_WORD_KEY_MAX = 80;
export const isSiteWordKey = (v: unknown): v is string =>
  typeof v === "string" && v.length <= SITE_WORD_KEY_MAX && SITE_WORD_KEY.test(v);

/** The text of a phrase per language (a language that does not need it is left out). */
export type SiteWordText = Partial<Record<SiteWordLocale, string>>;

/** The form that is shown only to an academy whose trial is free (see the header). */
export const SITE_FREE_SUFFIX = ".free";

// --- areas, kinds and where a phrase is used --------------------------------------------------

/** The file a phrase came from; also its first key part. */
export const SITE_WORD_AREAS = [
  "frame",
  "labels",
  "v2",
  "live",
  "content",
  "booking",
  "forms",
  "widgets",
  "news",
  "results",
  "sections",
  "kinds",
  "org",
  "email",
] as const satisfies readonly SiteWordArea[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteWordArea =
  | "frame"
  | "labels"
  | "v2"
  | "live"
  | "content"
  | "booking"
  | "forms"
  | "widgets"
  | "news"
  | "results"
  | "sections"
  | "kinds"
  | "org"
  | "email";

/**
 * What a phrase is, which sets how long it may be and which filter chip of the Ops list it sits
 * under (Buttons, Eyebrows, Sticky bar, Forms, Emails).
 */
export const SITE_WORD_KINDS = [
  "button",
  "eyebrow",
  "sticky",
  "form",
  "email",
  "heading",
  "text",
  "label",
  "state",
] as const satisfies readonly SiteWordKind[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteWordKind =
  | "button"
  | "eyebrow"
  | "sticky"
  | "form"
  | "email"
  | "heading"
  | "text"
  | "label"
  | "state";

/**
 * The product limit of a phrase by kind, in characters per language: the English limit times the
 * language's factor (`SITE_LOCALE_INFO[l].limitFactor`: Russian a quarter longer, Chinese half,
 * Malayalam 40% longer), rounded up. These are the ceilings the server enforces on every
 * catalogue edit; a fixed-list phrase an academy may reword has its own, tighter, limit below.
 */
export const SITE_WORD_LIMITS: Record<SiteWordKind, Record<SiteWordLocale, number>> = {
  button: siteLimitsFor(40),
  eyebrow: siteLimitsFor(40),
  sticky: siteLimitsFor(60),
  form: siteLimitsFor(420),
  email: siteLimitsFor(320),
  heading: siteLimitsFor(120),
  text: siteLimitsFor(600),
  label: siteLimitsFor(220),
  state: siteLimitsFor(320),
};

/** Where an academy sees a fixed-list phrase (the editor's "Used in" and the panel's hints). */
export const SITE_WORD_PLACES = [
  "header",
  "hero",
  "footer",
  "sticky",
  "home",
  "coaches",
  "news",
  "booking_form",
  "confirmation",
  "email",
] as const satisfies readonly SiteWordPlace[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteWordPlace =
  | "header"
  | "hero"
  | "footer"
  | "sticky"
  | "home"
  | "coaches"
  | "news"
  | "booking_form"
  | "confirmation"
  | "email";

/** The groups of the editor's Words panel, in order (board EditorWords). */
export const SITE_WORD_GROUPS = [
  "buttons",
  "eyebrows",
  "sticky",
  "form",
  "emails",
] as const satisfies readonly SiteWordGroup[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteWordGroup = "buttons" | "eyebrows" | "sticky" | "form" | "emails";

/** One phrase an academy may reword: the list is fixed by the platform. */
export interface OverridablePhrase {
  key: string;
  group: SiteWordGroup;
  /** A stable name of the slot ("mainButton"): the editor's label key and test id. */
  slot: string;
  kind: SiteWordKind;
  places: readonly SiteWordPlace[];
  /** Characters allowed in each language (the academy's words, not the default). */
  max: Record<SiteWordLocale, number>;
}

/** A limit given once (English) becomes one per language by the language's factor. */
const lim = (n: number): Record<SiteWordLocale, number> => siteLimitsFor(n);

/**
 * The fixed list (14 phrases, board EditorWords: 3 buttons, 3 eyebrows, 2 sticky-bar lines, 3
 * form lines, 3 email lines). Keys are catalogue keys; a test pins that each one exists with its
 * default in every language and that every default fits its own limit.
 */
export const OVERRIDABLE_PHRASES: readonly OverridablePhrase[] = [
  {
    key: "content.bookTrial",
    group: "buttons",
    slot: "mainButton",
    kind: "button",
    places: ["header", "hero", "footer", "sticky"],
    max: lim(32),
  },
  {
    key: "live.fullTimetable",
    group: "buttons",
    slot: "secondButton",
    kind: "button",
    places: ["hero"],
    max: lim(32),
  },
  {
    key: "booking.stepRegister",
    group: "buttons",
    slot: "registerButton",
    kind: "button",
    places: ["header", "booking_form"],
    max: lim(20),
  },
  {
    key: "content.sportsEyebrow",
    group: "eyebrows",
    slot: "sportsLabel",
    kind: "eyebrow",
    places: ["home"],
    max: lim(24),
  },
  {
    key: "content.coachesEyebrow",
    group: "eyebrows",
    slot: "coachesLabel",
    kind: "eyebrow",
    places: ["coaches"],
    max: lim(24),
  },
  {
    key: "news.moreNews",
    group: "eyebrows",
    slot: "newsLabel",
    kind: "eyebrow",
    places: ["news"],
    max: lim(24),
  },
  {
    key: "frame.stickyTitle",
    group: "sticky",
    slot: "stickyLine",
    kind: "sticky",
    places: ["sticky"],
    max: lim(36),
  },
  {
    key: "frame.stickyNext",
    group: "sticky",
    slot: "stickySecondLine",
    kind: "sticky",
    places: ["sticky"],
    max: lim(36),
  },
  {
    key: "forms.formNote",
    group: "form",
    slot: "formIntro",
    kind: "form",
    places: ["booking_form"],
    max: lim(220),
  },
  {
    key: "forms.doneTitle",
    group: "form",
    slot: "confirmationTitle",
    kind: "form",
    places: ["confirmation"],
    max: lim(60),
  },
  {
    key: "forms.next1",
    group: "form",
    slot: "confirmationLine",
    kind: "form",
    places: ["confirmation"],
    max: lim(140),
  },
  {
    key: "email.trial",
    group: "emails",
    slot: "emailSubject",
    kind: "email",
    places: ["email"],
    max: lim(60),
  },
  {
    key: "email.requestLine",
    group: "emails",
    slot: "emailFirstLine",
    kind: "email",
    places: ["email"],
    max: lim(160),
  },
  {
    key: "email.closing",
    group: "emails",
    slot: "emailClosingLine",
    kind: "email",
    places: ["email"],
    max: lim(100),
  },
];

const OVERRIDABLE = new Map(OVERRIDABLE_PHRASES.map((p) => [p.key, p]));
export const overridablePhrase = (key: string): OverridablePhrase | undefined =>
  OVERRIDABLE.get(key);

// --- classification (used when a phrase is first loaded; Ops can not change it) ----------------

/** The area of a key (its first part), or null for an unknown one. */
export function wordArea(key: string): SiteWordArea | null {
  const a = key.split(".")[0] as SiteWordArea;
  return (SITE_WORD_AREAS as readonly string[]).includes(a) ? a : null;
}

/** The kind of a phrase from its key and its English text (pure, deterministic). */
export function classifyWord(key: string, en: string): SiteWordKind {
  const fixed = OVERRIDABLE.get(key);
  if (fixed) return fixed.kind;
  const area = wordArea(key);
  const last = key.split(".").at(-1) ?? "";
  if (area === "email") return "email";
  if (/eyebrow/i.test(last)) return "eyebrow";
  if (/^sticky/i.test(last)) return "sticky";
  if (/(title|heading)$/i.test(last)) return "heading";
  if (
    /(^|\.)errors?(\.|$)/.test(key) ||
    /(notice|expired|unavailable|stale|failed|wrong)/i.test(last)
  )
    return "state";
  if (
    en.length <= 32 &&
    /^(book|continue|back|change|close|next|previous|send|confirm|join|register|visit|call|ask|see|view|load|copy|share|show|keep|try|add|open|clear)/i.test(
      last,
    ) &&
    !/\{/.test(en)
  )
    return "button";
  if (/(body|note|lead|help|hint|description|text|intro|line)$/i.test(last)) {
    return area === "forms" ? "form" : "text";
  }
  if (area === "forms") return "form";
  return "label";
}

// --- placeholders -----------------------------------------------------------------------------

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;

/** The `{name}` placeholders of a text, once each, sorted. */
export function wordPlaceholders(text: string | undefined | null): string[] {
  if (!text) return [];
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]!))].sort();
}

/** `{name}` placeholders filled from `vars`; one that is not given stays visible as written. */
export const fillWord = (text: string, vars: Record<string, string | number>): string =>
  text.replace(PLACEHOLDER, (all, k: string) => (k in vars ? String(vars[k]) : all));

// --- plural forms -----------------------------------------------------------------------------

const PLURAL_SUFFIX = /\.(zero|one|two|few|many|other)$/;

/**
 * Whether a language needs this key at all. A key that ends in a plural form (`.few`, or
 * `live.groupsFew`) is needed only in a language whose plural rules can pick it; every other key
 * is needed everywhere.
 */
const pluralForm = (key: string): string | undefined => {
  const dotted = PLURAL_SUFFIX.exec(key)?.[1];
  if (dotted) return dotted;
  return /^live\.groups(Zero|One|Two|Few|Many|Other)$/.exec(key)?.[1]?.toLowerCase();
};

/** Whether `key` is one plural form of a phrase (its placeholders may differ by form: "two branches"). */
export const isPluralWord = (key: string): boolean => pluralForm(key) !== undefined;

export function wordNeeds(key: string, locale: SiteWordLocale): boolean {
  const form = pluralForm(key);
  if (!form) return true;
  return SITE_LOCALE_INFO[locale].pluralRequired.includes(form as SitePluralCategory);
}

/** The languages that still lack their text for `key` in `text`. */
export function missingLocales(key: string, text: SiteWordText): SiteWordLocale[] {
  return SITE_WORD_LOCALES.filter((l) => wordNeeds(key, l) && !text[l]?.trim());
}

// --- checks -----------------------------------------------------------------------------------

/** What is wrong with a text, as a stable code the console words (never an echo of the text). */
export type SiteWordProblem =
  | "empty"
  | "too_long"
  | "placeholder_missing"
  | "placeholder_unknown"
  | "has_link"
  | "has_markup"
  | "has_line_break"
  /** The text's braces do not balance (an ICU message that cannot be read). */
  | "icu_broken"
  /** A plural in the text has no `other` branch. */
  | "plural_other_missing"
  /** A plural uses a form the language does not have (`few` in German, `one` in Chinese). */
  | "plural_form_invalid";

export interface SiteWordCheck {
  locale: SiteWordLocale;
  problem: SiteWordProblem;
  /** `too_long`: the limit and the count; `placeholder_*` and the plural problems: the names. */
  limit?: number;
  length?: number;
  names?: string[];
  /** `plural_form_invalid`: the forms the language does not have. */
  forms?: string[];
}

const LINK =
  /(https?:\/\/|www\.|[A-Za-z0-9-]+\.(com|net|org|ae|io|co|me|app|site|online)\b|\S+@\S+\.\S+)/i;
const MARKUP = /[<>]/;

/** The count the board shows beside a field: characters as a person counts them. */
export const wordLength = (text: string): number => [...text.trim()].length;

/**
 * An academy's words for one fixed-list phrase in one language against the platform default:
 * within the phrase's limit, no link, no markup, no line break, and only placeholders the default
 * has (an academy may leave one out: "Only your academy staff see these details").
 */
export function checkOverride(
  phrase: OverridablePhrase,
  locale: SiteWordLocale,
  text: string,
  defaultText: string,
): SiteWordCheck[] {
  const out: SiteWordCheck[] = [];
  const t = text.trim();
  if (!t) return [{ locale, problem: "empty" }];
  const length = wordLength(t);
  const limit = phrase.max[locale];
  if (length > limit) out.push({ locale, problem: "too_long", limit, length });
  if (LINK.test(t)) out.push({ locale, problem: "has_link" });
  if (MARKUP.test(t)) out.push({ locale, problem: "has_markup" });
  if (/[\r\n]/.test(text)) out.push({ locale, problem: "has_line_break" });
  const known = new Set(wordPlaceholders(defaultText));
  const unknown = wordPlaceholders(t).filter((n) => !known.has(n));
  if (unknown.length) out.push({ locale, problem: "placeholder_unknown", names: unknown });
  return out;
}

/**
 * A platform phrase being edited in Ops: every language checked against its kind's limit, and
 * every language keeping the placeholders of English (the draft cannot be sent while one is
 * missing or extra). A language left empty is `empty` (the board's "Arabic missing" warning: it
 * does not stop the draft being sent, `blocking` says which problems do).
 */
export function checkPlatformWord(
  key: string,
  kind: SiteWordKind,
  text: SiteWordText,
  max: Record<SiteWordLocale, number> = SITE_WORD_LIMITS[kind],
): SiteWordCheck[] {
  const out: SiteWordCheck[] = [];
  const en = wordPlaceholders(text.en);
  for (const locale of SITE_WORD_LOCALES) {
    const t = text[locale]?.trim();
    if (!wordNeeds(key, locale)) continue;
    if (!t) {
      out.push({ locale, problem: "empty" });
      continue;
    }
    const limit = max[locale];
    const length = wordLength(t);
    if (length > limit) out.push({ locale, problem: "too_long", limit, length });
    if (MARKUP.test(t)) out.push({ locale, problem: "has_markup" });
    if (/https?:\/\//i.test(t)) out.push({ locale, problem: "has_link" });
    if (locale !== "en" && !isPluralWord(key)) {
      const mine = wordPlaceholders(t);
      const missing = en.filter((n) => !mine.includes(n));
      const extra = mine.filter((n) => !en.includes(n));
      if (missing.length) out.push({ locale, problem: "placeholder_missing", names: missing });
      if (extra.length) out.push({ locale, problem: "placeholder_unknown", names: extra });
    }
    // ICU rules of the translation wave's checker: braces balance, plurals have `other` and only
    // the forms this language has (placeholders are compared above).
    if (locale !== "en" && text.en?.trim()) {
      for (const e of checkIcu(text.en, t, locale).errors) {
        if (e.code === "icu_broken") out.push({ locale, problem: "icu_broken" });
        else if (e.code === "icu_plural_other_missing")
          out.push({ locale, problem: "plural_other_missing", names: e.names });
        else if (e.code === "icu_plural_form_invalid")
          out.push({ locale, problem: "plural_form_invalid", names: e.names, forms: e.forms });
      }
    }
  }
  return out;
}

/** The problems that stop a draft being sent for approval (an empty Arabic or Russian does not). */
export const blockingWordProblem = (c: SiteWordCheck): boolean =>
  !(c.problem === "empty" && c.locale !== "en");

// --- what a site is served ----------------------------------------------------------------------

/** The words the sites app reads: the platform's, the academy's own applied, per language. */
export interface SiteWordsPayload {
  /** `<catalogue version>.<academy stamp>`: changes whenever either changes (the edge key). */
  version: string;
  words: Record<SiteWordLocale, Record<string, string>>;
}

/**
 * The words one academy is served (pure): the catalogue's phrases with the academy's own words
 * over the fixed-list ones, and the neutral form of a claim-bearing phrase unless the academy's
 * trial setting says free, in which case its `.free` form takes the place of the plain key. The
 * `.free` keys themselves are not sent.
 */
export function resolveWordsFor(
  catalogue: Readonly<Record<string, SiteWordText>>,
  overrides: Readonly<Record<string, SiteWordText>>,
  trialFree: boolean,
): Record<SiteWordLocale, Record<string, string>> {
  const out = Object.fromEntries(SITE_WORD_LOCALES.map((l) => [l, {}])) as Record<
    SiteWordLocale,
    Record<string, string>
  >;
  for (const [key, text] of Object.entries(catalogue)) {
    if (key.endsWith(SITE_FREE_SUFFIX)) continue;
    const free = catalogue[`${key}${SITE_FREE_SUFFIX}`];
    for (const l of SITE_WORD_LOCALES) {
      const mine = overrides[key]?.[l]?.trim();
      const v = mine || (trialFree ? free?.[l] : undefined) || text[l];
      if (v !== undefined && v !== "") out[l][key] = v;
    }
  }
  return out;
}

// --- the trial and the VAT note (board SitePolicies "Trial and prices") -------------------------

/** "A trial is free" or "A trial costs AED 50.00", or not chosen yet (no claim is made then). */
export type SiteTrialTerms =
  | { kind: "free" }
  | { kind: "priced"; priceMinor: number; currency: string };

/** "Prices include 5% VAT" or "No VAT charged": the rate is Finance's, never typed here. */
export type SiteVatNote = { note: "included"; rateBps: number } | { note: "none" };

/** What a visitor may be told about money, from the academy's records (served with the site). */
export interface SiteTerms {
  trial: SiteTrialTerms | null;
  vat: SiteVatNote | null;
}

/** A priced trial's price: a whole number of minor units, above zero, at most 100 000 AED-ish. */
export const SITE_TRIAL_PRICE_MAX_MINOR = 10_000_000;

export type SiteTrialTermsProblem = "price_missing" | "price_invalid" | "currency_invalid";

/** The problem with a trial setting, or null (pure; the server runs the same check). */
export function trialTermsProblem(t: SiteTrialTerms | null): SiteTrialTermsProblem | null {
  if (!t || t.kind === "free") return null;
  if (t.priceMinor === undefined || t.priceMinor === null) return "price_missing";
  if (
    !Number.isSafeInteger(t.priceMinor) ||
    t.priceMinor <= 0 ||
    t.priceMinor > SITE_TRIAL_PRICE_MAX_MINOR
  )
    return "price_invalid";
  if (!/^[A-Z]{3}$/.test(t.currency)) return "currency_invalid";
  return null;
}

// --- policies (board SitePolicies) ----------------------------------------------------------------

/**
 * The policies that have a platform template, a version history and a review (board SitePolicies).
 * The safeguarding page stays the academy's own text (`SitePolicyKind` in site.ts has all four).
 */
export const SITE_POLICY_RECORD_KINDS = [
  "privacy",
  "refunds",
  "terms",
] as const satisfies readonly SitePolicyKind[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SitePolicyRecordKind = "privacy" | "refunds" | "terms";
export const isSitePolicyRecordKind = (v: unknown): v is SitePolicyRecordKind =>
  (SITE_POLICY_RECORD_KINDS as readonly unknown[]).includes(v);

/** Where the footer, the booking form and registration link to each policy (board "shown in"). */
export const SITE_POLICY_SHOWN_IN: Record<SitePolicyRecordKind, readonly string[]> = {
  privacy: ["footer", "booking_form", "registration"],
  refunds: ["footer", "fees"],
  terms: ["footer", "registration"],
};

export const SITE_POLICY_TITLE_MAX = 80;
export const SITE_POLICY_HEADING_MAX = 120;
export const SITE_POLICY_PARAGRAPH_MAX = 1200;
export const SITE_POLICY_SECTIONS_MAX = 20;
export const SITE_POLICY_PARAGRAPHS_MAX = 12;

/** One section of a policy: its own heading and paragraphs in each language. */
export interface SitePolicySection {
  /** Stable across versions and the template (`cancel`, `refunds`): how a review lines them up. */
  id: string;
  heading: SiteWordText;
  paragraphs: Partial<Record<SiteWordLocale, string[]>>;
}

/** A policy page: the title and the sections, `{academy}` filled in when it is served. */
export interface SitePolicyContent {
  title: SiteWordText;
  sections: SitePolicySection[];
}

export type SitePolicyProblem =
  | "title_missing"
  | "title_long"
  | "sections_none"
  | "sections_many"
  | "section_id_invalid"
  | "section_id_duplicate"
  | "heading_long"
  | "paragraph_long"
  | "paragraphs_many"
  | "text_missing"
  | "has_markup"
  /** A link whose address is not https, mailto, tel or a page of the site ("[x](javascript:…)"). */
  | "link_unsafe"
  /** A link written wrong ("[words]" with no address, "[words](" never closed). */
  | "link_malformed"
  /** `**` opened and never closed. */
  | "bold_unclosed"
  /** A line starting with # that is not the one heading the site draws (`### Heading`). */
  | "heading_unsupported";

const SECTION_ID = /^[a-z][a-z0-9_-]{1,39}$/;

// --- the safe rich subset (board SitePolicies "Writing a policy") --------------------------------
//
// A policy paragraph is plain text with four marks, drawn by the site as elements and never as HTML:
//   `### Heading`      a smaller heading inside a section (one line)
//   `- item`           a list (consecutive lines, or a paragraph that is all items)
//   `**bold**`         bold
//   `[words](address)` a link: https, mailto, tel, or a page of the site (`/refunds`)
// `<` and `>` are refused (`has_markup`). The checks are the server's (a draft with an unsafe link
// is never stored, a policy with any problem is never published); the site draws whatever passes
// with the same rules (apps/sites/renderer/src/functions/policy-text.function.ts), and a link that does not pass is text there.

/** A link address a policy may carry, with whether it leaves the site (pure). */
export function policySafeHref(raw: string): { href: string; external: boolean } | null {
  const href = raw.trim();
  if (/^https:\/\/[^\s<>"']+$/i.test(href)) return { href, external: true };
  if (/^mailto:[^\s<>"']+$/i.test(href) || /^tel:[+\d][\d\s().-]*$/i.test(href))
    return { href, external: false };
  if (/^\/(?!\/)[^\s<>"']*$/.test(href)) return { href, external: false };
  return null;
}

/** What is wrong with one paragraph's marks (pure; empty = fine). */
export function policyRichProblems(
  paragraph: string,
): ("link_unsafe" | "link_malformed" | "bold_unclosed" | "heading_unsupported")[] {
  const out = new Set<"link_unsafe" | "link_malformed" | "bold_unclosed" | "heading_unsupported">();
  for (const raw of paragraph.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("#") && !/^### \S/.test(line)) out.add("heading_unsupported");
    // Whole links first, then what is left of the brackets.
    let rest = line;
    for (const m of line.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)) {
      if (!m[1]?.trim() || !m[2]?.trim()) out.add("link_malformed");
      else if (!policySafeHref(m[2])) out.add("link_unsafe");
      rest = rest.replace(m[0], "");
    }
    // "[words](" never closed, or "](" left over: a link that was meant and is not one.
    if (/\]\s*\(/.test(rest)) out.add("link_malformed");
    const stars = (line.match(/\*\*/g) ?? []).length;
    if (stars % 2 === 1) out.add("bold_unclosed");
  }
  return [...out];
}

/** The languages a policy has any words in (title, a heading or a paragraph), in table order. */
export function policyWrittenLocales(c: SitePolicyContent): SiteWordLocale[] {
  return SITE_WORD_LOCALES.filter(
    (l) =>
      !!c.title[l]?.trim() ||
      c.sections.some(
        (s) => !!s.heading[l]?.trim() || (s.paragraphs[l] ?? []).some((p) => p.trim()),
      ),
  );
}

/**
 * The languages a policy is checked in: the ones that must be there (`required`: English, Arabic
 * and Russian for a template; the site's default and its shipped languages for an academy) and any
 * other the policy has started, so a language is never shown half written. A language with no words
 * at all is optional: the site shows the default language's policy (pure).
 */
export function policyLocalesToCheck(
  c: SitePolicyContent,
  required: readonly SiteWordLocale[],
): SiteWordLocale[] {
  const started = new Set([...required, ...policyWrittenLocales(c)]);
  return SITE_WORD_LOCALES.filter((l) => started.has(l));
}

/** What is wrong with a policy for the languages it is written in (pure). */
export function policyProblems(
  c: SitePolicyContent,
  locales: readonly SiteWordLocale[],
): { problem: SitePolicyProblem; locale?: SiteWordLocale; section?: string }[] {
  const out: { problem: SitePolicyProblem; locale?: SiteWordLocale; section?: string }[] = [];
  if (!c.sections.length) out.push({ problem: "sections_none" });
  if (c.sections.length > SITE_POLICY_SECTIONS_MAX) out.push({ problem: "sections_many" });
  const seen = new Set<string>();
  for (const s of c.sections) {
    if (!SECTION_ID.test(s.id)) out.push({ problem: "section_id_invalid", section: s.id });
    if (seen.has(s.id)) out.push({ problem: "section_id_duplicate", section: s.id });
    seen.add(s.id);
  }
  for (const l of locales) {
    const title = c.title[l]?.trim() ?? "";
    if (!title) out.push({ problem: "title_missing", locale: l });
    if (title.length > siteLimitAtLeast(SITE_POLICY_TITLE_MAX, l))
      out.push({ problem: "title_long", locale: l });
    if (MARKUP.test(title)) out.push({ problem: "has_markup", locale: l });
    for (const s of c.sections) {
      const h = s.heading[l]?.trim() ?? "";
      const ps = s.paragraphs[l] ?? [];
      if (!h || !ps.length || ps.some((p) => !p.trim()))
        out.push({ problem: "text_missing", locale: l, section: s.id });
      if (h.length > siteLimitAtLeast(SITE_POLICY_HEADING_MAX, l))
        out.push({ problem: "heading_long", locale: l, section: s.id });
      if (ps.length > SITE_POLICY_PARAGRAPHS_MAX)
        out.push({ problem: "paragraphs_many", locale: l, section: s.id });
      if (ps.some((p) => p.length > siteLimitAtLeast(SITE_POLICY_PARAGRAPH_MAX, l)))
        out.push({ problem: "paragraph_long", locale: l, section: s.id });
      if (MARKUP.test(h) || ps.some((p) => MARKUP.test(p)))
        out.push({ problem: "has_markup", locale: l, section: s.id });
      for (const problem of new Set(ps.flatMap((p) => policyRichProblems(p))))
        out.push({ problem, locale: l, section: s.id });
    }
  }
  return out;
}

/** A section's text, to compare two sections (key order and spacing never count). */
const sectionText = (s: SitePolicySection | undefined): string =>
  s
    ? JSON.stringify([
        SITE_WORD_LOCALES.map((l) => s.heading[l]?.trim() ?? ""),
        SITE_WORD_LOCALES.map((l) => (s.paragraphs[l] ?? []).map((p) => p.trim())),
      ])
    : "";

/**
 * How one section stands after the platform template moved on (board "The template changed:
 * review needed"): the academy's version `mine` started from template section `base`; the template
 * now has `latest`.
 *   same           nothing to decide
 *   changed_by_you the academy changed it, the template did not move
 *   template_only  the template changed it, the academy did not ("Template only")
 *   both           both changed it ("You changed this", the template changed too)
 *   added          the template has a new section the academy lacks
 *   removed        the template dropped a section the academy has
 */
export type SitePolicyReviewState =
  | "same"
  | "changed_by_you"
  | "template_only"
  | "both"
  | "added"
  | "removed";

export interface SitePolicyReviewRow {
  id: string;
  state: SitePolicyReviewState;
}

/** The sections where the template and the academy differ, in the template's order (pure). */
export function policyReview(
  base: SitePolicyContent,
  latest: SitePolicyContent,
  mine: SitePolicyContent,
): SitePolicyReviewRow[] {
  const by = (c: SitePolicyContent) => new Map(c.sections.map((s) => [s.id, s]));
  const b = by(base);
  const t = by(latest);
  const m = by(mine);
  const ids = [
    ...latest.sections.map((s) => s.id),
    ...mine.sections.map((s) => s.id).filter((id) => !t.has(id)),
  ];
  const rows: SitePolicyReviewRow[] = [];
  for (const id of ids) {
    const inT = t.has(id);
    const inM = m.has(id);
    const tChanged = sectionText(b.get(id)) !== sectionText(t.get(id));
    const mChanged = sectionText(b.get(id)) !== sectionText(m.get(id));
    let state: SitePolicyReviewState;
    if (inT && !inM) state = b.has(id) ? "changed_by_you" : "added";
    else if (!inT && inM) state = b.has(id) && !mChanged ? "removed" : "changed_by_you";
    else if (sectionText(t.get(id)) === sectionText(m.get(id))) state = "same";
    else if (tChanged && mChanged) state = "both";
    else if (tChanged) state = "template_only";
    else state = "changed_by_you";
    rows.push({ id, state });
  }
  return rows;
}

/** Whether the template moved in a way the academy has to look at. */
export const policyNeedsReview = (rows: readonly SitePolicyReviewRow[]): boolean =>
  rows.some(
    (r) =>
      r.state === "template_only" ||
      r.state === "both" ||
      r.state === "added" ||
      r.state === "removed",
  );

/** The policy as the public site shows it: the text in one language, `{academy}` filled in. */
export interface PublicPolicy {
  kind: SitePolicyRecordKind;
  version: number;
  publishedAt: string;
  title: SiteWordText;
  sections: SitePolicySection[];
}

/** The published policies of an academy, only the kinds it has published. */
export type PublicPolicies = Partial<Record<SitePolicyRecordKind, PublicPolicy>>;

// --- the served extras ----------------------------------------------------------------------------

/** What `/sites/resolve` and `/sites/data` add for the sites app (words, money words, policies). */
export interface SiteWordsExtras {
  words: SiteWordsPayload;
  terms: SiteTerms;
  policies: PublicPolicies;
}
