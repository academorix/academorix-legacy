import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DATA_REGION_REGISTRY,
  dataRegionHosting,
  FAMILY_CONSENT_WORDING_KEYS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ACADEMORIX_LOCALES,
  hostingFallbackLocales,
  hostingReviewProblems,
  NEWER_LOCALES,
} from "../../definitions/locales";
import { legalTextWords } from "../../define-locales";
import { icuArguments } from "../check.ts";

/*
 * ACA-2125, then ACA-3137: academy data, backups included, is hosted with Amazon Web Services in
 * Helsinki, Finland, for now (the owner-signed interim EU hosting package of 3 Dec 2026, FIG-88; legal
 * v1.0.5, DPA section 8, Privacy section 10), while the Gulf locations are paused; it returns to the
 * Gulf when service there resumes. Until then it was Google Cloud in Doha, Qatar (me-central1). No
 * catalogue value may say the data is stored, kept or hosted in the UAE or "in this country". A
 * key that names the UAE for another true reason is allow-listed below by name.
 *
 * Covered: every catalogue whose words this test can read (CLAIMS below: en / ar / ru), every
 * other catalogue (a hosting text there must fall back to English until a native reader
 * translates the new words), the Help Centre articles (apps/academorix/docs, the MDX behind
 * help.academorix.com) and the assistant's generated help corpora. Which catalogue falls back is
 * read from its review mark (definitions/locales.ts) and from CLAIMS, never from a list here;
 * a newer catalogue also needs its hosting wording review recorded (ACA-2624) before it lifts.
 */

const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));
const LOCALES_DIR = join(ROOT, "packages/figentra/i18n/assets/lang");

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const readCatalogue = (file: string): Record<string, unknown> => {
  const v: unknown = JSON.parse(readFileSync(join(LOCALES_DIR, file), "utf8"));
  if (!isRecord(v)) throw new Error(`${file} is not a catalogue`);
  return v;
};
/**
 * What ships for one language: the flat catalogue `assets/lang/<code>.json` plus every module
 * namespace moved out of it (ACA-3070: `assets/lang/<code>/<namespace>.json`, keys fully dotted),
 * so a hosting text that moved into a namespace is still read (ACA-3124).
 */
const catalogue = (code: string): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...readCatalogue(`${code}.json`) };
  const dir = join(LOCALES_DIR, code);
  if (existsSync(dir))
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort())
      Object.assign(merged, readCatalogue(join(code, file)));
  return merged;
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

/**
 * The residency switch (ACA-3074; ACA-3104): `residency.hostingAwsUae` in the flags registry. Off,
 * or not declared yet, members read today's place, Helsinki, Finland (the interim EU hosting, ACA-3137;
 * Doha, Qatar before it, ACA-2125). On in production, the
 * place is the UAE (the provider and its region, AWS me-central-1, stay on the operators' providers
 * page, never in a member label: ACA-2872 r4 below). The state is read from the registry's text
 * (this package does not depend on `@academorix/api`), never assumed here.
 */
const RESIDENCY_FLAG = "residency.hostingAwsUae";
const FLAGS_FILE = "packages/academorix/api/src/core/flags.ts";
type ResidencyState = "absent" | "off" | "on";

/**
 * The flag's production default in a flags registry source: "absent" when the key is not declared,
 * else "on" or "off". A declared key without a production default is an error, never a guess.
 */
