/**
 * Legal and consent text on the landing fails closed (CTO rulings of 29 Nov 2026, ACA-2837): a
 * language shows its own words for it only when `@academorix/i18n` records a native review for it
 * (`definitions/locales.ts`, `legalTextWords` "own"); in every other language (review "machine" or
 * nothing recorded) the visitor reads the approved English text. Ordinary copy keeps its
 * translation whatever the mark.
 *
 * The product catalogues name their legal texts by key (`check.config.json` `legalTexts`). The
 * landing's dictionaries (`public/i18n/<code>.json`, `content/{ar,ru}`) are keyed by the English
 * text instead, and the same words ("On", "Back", "Choose") are ordinary copy in one place and
 * part of a consent in another, so this adapter names the landing's legal texts by where they sit:
 * a field path, the landing key, built the same way for a dataset document, the snapshot and the
 * seed (`landingKey`):
 *
 *   <root>.<field>.<field>…   root: `<type>.<slug>` for a document, `siteSettings`, `navigation`;
 *                            an array item adds `[<index>]`, or `[<index>:<_type>]` when it has one.
 *
 * `LANDING_LEGAL_TEXTS` has the shape of `legalTexts` (patterns, keys, except, each with its
 * reason). A pinned legal page (`./legal-pin.constant.ts`: every legal document, the /legal index, the v2.2
 * Trust Center) is legal text as a whole: `dictionaryFor` (`./translate.constant.ts`) drafts it with no
 * translation in such a language. Which languages: read from the review records on every call,
 * never a list here, so a language goes native on the landing by itself once its review is
 * recorded. The CI check is `scripts/land-legal.test.mjs` (with the shared legal-text detector of
 * `@academorix/i18n`, `legal-detector.json` `landing`).
 *
 * Hosting claims (ACA-2837 follow-up, CTO 29 Nov 2026): a marketing line that says where academy
 * data is hosted, stored or processed shows the approved English under the hosting-claim rule too.
 * Each such line is tagged by its landing key in `LANDING_LEGAL_TEXTS.hostingClaims` (one tag per
 * key, with its reason), never found by its wording, so a new line is caught by its tag. The
 * `hosting` pattern (a text naming Doha, or Milan since the interim EU hosting of 3 Dec 2026)
 * stays as it is, beside the tags.
 */
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { DEFAULT_LOCALE } from "../../../functions/i18n/locale.function";
import { legalWordsOf, type ReviewRecords } from "./legal-words.constant";

export {
  legalLangAttrs,
  legalWordsOf,
  machineLandingLocales,
  type LegalWords,
  type ReviewRecords,
} from "./legal-words.constant";

/** One rule of `LANDING_LEGAL_TEXTS`: a landing key pattern and why it is legal text. */
export interface LandingLegalPattern {
  match: string;
  why: string;
}

/** The landing's legal and consent texts by landing key: the `legalTexts` shape. */
export interface LandingLegalTexts {
  why: string;
  patterns: readonly LandingLegalPattern[];
  /** Landing key → why. */
  keys: Readonly<Record<string, string>>;
  /** Landing key → the ruling that puts it in every language. */
  except: Readonly<Record<string, string>>;
  /**
   * A text that says where academy data is hosted, wherever it sits, by its English: the same
   * pattern as `check.config.json` `fallbackToEnglish.pattern` (ACA-2125, the CTO ruling of 29 Nov
   * 2026: hosting texts stay English in every language with no native review recorded;
   * `scripts/land-legal.test.mjs` holds the two equal).
   */
  hosting: LandingLegalPattern;
  /**
   * The hosting claims by landing key: a marketing line that says where academy data is hosted,
   * stored or processed (data residency, the host and its region, a processing location), one tag
   * per key with its reason. In a language with no native review recorded each shows the English
   * document's text, like a legal key (`isHostingClaimKey`); a key goes native by itself once its
   * language's review is recorded. Tagged by key, never by wording: a new line of this kind is
   * given its tag here (`scripts/land-legal.test.mjs` refuses a tag that names no landing string).
   */
  hostingClaims: { why: string; keys: Readonly<Record<string, string>> };
}

