import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { FAMILY_CONSENT_WORDING_KEYS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import { legalTextWords } from "../core/define-locales";

/*
 * ACA-2125: academy data, backups included, is hosted on Google Cloud in Doha, Qatar
 * (me-central1) until the announced move to AWS in the UAE (DPA v1.0 section 8, Privacy section
 * 10). No catalogue value may say the data is stored, kept or hosted in the UAE or "in this
 * country". A key that names the UAE for another true reason is allow-listed below by name.
 *
 * Covered: every catalogue whose words this test can read (CLAIMS below: en / ar / ru), every
 * other catalogue (a hosting text there must fall back to English until a native reader
 * translates the new words), the Help Centre articles (apps/docs, the MDX behind
 * help.academorix.com) and the assistant's generated help corpora. Which catalogue falls back is
 * read from its review mark (definitions/locales.ts) and from CLAIMS, never from a list here.
 */

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
const LOCALES_DIR = join(ROOT, "packages/figentra/i18n/locales");

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const catalogue = (code: string): Record<string, unknown> => {
  const v: unknown = JSON.parse(readFileSync(join(LOCALES_DIR, `${code}.json`), "utf8"));
  if (!isRecord(v)) throw new Error(`${code}.json is not a catalogue`);
  return v;
};
const en = catalogue("en");

/**
 * Keys that name the UAE for another true reason AND would otherwise trip a pattern below (key ->
 * reason). Empty today: the four keys listed before (the VAT number hint, UAE PASS consent and
 * help, the VAT period) trip no pattern, so they need no exception.
 */
const ALLOWED: Readonly<Record<string, string>> = {};

// Arabic diacritics (harakat, shadda, sukun, dagger alif) vary between writers; match without them.
const bare = (s: string) => s.replace(/[ً-ْٰ]/g, "");

const CLAIMS: Record<"en" | "ar" | "ru", readonly RegExp[]> = {
  en: [
    /\b(stor(?:e|ed|es|age)|stays?|kept|keeps?|hosted|hosts|servers?|resides?|held|saved|data|video|clips?|private)\b[^.;]{0,60}\b(?:in|within|inside)\s+(?:the\s+)?(?:UAE|United Arab Emirates)\b/i,
    /\bin this country\b/i,
    /\(Academorix, UAE\)/,
    /\bnever leaves? the (?:UAE|United Arab Emirates)\b/i,
    /\bAWS UAE region\b/i,
    /\blocated in (?:the )?(?:UAE|United Arab Emirates)\b/i,
  ],
  ar: [
    /(تخزن|يخزن|مخزنة|مخزن|تبقى|يبقى|تحفظ|يحفظ|محفوظة|تستضاف|يستضاف|مستضاف|خوادم|تخزين|بيانات|البيانات|الفيديو|المقاطع|الخاص)[^.؛]{0,60}(?:في|داخل)\s+الإمارات(?!ية)/,
    /في هذا البلد|في هذه الدولة/,
    /\(أكاديموريكس، الإمارات\)/,
    /في دولة الإمارات/,
  ],
  ru: [
    /(хран[а-яё]*|оста[а-яё]*|размещ[а-яё]*|сервер[а-яё]*|данн[а-яё]*|видео|клип[а-яё]*|закрыт[а-яё]*)[^.;]{0,60}\sв\s+ОАЭ/i,
    /в этой стране/i,
    /\(Academorix, ОАЭ\)/,
    /в Объедин[её]нных Арабских Эмиратах/i,
    /на территории ОАЭ/i,
  ],
};

type Lang = keyof typeof CLAIMS;
const claims = (lang: Lang, text: string) =>
  CLAIMS[lang].some((re) => re.test(lang === "ar" ? bare(text) : text));
const isClaimsLanguage = (code: string): code is Lang => Object.hasOwn(CLAIMS, code);
const CLAIMS_LANGUAGES = Object.keys(CLAIMS).filter(isClaimsLanguage);

const CATALOGS: Record<Lang, Record<string, unknown>> = {
  en,
  ar: catalogue("ar"),
  ru: catalogue("ru"),
};

/**
 * The claims languages whose catalogue keeps its own words (a native review on record): the others
 * fall back to English for hosting texts (the last block below), so their phrase is the English.
 */
const KEEPS_OWN_WORDS = CLAIMS_LANGUAGES.filter(
  (lang) => legalTextWords(ACADEMORIX_LOCALES.get(lang)) === "own",
);

/** Prose as a reader sees it: one line, no Markdown emphasis. */
const prose = (s: string) => s.replace(/\*\*|__/g, "").replace(/\s+/g, " ");

describe("no catalogue value claims academy data is hosted in the UAE (ACA-2125)", () => {
  for (const lang of CLAIMS_LANGUAGES)
    it(`${lang}: every storage or hosting claim names Doha, Qatar, not the UAE`, () => {
      const offenders = Object.entries(CATALOGS[lang])
        .filter(([key]) => !(key in ALLOWED))
        .filter(([, value]) => typeof value === "string" && claims(lang, value))
        .map(([key]) => key);
      expect(offenders).toEqual([]);
    });

  it("every allow-listed key still exists, has a reason, and would otherwise trip a pattern", () => {
    const idle: string[] = [];
    for (const [key, reason] of Object.entries(ALLOWED)) {
      expect(typeof en[key], key).toBe("string");
      expect(reason.length).toBeGreaterThan(10);
      const trips = CLAIMS_LANGUAGES.some((lang) => {
        const v = CATALOGS[lang][key];
        return typeof v === "string" && claims(lang, v);
      });
      if (!trips) idle.push(key);
    }
    // A key that trips no pattern needs no exception: drop it from ALLOWED.
    expect(idle).toEqual([]);
  });

  it("a hosting text that takes the place as {region} keeps the argument in every language", () => {
    const key = "console.website.widgets.usage.how.hosting";
    expect(KEEPS_OWN_WORDS).toContain("en");
    for (const lang of KEEPS_OWN_WORDS)
      expect(CATALOGS[lang][key], `${lang} ${key}`).toContain("{region}");
  });

  it("each new pattern catches the claim it was added for", () => {
    for (const [lang, text] of [
      ["en", "Your data never leaves the UAE."],
      ["en", "Hosted in the AWS UAE region."],
      ["en", "Our servers are located in the UAE."],
      ["ar", "تُحفظ السجلات في دولة الإمارات."],
      ["ru", "Записи хранятся в Объединённых Арабских Эмиратах."],
      ["ru", "Данные находятся на территории ОАЭ."],
    ] as const)
      expect(claims(lang, text), text).toBe(true);
    expect(claims("en", "We intend to move it to Amazon Web Services in the UAE.")).toBe(false);
  });

  it("the texts that say where data lives use the one shared phrase", () => {
    // A key that takes the place as `{region}` (dataRegionHosting) carries no fixed phrase.
    const PHRASE: Record<Lang, string> = {
      en: "hosted on Google Cloud in Doha, Qatar",
      ar: "على Google Cloud في الدوحة، قطر",
      ru: "в Google Cloud в Дохе, Катар",
    };
    for (const key of HOSTING_KEYS.filter(
      (k) =>
        !k.startsWith("dataRegion.") &&
        !/signup|regionRowBody|chatProvider|usage\.how\.hosting/.test(k),
    ))
      for (const lang of KEEPS_OWN_WORDS)
        expect(CATALOGS[lang][key], `${lang} ${key}`).toContain(PHRASE[lang]);
  });
});

/**
 * Every key whose English text changed for ACA-2125 (where data is hosted). A beta translation of
 * one of them still says the old words, so the beta catalogues must not carry it: the reader gets
 * the English until a native reader translates the new text.
 */
const HOSTING_KEYS = [
  "console.settings.privacy.regionHelper",
  "console.settings.privacy.regionRowBody",
  "console.assistant.notice.to",
  "mobile.safety.consentKind.ai.description",
  "mobile.safety.consentKind.ai.descriptionSelf",
  "mobile.safety.consentKind.video_analysis.description",
  "mobile.safety.consentKind.skills_challenges.description",
  // R6 (ACA-2584): the adult athlete's own wording of the same two consents.
  "mobile.safety.consentKind.video_analysis.descriptionSelf",
  "mobile.safety.consentKind.skills_challenges.descriptionSelf",
  "console.care.safety.kit.consentKindDescription.skills_challenges",
  "console.trialVideo.consent.text.guardian",
  "console.trialVideo.consent.text.trialist",
  "console.video.highlights.privacyNote",
  "console.trialVideo.uploadHelp",
  "console.skills.howNote",
  "mobile.skills.howNote",
  "support.chat.privacy.chatwoot",
  "setting.option.chatProvider.chatwoot",
  "dataRegion.storedIn",
  "dataRegion.chipLabel",
  "dataRegion.helpLink",
  "console.signup.academy.region",
  "console.signup.academy.regionHint",
  "console.website.widgets.usage.how.hosting",
] as const;

/**
 * The one exemption from the English fallback below, and nothing else: the first-use family
 * consent's storage and processing points, which every family sees (CTO ruling of 28 Nov,
 * ACA-2523). A catalogue with its own words for legal and consent text (review not "machine")
 * writes them in its language, held by the family-consent drift test
 * (`family-consent-wording.test.ts`) to the places the consent names, stricter than falling back
 * to English. A machine-translated catalogue (review "machine", CTO ruling of 29 Nov 2026) gets no
 * exemption: both points show the approved English until a native review. Exactly these two
 * keys; any third key is refused by the test below.
 */
const RULED_IN_EVERY_LANGUAGE: ReadonlySet<string> = new Set([
  "familyConsent.point.storage.body",
  "familyConsent.point.processing.body",
]);

/** An English text that names Doha: its translation must be read before it is shown. */
const namesDoha = (key: string) => {
  const v = en[key];
  return typeof v === "string" && /\bDoha\b/.test(v);
};

/**
 * The hosting texts a catalogue translates but must leave to English: an ACA-2125 key, a future
 * hosting text (its English names Doha) that is not one of the two exempt keys, and the two exempt
 * keys themselves when the catalogue does not keep its own words (`ownWords` false).
 */
const unreadHostingTexts = (catalog: Record<string, unknown>, ownWords: boolean): string[] => [
  ...new Set([
    ...HOSTING_KEYS.filter((k) => k in catalog),
    ...Object.keys(catalog).filter(
      (k) =>
        (namesDoha(k) && !RULED_IN_EVERY_LANGUAGE.has(k)) ||
        (!ownWords && RULED_IN_EVERY_LANGUAGE.has(k)),
    ),
  ]),
];

/** The languages with a catalogue of their own, the source excepted. */
const TRANSLATIONS = ACADEMORIX_LOCALES.codes.filter(
  (c) => c !== ACADEMORIX_LOCALES.defaultLocale && existsSync(join(LOCALES_DIR, `${c}.json`)),
);
/** Whether a catalogue keeps its own words for legal and consent text (its review mark). */
const ownWords = (code: (typeof TRANSLATIONS)[number]) =>
  legalTextWords(ACADEMORIX_LOCALES.get(code)) === "own";
/**
 * A catalogue may say where data is hosted in its own words only when this test reads them
 * (CLAIMS) and it is not machine-translated; every other one falls back to English.
 */
const FALLS_BACK = TRANSLATIONS.filter((c) => !(isClaimsLanguage(c) && ownWords(c)));

describe("the newer catalogues fall back to English for hosting texts (ACA-2125)", () => {
  it("every catalogue is either read for claims here or falls back, by its review mark", () => {
    expect(TRANSLATIONS.length).toBe(14);
    const read = TRANSLATIONS.filter((c) => !FALLS_BACK.includes(c));
    expect(read.every((c) => isClaimsLanguage(c) && ownWords(c))).toBe(true);
    // A machine-translated catalogue always falls back, whatever CLAIMS can read.
    expect(TRANSLATIONS.filter((c) => !ownWords(c) && !FALLS_BACK.includes(c))).toEqual([]);
  });

  it("the exemption names exactly the two family consent keys the drift test pins", () => {
    expect([...RULED_IN_EVERY_LANGUAGE].sort()).toEqual([
      "familyConsent.point.processing.body",
      "familyConsent.point.storage.body",
    ]);
    expect([...RULED_IN_EVERY_LANGUAGE].sort()).toEqual(
      Object.values(FAMILY_CONSENT_WORDING_KEYS).sort(),
    );
  });

  it("the exemption refuses any third key, and holds only where a catalogue keeps its own words", () => {
    const third =
      Object.keys(en).find((k) => namesDoha(k) && !RULED_IN_EVERY_LANGUAGE.has(k)) ?? "";
    expect(third, "an English text that names Doha outside the exemption").not.toBe("");
    const exempt = Object.fromEntries([...RULED_IN_EVERY_LANGUAGE].map((k) => [k, "traduit"]));
    expect(unreadHostingTexts(exempt, true)).toEqual([]);
    expect(unreadHostingTexts({ ...exempt, [third]: "traduit" }, true)).toEqual([third]);
    // A machine-translated catalogue: both family consent points must show English.
    expect(unreadHostingTexts(exempt, false).sort()).toEqual([...RULED_IN_EVERY_LANGUAGE].sort());
  });

  for (const code of FALLS_BACK)
    it(`${code}.json: carries no translation of a hosting text (falls back to English)`, () => {
      const unread = unreadHostingTexts(catalogue(code), ownWords(code));
      expect(
        unread,
        `${code} (review ${ACADEMORIX_LOCALES.get(code).review ?? "not recorded"}) must show English for: ${unread.join(", ")}`,
      ).toEqual([]);
    });
});

describe("the Help Centre and the assistant's help corpora say Doha, not the UAE (ACA-2125)", () => {
  const mdx = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? mdx(join(dir, d.name)) : d.name.endsWith(".mdx") ? [join(dir, d.name)] : [],
    );

  it("no Help Centre article (apps/docs) claims UAE storage", () => {
    const files = mdx(join(ROOT, "apps/docs/content/docs"));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) => claims("en", prose(readFileSync(f, "utf8"))));
    expect(offenders.map((f) => f.slice(ROOT.length))).toEqual([]);
  });

  it("the article on where data is stored names the DPA hosting", () => {
    const page = prose(
      readFileSync(
        join(ROOT, "apps/docs/content/docs/privacy-and-data/where-data-is-stored.mdx"),
        "utf8",
      ),
    );
    expect(page).toContain("hosted on Google Cloud in Doha, Qatar (me-central1)");
    expect(page).toContain("with at least 14 days' written notice");
  });

  /** The string literals of a generated corpus file, by name (`en: "…"`, `PUBLIC_HELP_CORPUS = "…"`). */
  const literals = (file: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const m of readFileSync(join(ROOT, file), "utf8").matchAll(
      /^\s*(?:export const )?([A-Za-z_]+)(?::| =) ("(?:[^"\\]|\\.)*")[,;]$/gm,
    )) {
      const value: unknown = JSON.parse(m[2] ?? '""');
      if (m[1] && typeof value === "string") out[m[1]] = value;
    }
    return out;
  };

  it("the in-app help corpus (help-corpus.ts) makes no UAE storage claim in en, ar or ru", () => {
    const corpus = literals("services/insights/assistant/generated/help-corpus.ts");
    expect(Object.keys(corpus).sort()).toEqual(["ar", "en", "ru"]);
    const offenders = (["en", "ar", "ru"] as const).flatMap((lang) =>
      (corpus[lang] ?? "")
        .split("\n")
        .filter((line) => claims(lang, prose(line)))
        .map((l) => `${lang}: ${l}`),
    );
    expect(offenders).toEqual([]);
    expect(corpus.en).toContain("hosted on Google Cloud in Doha, Qatar");
  });

  // The public help corpus is generated from the marketing site's pages (apps/web), whose hosting
  // words are fixed by ACA-2108. Until that lands and the corpus is regenerated this test is
  it("the public help corpus makes no UAE storage claim", () => {
    const corpus = literals("services/insights/assistant/generated/public-help-corpus.ts");
    const text = corpus.PUBLIC_HELP_CORPUS ?? "";
    expect(text.length).toBeGreaterThan(1000);
    const offenders = text.split("\n").filter((line) => claims("en", prose(line)));
    expect(offenders).toEqual([]);
  });
});