const residencyState = (source: string): ResidencyState => {
  const start = source.indexOf(`"${RESIDENCY_FLAG}": {`);
  if (start < 0) return "absent";
  const rest = source.slice(start + RESIDENCY_FLAG.length + 2);
  const end = rest.search(/\n {2}(?:"[^"]+"|[A-Za-z]\w*): \{|\n\};/);
  const entry = end < 0 ? rest : rest.slice(0, end);
  const value = /\bdefault:\s*(?:\{[^}]*\bproduction:\s*)?(true|false)\b/.exec(entry)?.[1];
  if (!value) throw new Error(`${RESIDENCY_FLAG}: no production default in ${FLAGS_FILE}`);
  return value === "true" ? "on" : "off";
};

const RESIDENCY = residencyState(readFileSync(join(ROOT, FLAGS_FILE), "utf8"));

/** Today's member place (flag off or absent), as the registry's member words give it (ACA-3137). */
const TODAY_PLACE = {
  en: "Helsinki, Finland",
  ar: "هلسنكي، فنلندا",
  ru: "Хельсинки, Финляндия",
} as const;

/**
 * The English place a member reads, per flag state: Helsinki, Finland (for now) while off or absent, the
 * UAE once on.
 */
const MEMBER_PLACE: Readonly<Record<ResidencyState, RegExp>> = {
  absent: /^Helsinki, Finland(?:, for now)?$/,
  off: /^Helsinki, Finland(?:, for now)?$/,
  on: /^(?!.*\b(?:Doha|Milan)\b).*\b(?:United Arab Emirates|UAE)\b/,
};

describe("no catalogue value claims academy data is hosted in the UAE (ACA-2125)", () => {
  for (const lang of CLAIMS_LANGUAGES)
    it(`${lang}: every storage or hosting claim names Helsinki, Finland, not the UAE`, () => {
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
    // A key that takes the place as `{region}` (dataRegionHosting) carries no fixed phrase, and a
    // member-facing label names the place alone (ACA-2872 r4, below).
    const PHRASE: Record<Lang, string> = {
      en: "hosted with Hetzner in Helsinki, Finland",
      ar: "لدى Hetzner في هلسنكي، فنلندا",
      ru: "в Amazon Web Services в Милане, Италия",
    };
    // The AI notice's "To whom" line is versioned notice text (`AI_NOTICE_VERSION`) the signed
    // interim EU package did not reword: it keeps its words until a new notice version (ACA-3137, a
    // CTO point), so it is held to no phrase here.
    const VERSIONED_NOTICE = "console.assistant.notice.to";
    for (const key of HOSTING_KEYS.filter(
      (k) =>
        !k.startsWith("dataRegion.") &&
        !MEMBER_HOSTING_LABEL_KEYS.includes(k) &&
        !/signup/.test(k) &&
        k !== VERSIONED_NOTICE,
    ))
      for (const lang of KEEPS_OWN_WORDS)
        expect(CATALOGS[lang][key], `${lang} ${key}`).toContain(PHRASE[lang]);
  });
});

/**
 * The member-facing labels that say where personal data is hosted (ACA-2872 r4, CTO 30 Nov 2026):
 * console Settings > Data and privacy (its row label, help link, helper and row body), the
 * organisation tables' and the switcher's "Personal data hosted in", the website widgets' "hosted
 * in" line, the family consent's "Where it is stored" point (console and phone) and the phone's
 * "Data hosted in" row. They name the place alone, "Helsinki, Finland"; the place they take as an
 * argument is the registry's member words (`dataRegionHosting(...).name`). The provider is due to
 * change (ACA-96), so none of them names it or a cloud region code: the provider detail stays on
 * the operators' providers page and in the sub-processor list. The consent descriptions (versioned
 * legal texts) keep the shared phrase above.
 */
const MEMBER_HOSTING_LABEL_KEYS: readonly string[] = [
  "dataRegion.storedIn",
  "dataRegion.helpLink",
  "dataRegion.personalDataHostedIn",
  "console.settings.privacy.regionTitle",
  "console.settings.privacy.regionHelper",
  "console.settings.privacy.regionRowBody",
  "console.website.widgets.usage.how.hosting",
  "familyConsent.point.storage.title",
  "familyConsent.point.storage.body",
];

/** A provider or a cloud region code, in any script the catalogues use. */
const PROVIDER = /Google|Encore|AWS|Amazon|Microsoft|Azure|me-central|europe-|us-central/i;

describe("member-facing hosting labels name the place only, never the provider (ACA-2872 r4)", () => {
  /** Every catalogue file: en, ar, ru and the twelve newer languages. */
  const dir = join(ROOT, "packages/figentra/i18n/assets/lang");
  const readCatalogue = (file: string): Record<string, unknown> =>
    JSON.parse(readFileSync(join(dir, file), "utf8"));
  const all: [string, Record<string, unknown>][] = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f): [string, Record<string, unknown>] => [f, readCatalogue(f)]);

  it("every member-facing label exists in each catalogue that keeps its own words", () => {
    // en and ar; ru falls back to English for hosting texts until a native review is recorded
    // (CTO ruling 29 Nov, the last block below), so it carries none of them (ACA-2630).
    expect(KEEPS_OWN_WORDS).toEqual(expect.arrayContaining(["en", "ar"]));
    for (const lang of KEEPS_OWN_WORDS)
      for (const key of MEMBER_HOSTING_LABEL_KEYS)
        expect(typeof CATALOGS[lang][key], `${lang} ${key}`).toBe("string");
  });

  it("no member-facing hosting string, in any catalogue, contains a provider or a region code", () => {
    expect(all.length).toBeGreaterThanOrEqual(15);
    const offenders = all.flatMap(([file, cat]) =>
      MEMBER_HOSTING_LABEL_KEYS.filter((key) => {
        const v = cat[key];
        return typeof v === "string" && PROVIDER.test(v);
      }).map((key) => `${file} ${key}`),
    );
    expect(offenders).toEqual([]);
  });

  it("the registry's member words are the place alone, in every catalogue language", () => {
    const PLACE = TODAY_PLACE;
    const hosted = DATA_REGION_REGISTRY.filter((r) => r.hosting);
    expect(hosted.length).toBeGreaterThanOrEqual(1);
    for (const region of hosted)
      for (const lang of ["en", "ar", "ru"] as const) {
        const h = dataRegionHosting(region, lang);
        expect(h?.name, `${region.id} ${lang}`).toBe(PLACE[lang]);
        // every member field, the sign-up card's `stored` line included
        for (const line of h ? Object.values(h) : [])
          expect(line, `${region.id} ${lang}: ${line}`).not.toMatch(PROVIDER);
      }
  });

  it("the hosting lines as members read them say 'Helsinki, Finland' and no provider", () => {
    const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae");
    const place = uae ? dataRegionHosting(uae, "en")?.name : undefined;
    expect(place).toBe("Helsinki, Finland");
    const widgets = String(en["console.website.widgets.usage.how.hosting"]).replace(
      "{region}",
      place ?? "",
    );
    expect(widgets).toBe("Counted and kept with the academy's data, hosted in Helsinki, Finland");
    expect(`${en["dataRegion.personalDataHostedIn"]} ${place}`).toBe(
      "Personal data hosted in Helsinki, Finland",
    );
    // Signed row 4, verbatim (RULING-e5 2(b)); it names the place alone, never the provider.
    expect(en["console.settings.privacy.regionHelper"]).toContain(
      "Your data is stored in Helsinki, Finland, for now. It returns to the Gulf when service there resumes.",
    );
    expect(CATALOGS.ar["console.settings.privacy.regionHelper"]).toContain("في هلسنكي، فنلندا");
    // ru has no native review recorded (CTO ruling 29 Nov): it shows the English. Once a review is
    // recorded this fails on purpose; then assert "в Дохе, Катар" here again (ACA-2630).
    expect(KEEPS_OWN_WORDS).not.toContain("ru");
    expect(CATALOGS.ru["console.settings.privacy.regionHelper"]).toBeUndefined();
  });

  it("the guard catches a provider or a region code planted in a member label", () => {
    for (const planted of [
      "Data hosted in Google Cloud",
      "Encore, on Google Cloud in Doha, Qatar",
      "AWS in the UAE",
      "Doha, Qatar (me-central1)",
    ])
      expect(planted).toMatch(PROVIDER);
    expect("Doha, Qatar").not.toMatch(PROVIDER);
    expect("Helsinki, Finland").not.toMatch(PROVIDER);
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
  "dataRegion.storedIn",
  "dataRegion.chipLabel",
  "dataRegion.helpLink",
  "dataRegion.personalDataHostedIn",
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

/**
 * An English text that names where data is hosted (Doha before 3 Dec 2026, Milan since the interim
 * EU hosting, Helsinki since the Hetzner pack of 9 Dec 2026): its translation must be read before it is shown.
 */
const namesDoha = (key: string) => {
  const v = en[key];
  return typeof v === "string" && /\b(?:Doha|Milan|Helsinki)\b/.test(v);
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

/**
 * Every hosting text a lifted catalogue must take from a native reader: the ACA-2125 keys and any
 * text whose English names Doha, except the two family consent keys ruled into every language.
 */
const hostingTexts = (): string[] => [
  ...new Set([
    ...HOSTING_KEYS,
    ...Object.keys(en).filter((k) => namesDoha(k) && !RULED_IN_EVERY_LANGUAGE.has(k)),
  ]),
];

/**
 * What a lifted catalogue still lacks ([] = nothing, ACA-2624): a hosting text that is missing,
 * still the English words, or that takes other arguments than the English (a `{region}` lost
 * would drop the place).
 */
const liftGaps = (catalog: Record<string, unknown>): string[] =>
  hostingTexts().filter((k) => {
    const source = en[k];
    const v = catalog[k];
    if (typeof v !== "string" || v.trim() === "" || v === source) return true;
    return (
      typeof source === "string" && icuArguments(v).join(",") !== icuArguments(source).join(",")
    );
  });

describe("the newer catalogues fall back to English for hosting texts until reviewed (ACA-2125, ACA-2624)", () => {
  const FALLING_BACK: readonly string[] = hostingFallbackLocales();
  /** Newer catalogues whose fallback is lifted (both review marks recorded); none today. */
  const LIFTED = NEWER_LOCALES.filter((lang) => !FALLING_BACK.includes(lang));

  it("every catalogue is either read for claims here or falls back, by its review mark", () => {
    expect(TRANSLATIONS.length).toBe(14);
    const read = TRANSLATIONS.filter((c) => !FALLS_BACK.includes(c));
    expect(read.every((c) => isClaimsLanguage(c) && ownWords(c))).toBe(true);
    // A machine-translated catalogue always falls back, whatever CLAIMS can read.
    expect(TRANSLATIONS.filter((c) => !ownWords(c) && !FALLS_BACK.includes(c))).toEqual([]);
  });

  it("the shared fallback list (hostingFallbackLocales) agrees with the review marks", () => {
    expect([...FALLING_BACK].sort()).toEqual([...FALLS_BACK].sort());
  });

  it("finds the twelve newer catalogues", () => {
    const newer: readonly string[] = NEWER_LOCALES;
    expect(TRANSLATIONS.filter((c) => newer.includes(c)).length).toBe(12);
    expect(NEWER_LOCALES).toEqual([
      "bn",
      "de",
      "es",
      "fa",
      "fil",
      "fr",
      "hi",
      "ml",
      "pt-BR",
      "tr",
      "ur",
      "zh-Hans",
    ]);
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

  for (const lang of LIFTED)
    it(`${lang}.json: carries the reviewed translation of every hosting text (fallback lifted)`, () => {
      expect(liftGaps(catalogue(lang))).toEqual([]);
    });
});

describe("lifting the English fallback for one reviewed language (ACA-2624)", () => {
  const REVIEW = { reader: "A native reader", reviewed: "2026-12-01" };

  it("the review record is well formed", () => {
    expect(hostingReviewProblems()).toEqual([]);
  });

  it("the check lets only a language that still falls back lack its hosting texts", () => {
    const config = JSON.parse(
      readFileSync(join(ROOT, "packages/figentra/i18n/check.config.json"), "utf8"),
    ) as { fallbackToEnglish: { targets: string[] } };
    const falling: readonly string[] = hostingFallbackLocales();
    const stale = config.fallbackToEnglish.targets.filter(
      (t) => !falling.includes(t.replace(/^assets\/lang\//, "").replace(/\.json$/, "")),
    );
    expect(stale).toEqual([]);
  });

  it("no review lifts none, and a hosting review alone never lifts a machine-translated catalogue", () => {
    // Every catalogue without a native review mark falls back (CTO ruling 29 Nov 2026), Russian too.
    const machine = TRANSLATIONS.filter((c) => !ownWords(c));
    expect(machine).toEqual(expect.arrayContaining([...NEWER_LOCALES, "ru"]));
    expect(hostingFallbackLocales({})).toEqual(machine);
    // The stricter rule wins: fr's hosting review is recorded, but its review mark is "machine".
    expect(ownWords("fr")).toBe(false);
    expect(hostingFallbackLocales({ fr: REVIEW })).toEqual(machine);
    expect(hostingFallbackLocales({ fr: REVIEW })).toContain("fr");
  });

  it("refuses a review with no reader, no day, or a language outside the newer twelve", () => {
    expect(hostingReviewProblems({ de: REVIEW })).toEqual([]);
    expect(
      hostingReviewProblems({
        ar: REVIEW,
        fr: { reader: " ", reviewed: "1 Dec 2026" },
      }),
    ).toEqual([
      "ar is not one of the newer catalogues",
      "fr names no reader",
      "fr has no review day (YYYY-MM-DD)",
    ]);
  });

  it("a lifted catalogue must carry every hosting text, translated, with the English arguments", () => {
    const all = hostingTexts();
    expect(all).toEqual(expect.arrayContaining([...HOSTING_KEYS]));
    expect(all.length).toBeGreaterThan(HOSTING_KEYS.length);
    // Nothing yet: every hosting text is a gap.
    expect(liftGaps({})).toEqual(all);
    // The Arabic catalogue is a natively reviewed one: as a stand-in it fills every gap.
    const ar = CATALOGS.ar;
    expect(liftGaps(ar)).toEqual([]);
    // English left in place, or a lost `{region}`, is still a gap.
    const key = "console.website.widgets.usage.how.hosting";
    expect(liftGaps({ ...ar, [key]: en[key] })).toEqual([key]);
    expect(liftGaps({ ...ar, [key]: "محفوظة في الدوحة" })).toEqual([key]);
  });
});

describe("the Help Centre and the assistant's help corpora say Milan, not the UAE (ACA-2125, ACA-3137)", () => {
  const mdx = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? mdx(join(dir, d.name)) : d.name.endsWith(".mdx") ? [join(dir, d.name)] : [],
    );

  it("no Help Centre article (apps/academorix/docs) claims UAE storage", () => {
    const files = mdx(join(ROOT, "apps/academorix/docs/src/content/docs"));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) => claims("en", prose(readFileSync(f, "utf8"))));
    expect(offenders.map((f) => f.slice(ROOT.length))).toEqual([]);
  });

  it("the article on where data is stored names the DPA hosting", () => {
    const page = prose(
      readFileSync(
        join(ROOT, "apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored.mdx"),
        "utf8",
      ),
    );
    expect(page).toContain(
      "hosted with Hetzner Online GmbH, a German company, in Helsinki, Finland, for now",
    );
    expect(page).toContain("Paused due to current circumstances");
    expect(page).not.toContain("Doha");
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
    const corpus = literals(
      "services/academorix/assistant/src/modules/assistant/generated/help-corpus.ts",
    );
    expect(Object.keys(corpus).sort()).toEqual(["ar", "en", "ru"]);
    const offenders = (["en", "ar", "ru"] as const).flatMap((lang) =>
      (corpus[lang] ?? "")
        .split("\n")
        .filter((line) => claims(lang, prose(line)))
        .map((l) => `${lang}: ${l}`),
    );
    expect(offenders).toEqual([]);
    expect(corpus.en).toContain("hosted with Hetzner in Helsinki, Finland, for now");
  });

  // The public help corpus is generated from the marketing site's pages (apps/academorix/landing), whose hosting
  // words are fixed by ACA-2108. Until that lands and the corpus is regenerated this test is
  it("the public help corpus makes no UAE storage claim", () => {
    const corpus = literals(
      "services/academorix/assistant/src/modules/assistant/generated/public-help-corpus.ts",
    );
    const text = corpus.PUBLIC_HELP_CORPUS ?? "";
    expect(text.length).toBeGreaterThan(1000);
    const offenders = text.split("\n").filter((line) => claims("en", prose(line)));
    expect(offenders).toEqual([]);
  });
});

/**
 * The help panel's support privacy line (ACA-2872 r5, CTO 30 Nov 2026). Chatwoot was cancelled on
 * 29 Nov; support runs on Zoho Desk, in Zoho's data centre in the United States (ACA-2838 tracks
 * the sub-processor record). The line names that provider and that place, never Doha (where the
 * academy's data is hosted, not where support runs), and the key no longer names Chatwoot.
 */
describe("the support privacy line names Zoho Desk in the United States (ACA-2872 r5)", () => {
  const KEY = "support.chat.privacy.zohoDesk";
  const OLD_KEY = "support.chat.privacy.chatwoot";
  const dir = join(ROOT, "packages/figentra/i18n/assets/lang");

  it("en and ar name Zoho Desk and the United States; ru shows the English", () => {
    expect(CATALOGS.en[KEY]).toBe(
      "Support runs on Zoho Desk, hosted in Zoho's data centre in the United States.",
    );
    expect(CATALOGS.ar[KEY]).toContain("Zoho Desk");
    expect(CATALOGS.ar[KEY]).toContain("الولايات المتحدة");
    // ru has no native review recorded, so it carries no hosting text (CTO ruling 29 Nov, ACA-2630).
    // Once a review is recorded this fails on purpose; then assert "Zoho Desk" and "США" again.
    expect(KEEPS_OWN_WORDS).not.toContain("ru");
    expect(CATALOGS.ru[KEY]).toBeUndefined();
  });

  it("the line makes no Doha, cloud-host or Chatwoot claim in any language", () => {
    for (const lang of KEEPS_OWN_WORDS)
      expect(String(CATALOGS[lang][KEY]), lang).not.toMatch(
        /Doha|الدوحة|Дох|Qatar|قطر|Катар|Google|Chatwoot/i,
      );
  });

  it("no catalogue keeps the Chatwoot privacy key", () => {
    const keeping = readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .filter((f) => {
        const cat: Record<string, unknown> = JSON.parse(readFileSync(join(dir, f), "utf8"));
        return Object.hasOwn(cat, OLD_KEY);
      });
    expect(keeping).toEqual([]);
  });

  it("the console help panel renders the renamed key", () => {
    const panel = readFileSync(
      join(ROOT, "apps/academorix/console/src/components/help/help-panel.tsx"),
      "utf8",
    );
    // Drawn through tn: marked lang="en" where the language shows the approved English (ACA-3020).
    expect(panel).toContain(`tn("${KEY}")`);
    expect(panel).not.toContain(OLD_KEY);
  });
});

describe("the hosting wording follows residency.hostingAwsUae (ACA-3074, ACA-3104)", () => {
  /** A registry source with the flag's production default, or without the flag. */
  const registry = (production?: boolean): string =>
    [
      "export const FLAGS = {",
      "  structure: {",
      "    default: { development: true, staging: true, production: true },",
      "  },",
      ...(production === undefined
        ? []
        : [
            `  "${RESIDENCY_FLAG}": {`,
            '    label: "Personal data hosted in the UAE",',
            "    default: { development: true, staging: true, production: " +
              String(production) +
              " },",
            "  },",
          ]),
      '  "identity.trustedDevices": {',
      "    default: { development: true, staging: true, production: " +
        String(production !== true) +
        " },",
      "  },",
      "};",
    ].join("\n");

  it("reads the flag's production default in both states, and its absence, from a registry", () => {
    expect(residencyState(registry(true))).toBe("on");
    expect(residencyState(registry(false))).toBe("off");
    expect(residencyState(registry())).toBe("absent");
    expect(() => residencyState(`  "${RESIDENCY_FLAG}": {\n    label: "x",\n  },\n};`)).toThrow(
      RESIDENCY_FLAG,
    );
  });

  it("each state rules its own place: Helsinki, Finland while off or absent, the UAE once on", () => {
    for (const state of ["absent", "off"] as const) {
      expect(TODAY_PLACE.en).toMatch(MEMBER_PLACE[state]);
      expect("United Arab Emirates").not.toMatch(MEMBER_PLACE[state]);
    }
    expect("Abu Dhabi, United Arab Emirates").toMatch(MEMBER_PLACE.on);
    expect(TODAY_PLACE.en).not.toMatch(MEMBER_PLACE.on);
    expect("UAE (moving from Doha)").not.toMatch(MEMBER_PLACE.on);
    expect("UAE (moving from Milan)").not.toMatch(MEMBER_PLACE.on);
  });

  it(`members read the place the registry's state rules (${RESIDENCY_FLAG} ${RESIDENCY} today)`, () => {
    const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae");
    const place = uae ? dataRegionHosting(uae, "en")?.name : undefined;
    expect(place).toMatch(MEMBER_PLACE[RESIDENCY]);
    const helper = String(en["console.settings.privacy.regionHelper"]);
    const said = /\bis (?:hosted|stored) in ([^.]+)\./.exec(helper)?.[1];
    expect(said, helper).toMatch(MEMBER_PLACE[RESIDENCY]);
  });
});