/** The reasons a hosting claim is tagged (`LANDING_LEGAL_TEXTS.hostingClaims`). */
const HOSTED =
  "hosting claim: where academy data is hosted or stored (AWS in Milan, Italy, eu-south-1, for now; Google Cloud in Qatar before 3 Dec 2026; a Gulf location paused due to current circumstances; or a region or cell of its own)";
const PROCESSED =
  "hosting claim: where data is processed outside the host (AI in the US or EU, an outside app or provider and its country, data leaving the hosting country)";
const RESIDENCY =
  "hosting claim: the residency commitment (one region per academy, fixed at sign-up, written notice before data moves or within 72 hours after a forced move, copies deleted after a move, the return to the Gulf)";
const PROVIDER =
  "hosting claim: who hosts, deploys or runs a part of the service, and on whose servers";

export const LANDING_LEGAL_TEXTS: LandingLegalTexts = {
  why: "legal text: approved language until counsel/native sign-off (CTO rulings of 29 Nov 2026, ACA-2837). In a language with no native review recorded, each landing key below shows the English document's text; the dictionaries carry no entry used only there.",
  patterns: [
    {
      match: "^siteSettings\\.(?:consent|states\\.consent)\\.",
      why: "consent: the cookie and analytics consent banner, its preferences sheet, the saved note and the footer's Privacy choices: what a visitor agrees to (the platform's consent.* keys)",
    },
    {
      match:
        "\\.(?:forms?|booking)\\.(?:[A-Za-z]+\\.){0,2}(?:consent|consentError|consentName|privacy|privacyLink|privacyNote)(?:\\.|$)",
      why: "consent: the permission a visitor gives on a form (the tick-box line, its name, the error that asks for it) and the privacy line beside it",
    },
    {
      match: "\\[\\d+:(?:dpaRequest|subProcessorTable)\\]\\.",
      why: "DPA: the Trust centre's data processing agreement section (controller and processor, what the DPA commits to) and its sub-processor list (DPA Annex C)",
    },
    {
      match: "\\[\\d+:(?:aoSignHero|aoSignRecord)\\]\\.(?:doc|form)\\.(?:body|agree)$",
      why: "consent wording: the participation consent a guardian signs in the e-signatures example, in the first person (I agree, I've read the form and agree)",
    },
    {
      match: "\\[\\d+:aoAdsConsent\\]\\.quote$",
      why: "consent wording: the ad-measurement consent an adult reads and agrees to, quoted as it is recorded in the consent ledger",
    },
    {
      match: "^siteSettings\\.notices\\.legalDraft(?:Title|Body)$",
      why: "legal notice: a legal document under review, and the English version prevails",
    },
  ],
  keys: {
    "page.contact.sections[2:companyFacts].flight.privacy":
      "privacy statement: what the opening-hours picker does with the visitor's time zone (it starts from the device's time zone and stays on the device), a promise about personal data",
  },
  except: {},
  hosting: {
    match: "\\b(?:Doha|Milan)\\b",
    why: "data hosting: where academy data is hosted (AWS in Milan, Italy, for now, DPA v1.0.5 section 8; Google Cloud in Doha, Qatar before it)",
  },
  hostingClaims: {
    why: "hosting claims: a marketing line that says where academy data is hosted, stored or processed shows the approved English in a language with no native review recorded (ACA-2837 follow-up, CTO 29 Nov 2026), tagged here by landing key, one tag per key.",
    keys: {
      "page.about.sections[4:companyFacts].items[4].body": HOSTED,
      "page.enterprise.sections[3:entLevel].cards[3].shot.alt": HOSTED,
      "page.enterprise.sections[4:entSecurity].ledger[0].body": RESIDENCY,
      "page.enterprise.sections[4:entSecurity].ledger[0].whereNote": HOSTED,
      "page.enterprise.sections[4:entSecurity].ledger[1].where": PROCESSED,
      "page.enterprise.sections[4:entSecurity].ledger[2].whereNote": PROCESSED,
      "page.product-finance.sections[4:moduleOverview].figures[1].body": PROCESSED,
      "page.product-finance.sections[4:moduleOverview].figures[1].shot.alt": PROCESSED,
      "page.trust.sections[2:dataResidency].map.arcLabel": PROCESSED,
      "page.trust.sections[2:dataResidency].map.home.points[1]": PROCESSED,
      "page.trust.sections[2:dataResidency].map.home.points[2]": PROCESSED,
      "page.trust.sections[2:dataResidency].map.legend.ai": PROCESSED,
      "page.trust.sections[2:dataResidency].map.more[0].text": PROVIDER,
      "page.trust.sections[2:dataResidency].map.more[1].text": PROVIDER,
      "page.trust.sections[2:dataResidency].map.places[0].foot": RESIDENCY,
      "page.trust.sections[2:dataResidency].map.places[0].happens": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[0].listPoints[0]": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[0].listPoints[3]": PROVIDER,
      "page.trust.sections[2:dataResidency].map.places[0].role": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[1].chip": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[1].providerRegion": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[1].role": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[1].where": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[2].happens": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[2].listPoints[0]": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[2].points[0]": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[2].providerRegion": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[2].where": PROCESSED,
      "page.trust.sections[2:dataResidency].map.places[3].happens": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[3].listPoints[0]": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[3].listPoints[1]": RESIDENCY,
      "page.trust.sections[2:dataResidency].map.places[3].listWhere": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[3].providerRegion": HOSTED,
      "page.trust.sections[2:dataResidency].map.places[3].where": HOSTED,
      "page.trust.sections[2:dataResidency].points[0].body": RESIDENCY,
      "page.trust.sections[2:dataResidency].points[2].body": RESIDENCY,
      "page.trust.sections[2:dataResidency].points[2].title": RESIDENCY,
      // ACA-3137: each hosting location and its signed status (legal v1.0.5 privacy §10 and DPA §8)
      "page.trust.sections[3:regionCells].lede": RESIDENCY,
      "page.trust.sections[3:regionCells].cells[0].body": HOSTED,
      "page.trust.sections[3:regionCells].cells[0].points[0]": HOSTED,
      "page.trust.sections[3:regionCells].cells[0].points[2]": RESIDENCY,
      "page.trust.sections[3:regionCells].cells[0].points[3]": RESIDENCY,
      "page.trust.sections[3:regionCells].cells[1].body": HOSTED,
      "page.trust.sections[3:regionCells].cells[1].points[0]": RESIDENCY,
      "page.trust.sections[3:regionCells].cells[2].body": HOSTED,
      "page.trust.sections[3:regionCells].cells[2].points[0]": RESIDENCY,
      "page.trust.sections[3:regionCells].cells[3].body": HOSTED,
      "page.trust.sections[3:regionCells].cells[3].points[0]": RESIDENCY,
      "page.security.sections[8:trustRow].checks[3]": PROVIDER,
      "page.data-residency.sections[0:residencyHero].map.legend[2].body": PROCESSED,
      "page.data-residency.sections[0:residencyHero].map.lift.body": HOSTED,
      "page.data-residency.sections[0:residencyHero].map.pins[0].body": HOSTED,
      "page.data-residency.sections[0:residencyHero].map.pins[0].happens": HOSTED,
      "page.data-residency.sections[0:residencyHero].map.pins[1].body": HOSTED,
      "page.data-residency.sections[0:residencyHero].map.pins[1].happens": HOSTED,
      "page.data-residency.sections[0:residencyHero].map.pins[2].body": PROCESSED,
      "page.data-residency.sections[0:residencyHero].map.pins[2].providerRegion": PROCESSED,
      "page.data-residency.sections[1:trustSays].items[0].body": RESIDENCY,
      "page.data-residency.sections[2:trustRow].checks[2]": RESIDENCY,
      "page.data-residency.sections[2:trustRow].shot.alt": HOSTED,
      "page.data-residency.sections[3:regionCells].cells[0].body": HOSTED,
      "page.data-residency.sections[3:regionCells].cells[0].points[0]": HOSTED,
      "page.data-residency.sections[3:regionCells].cells[0].points[2]": RESIDENCY,
      "page.data-residency.sections[3:regionCells].cells[0].points[3]": RESIDENCY,
      "page.data-residency.sections[3:regionCells].cells[1].body": HOSTED,
      "page.data-residency.sections[3:regionCells].cells[1].points[0]": RESIDENCY,
      "page.data-residency.sections[3:regionCells].cells[2].body": HOSTED,
      "page.data-residency.sections[3:regionCells].cells[2].points[0]": RESIDENCY,
      "page.data-residency.sections[3:regionCells].cells[3].body": HOSTED,
      "page.data-residency.sections[3:regionCells].cells[3].points[0]": RESIDENCY,
      "page.data-residency.sections[3:regionCells].title": RESIDENCY,
      "page.data-residency.sections[4:trustProviders].eyebrow": PROCESSED,
      "page.data-residency.sections[4:trustProviders].lede": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[0].body": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[0].where": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[1].where": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[1].whereNote": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[2].where": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[3].where": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[4].where": PROCESSED,
      "page.data-residency.sections[4:trustProviders].rows[5].where": PROCESSED,
      "page.data-residency.sections[6:trustSteps].items[1].body": PROCESSED,
      "page.data-residency.sections[6:trustSteps].items[2].body": PROCESSED,
      "page.data-residency.sections[6:trustSteps].items[2].title": PROCESSED,
      "page.data-residency.sections[6:trustSteps].lede": PROCESSED,
      "page.data-residency.sections[6:trustSteps].rules.items[5]": PROCESSED,
      "page.data-residency.sections[8:trustQa].items[0].a": RESIDENCY,
      "page.ai.sections[2:aiJourney].chapters[3].steps[0].specs[2]": PROCESSED,
      "page.ai.sections[2:aiJourney].chapters[5].steps[0].specs[1]": PROCESSED,
      "page.ai.sections[2:aiJourney].chapters[5].steps[0].specs[3]": PROCESSED,
      "page.ai.sections[2:aiJourney].stage[131].text": PROCESSED,
      "page.ai.sections[7:aiConsent].regions[0].body": HOSTED,
      "page.ai.sections[7:aiConsent].regions[0].chip": HOSTED,
      "page.ai.sections[7:aiConsent].regions[1].body": PROCESSED,
      "page.ai.sections[7:aiConsent].regions[1].chip": PROCESSED,
      "page.demo.sections[4:linkGrid].items[0].body": HOSTED,
      // ACA-3137 wave e5 (CTO ruling, 3 Dec 2026): the demo details name no place; the answer stays tagged.
      "page.demo.sections[3:faq].items[3].a": HOSTED,
      "page.demo.sections[4:linkGrid].items[0].title": HOSTED,
      "page.enterprise.sections[4:entSecurity].ledger[2].body": HOSTED,
      "page.enterprise.sections[4:entSecurity].ledger[2].where": HOSTED,
      "page.enterprise.sections[6:entContact].form.note": HOSTED,
      "page.oversight.sections[10:ovsBriefing].form.note": HOSTED,
      "page.product-branches.sections[8:moduleChecklist].groups[0].items[5].text": RESIDENCY,
      "page.oversight.sections[5:ovsPrivacy].lede": PROCESSED,
      "page.oversight.sections[7:ovsBuilt].columns[2].items[5]": HOSTED,
      "page.oversight.sections[9:ovsStart].faq[4].a": HOSTED,
      "page.integration-quickbooks.sections[2:integrationBody].side.facts[7].value": PROCESSED,
      "page.integration-quickbooks.sections[2:integrationBody].steps.items[1].body": PROCESSED,
      "page.integration-quickbooks.sections[2:integrationBody].steps.items[1].title": PROCESSED,
      "page.integration-xero.sections[2:integrationBody].steps.items[1].title": PROCESSED,
      "page.integration-odoo.sections[2:integrationBody].steps.items[1].title": PROCESSED,
      // ACA-3153: the public help chat's notice line (AI processed in the US or EU).
      "siteSettings.helpChat.notice": PROCESSED,
    },
  },
};

const PATTERNS = LANDING_LEGAL_TEXTS.patterns.map((p) => new RegExp(p.match));
const HOSTING = new RegExp(LANDING_LEGAL_TEXTS.hosting.match);

/** Whether an English text says where academy data is hosted (`LANDING_LEGAL_TEXTS.hosting`). */
export function isHostingText(english: unknown): boolean {
  return typeof english === "string" && HOSTING.test(english);
}

/** Whether the line at landing key `key` is tagged a hosting claim (`LANDING_LEGAL_TEXTS.hostingClaims`). */
export function isHostingClaimKey(key: string): boolean {
  return Object.hasOwn(LANDING_LEGAL_TEXTS.hostingClaims.keys, key);
}

/** Whether the string at landing key `key` is legal or consent text (`LANDING_LEGAL_TEXTS`). */
export function isLandingLegalKey(key: string): boolean {
  if (Object.hasOwn(LANDING_LEGAL_TEXTS.except, key)) return false;
  return Object.hasOwn(LANDING_LEGAL_TEXTS.keys, key) || PATTERNS.some((re) => re.test(key));
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The landing key of an array item: `[<index>]`, or `[<index>:<_type>]` when it has a type. */
export function itemKey(parent: string, index: number, item: unknown): string {
  const type = isRecord(item) && typeof item._type === "string" ? `:${item._type}` : "";
  return `${parent}[${index}${type}]`;
}

/** The landing key of a field. */
export function fieldKey(parent: string, field: string): string {
  return parent ? `${parent}.${field}` : field;
}

/** The landing key root of the site settings. */
export const SITE_SETTINGS_ROOT = "siteSettings";

/** The landing key root of the navigation. */
export const NAVIGATION_ROOT = "navigation";

/** The landing key root of a document (`page.trust`), as the seed and the loader name it. */
export function docRoot(doc: { _type: string; slug: string }): string {
  return `${doc._type}.${doc.slug}`;
}

/** The English twin of a translated array item: the item with the same `_key`, else the same index. */
function twinOf(english: unknown, index: number, item: unknown): unknown {
  if (!Array.isArray(english)) return undefined;
  const key = isRecord(item) && typeof item._key === "string" ? item._key : null;
  if (key !== null) {
    const same = english.find((e) => isRecord(e) && e._key === key);
    if (same !== undefined) return same;
  }
  return english[index];
}

/**
 * Whether the value at `key` shows its English twin `en`: a legal landing key, a tagged hosting
 * claim, or a hosting text.
 */
function showsEnglish(key: string, en: unknown): boolean {
  return (
    en !== undefined && (isLandingLegalKey(key) || isHostingClaimKey(key) || isHostingText(en))
  );
}

/**
 * Puts the English value at every legal landing key, tagged hosting claim and hosting text under
 * `key` into `node`, in place.
 */
function overlay(node: unknown, english: unknown, key: string): void {
  if (Array.isArray(node)) {
    node.forEach((item, i) => {
      const k = itemKey(key, i, item);
      const en = twinOf(english, i, item);
      if (showsEnglish(k, en)) node[i] = structuredClone(en);
      else overlay(item, en, k);
    });
    return;
  }
  if (!isRecord(node)) return;
  for (const [field, child] of Object.entries(node)) {
    const k = fieldKey(key, field);
    const en = isRecord(english) ? english[field] : undefined;
    if (showsEnglish(k, en)) node[field] = structuredClone(en);
    else overlay(child, en, k);
  }
}

/**
 * `localized` (a document, the site settings: drafted by a dictionary or read from the dataset in
 * `locale`) with the English text of `english` (the same value in English) at every legal landing
 * key and tagged hosting claim under `root` and for every hosting text, when `locale` shows the
 * approved English for legal text. Unchanged (the same object) in English and in a language with a
 * native review recorded (Arabic).
 */
export function withLegalEnglish<T>(
  localized: T,
  english: unknown,
  root: string,
  locale: string,
  records: ReviewRecords = ACADEMORIX_LOCALES,
): T {
  if (locale === DEFAULT_LOCALE || legalWordsOf(locale, records) === "own") return localized;
  const out = structuredClone(localized);
  overlay(out, english, root);
  return out;
}

/*
 * Hosting claims from code, never from the dataset (ACA-3137 wave e3, CTO ruling of 3 Dec 2026). Sanity
 * writes are blocked, so a dataset document or the dataset's site settings can still name the former
 * place: the Contact map's `flight.doha` ("Doha, Qatar") and `flight.mapHome`, or any line that says
 * where academy data is hosted. Each such value shows the repository's signed words (AWS in Milan,
 * Italy, for now: legal v1.0.5) in every language, whatever the dataset holds.
 */

/** The fields whose words are always the repository's: the Contact map's stored-data mark and its read-out. */
const REPO_HOSTING_FIELDS: readonly RegExp[] = [/\[\d+:companyFacts\]\.flight\.(?:doha|mapHome)$/];

/**
 * A text naming where academy data is hosted, now or before, or a place it must never be said to be
 * hosted (wave e5, 3 Dec 2026), in English, Arabic and Russian: Doha, Qatar (and Qatari), Google Cloud
 * or GCP, Milan or Italy, the UAE named as where data is stored or hosted, and the removed "one
 * exception" claim (the signed rows name every place that processes data). Any string field a dataset
 * document renders is checked, not only the tagged hosting keys.
 */
const HOSTING_PLACE = new RegExp(
  [
    String.raw`\b(?:Doha|Qatar|Qatari|Milan|Italy|Google[\s-]?Cloud|GCP|one exception)\b`,
    "الدوحة|قطر|ميلانو|إيطاليا|جوجل كلاود|غوغل كلاود|قوقل كلاود|سحابة جوجل|خدمات جوجل السحابية|الاستثناء الوحيد|استثناء واحد",
    "Доха|Катар|Милан|Итали|Google Cloud|единственное исключение|одно исключение",
    String.raw`\b(?:stored|hosted|kept|stays?|held|data centre)\b[^.;]{0,60}\b(?:UAE|United Arab Emirates|Emirates)\b`,
    "(?:تُخزَّن|تخزن|تُستضاف|تستضاف|مخزّنة|مخزنة|مستضافة|تبقى|يبقى)[^.؛]{0,60}الإمارات",
    "(?:хранятся|размещены|размещается)[^.;]{0,60}ОАЭ",
  ].join("|"),
  "i",
);

/** Whether the value at `key` shows the repository's `repo` instead of the dataset's `value`. */
function repoWins(key: string, value: unknown, repo: unknown): boolean {
  if (repo === undefined) return false;
  if (REPO_HOSTING_FIELDS.some((re) => re.test(key)) || isHostingClaimKey(key)) return true;
  return (
    typeof value === "string" &&
    typeof repo === "string" &&
    (HOSTING_PLACE.test(value) || HOSTING_PLACE.test(repo))
  );
}

/** Puts the repository's value at every hosting claim under `key` into `node`, in place. */
function overlayRepo(node: unknown, repo: unknown, key: string): void {
  if (Array.isArray(node)) {
    node.forEach((item, i) => {
      const k = itemKey(key, i, item);
      const twin = twinOf(repo, i, item);
      if (repoWins(k, item, twin)) node[i] = structuredClone(twin);
      else overlayRepo(item, twin, k);
    });
    return;
  }
  if (!isRecord(node)) return;
  for (const [field, child] of Object.entries(node)) {
    const k = fieldKey(key, field);
    const twin = isRecord(repo) ? repo[field] : undefined;
    if (repoWins(k, child, twin)) node[field] = structuredClone(twin);
    else overlayRepo(child, twin, k);
  }
}

/**
 * `dataset` (a document or the site settings read from Sanity, in any language) with the
 * repository's words (`repo`: the snapshot's twin, drafted into the same language) at every hosting
 * claim under `root`: the fields `REPO_HOSTING_FIELDS` names, every tagged hosting claim
 * (`LANDING_LEGAL_TEXTS.hostingClaims`) and every text that names Doha or Milan on either side. A
 * value with no twin in `repo` stays as it is. Returns a copy; `dataset` is not changed.
 */
export function withRepoHostingWords<T>(dataset: T, repo: unknown, root: string): T {
  if (repo === undefined || repo === null || repo === dataset) return dataset;
  const out = structuredClone(dataset);
  overlayRepo(out, repo, root);
  return out;
}
