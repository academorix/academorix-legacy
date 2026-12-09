import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FAMILY_CONSENT_LOCATIONS,
  FAMILY_CONSENT_VERSION,
  FAMILY_CONSENT_WORDING_KEYS,
  LEGAL_VERSION,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import { legalTextWords, type LocaleReview } from "../../define-locales";

/*
 * The first-use family consent's storage and processing points have ONE source: the shared
 * catalogue's two keys (`FAMILY_CONSENT_WORDING_KEYS`), and every family sees both points (the
 * owner-signed interim EU hosting package of 3 Dec 2026, FIG-88, part 4 rows 4 and 5: stored in
 * Helsinki, Finland, for now, returning to the Gulf when service there resumes; AI features in Sweden on
 * Amazon Bedrock and in the United States on Anthropic; only the results kept, stored with the rest
 * of the data; earlier: CTO rulings of 27 and 28 Nov 2026, ACA-2523). Whose words a language
 * shows follows its review mark (definitions/locales.ts, CTO ruling of 29 Nov 2026), never a list
 * in this file: a catalogue marked "machine" carries no words of its own for the two points, so
 * the family reads the approved English until a native review; any other catalogue carries its
 * own translation. Marking a language "native" therefore asks for its words here at once.
 * This drift test fails when
 *  - a machine-translated catalogue carries other words than English for either point;
 *  - a reviewed catalogue lacks its own words, or they name other places than
 *    `FAMILY_CONSENT_LOCATIONS`, pair a place with the wrong provider, or fall back to the vague
 *    "hosting region" / old EU wording;
 *  - the console or the mobile step states a place in its own words instead of the two keys;
 *  - `apps/academorix/docs/src/internal/policies/ai-consent-texts.md` copies different words or another version;
 *  - the legal version in force does not say the data is in Helsinki, Finland, for now, or a legal page
 *    or a web dictionary keeps the old "hosted in the EU (Encore Cloud, Ireland region)" wording.
 */

const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));
const LOCALES_DIR = join(ROOT, "packages/figentra/i18n/assets/lang");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
/** Compare text as a reader sees it: one normal form (Bengali, Hindi nukta letters), one space. */
const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

type Place = "it" | "se" | "us";
/** Who processes in each other place (the signed pairs). */
const PROVIDER: Record<Exclude<Place, "it">, string> = {
  se: "Amazon Bedrock",
  us: "Anthropic",
};

const isOutside = (p: string): p is Exclude<Place, "it"> => Object.hasOwn(PROVIDER, p);

/**
 * English words of the earlier versions: the vague region, the EU fallback, the UAE, Ireland
 * (version .4 named Ireland for Amazon Bedrock; it runs in Sweden, DPA v1.0 Annex C), Qatar and
 * Doha (stored there until 2026-12-03.1) and the Netherlands (video analysis on Google Cloud,
 * retired).
 */
const EN_STALE =
  /hosting region|our region|\bEU\b|European Union|\bUAE\b|Ireland|Qatar|Doha|Netherlands/i;

/**
 * How each language names the places (a stem that every inflection the words use contains) and
 * the words of the earlier versions that must not come back (the EU fallback, the vague region).
 * Data for checking a language's words, not a list of who translates: a machine-translated
 * language keeps its entry so its words are checked the day it is reviewed.
 */
// The storage place keeps its code `it` (and the city `milan`) from the interim EU hosting of 3 Dec 2026;
// since the Hetzner pack (ACA-4070, 9 Dec 2026) the words name Finland and Helsinki.
const LANGUAGE: Record<string, { place: Record<Place | "milan", string>; stale: RegExp }> = {
  en: {
    place: { it: "Finland", milan: "Helsinki", se: "Sweden", us: "United States" },
    stale: EN_STALE,
  },
  ar: {
    place: { it: "فنلندا", milan: "هلسنكي", se: "السويد", us: "الولايات المتحدة" },
    stale: /منطقة الاستضافة|الاتحاد الأوروبي|الإمارات|أيرلندا|قطر|الدوحة|هولندا/,
  },
  ru: {
    place: { it: "Финлянд", milan: "Хельсинки", se: "Швеци", us: "США" },
    stale: /регион|ЕС|ОАЭ|Ирланди|Катар|Доха|Нидерланд/,
  },
  fr: {
    place: { it: "Finlande", milan: "Helsinki", se: "Suède", us: "États-Unis" },
    stale: /région d’hébergement|\bUE\b|Émirats|Irlande|Qatar|Doha|Pays-Bas/,
  },
  es: {
    place: { it: "Finlandia", milan: "Helsinki", se: "Suecia", us: "Estados Unidos" },
    stale: /región de alojamiento|\bUE\b|Emiratos|Irlanda|Catar|Doha|Países Bajos/,
  },
  "pt-BR": {
    place: { it: "Finlândia", milan: "Helsinque", se: "Suécia", us: "Estados Unidos" },
    stale: /região de hospedagem|\bUE\b|Emirados|Irlanda|Catar|Doha|Países Baixos/,
  },
  de: {
    place: { it: "Finnland", milan: "Helsinki", se: "Schweden", us: "USA" },
    stale: /Hosting-Region|\bEU\b|Emirate|Irland|Katar|Doha|Niederlande/,
  },
  tr: {
    place: { it: "Finlandiya", milan: "Helsinki", se: "İsveç", us: "ABD" },
    stale: /barındırma bölgesi|\bAB\b|AB’|Emirlik|İrlanda|Katar|Doha|Hollanda/,
  },
  hi: {
    place: { it: "फ़िनलैंड", milan: "हेलसिंकी", se: "स्वीडन", us: "अमेरिका" },
    stale: /\bEU\b|यूरोपीय संघ|अमीरात|आयरलैंड|क़तर|दोहा|नीदरलैंड्स/,
  },
  ur: {
    place: { it: "فن لینڈ", milan: "ہیلسنکی", se: "سویڈن", us: "امریکہ" },
    stale: /\bEU\b|یورپی یونین|امارات|آئرلینڈ|قطر|دوحہ|نیدرلینڈز/,
  },
  bn: {
    place: { it: "ফিনল্যান্ড", milan: "হেলসিঙ্কি", se: "সুইডেন", us: "মার্কিন যুক্তরাষ্ট্র" },
    stale: /\bEU\b|ইউরোপীয় ইউনিয়ন|আমিরাত|আয়ারল্যান্ড|কাতার|দোহা|নেদারল্যান্ডস/,
  },
  ml: {
    place: { it: "ഫിൻലാൻ", milan: "ഹെൽസിങ്കി", se: "സ്വീഡ", us: "അമേരിക്ക" },
    stale: /\bEU\b|യൂറോപ്യൻ യൂണിയൻ|എമിറേറ്റ്|അയർലൻഡ്|ഖത്ത|ദോഹ|നെതർലൻഡ്സ/,
  },
  fil: {
    place: { it: "Finland", milan: "Helsinki", se: "Sweden", us: "United States" },
    stale: /hosting region|\bEU\b|\bUAE\b|Ireland|Qatar|Doha|Netherlands/,
  },
  fa: {
    place: { it: "فنلاند", milan: "هلسینکی", se: "سوئد", us: "ایالات متحده" },
    stale: /اتحادیهٔ اروپا|اتحادیه اروپا|امارات|ایرلند|قطر|دوحه|هلند/,
  },
  "zh-Hans": {
    place: { it: "芬兰", milan: "赫尔辛基", se: "瑞典", us: "美国" },
    stale: /欧盟|阿联酋|爱尔兰|托管区域|卡塔尔|多哈|荷兰/,
  },
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const catalogue = (code: string): Record<string, unknown> => {
  const v: unknown = JSON.parse(readFileSync(join(LOCALES_DIR, `${code}.json`), "utf8"));
  if (!isRecord(v)) throw new Error(`${code}.json is not a catalogue`);
  return v;
};

const SOURCE = ACADEMORIX_LOCALES.defaultLocale;
/** The app languages with a catalogue (the pseudo-locales read English's). */
const LANGUAGES = ACADEMORIX_LOCALES.codes.filter((c) =>
  existsSync(join(LOCALES_DIR, `${c}.json`)),
);
const POINTS = ["storage", "processing"] as const;

/** A catalogue's own words for both points, or null where it carries none. */
const words = (code: string): Record<(typeof POINTS)[number], string | null> => {
  const c = catalogue(code);
  const storage = c[FAMILY_CONSENT_WORDING_KEYS.storage];
  const processing = c[FAMILY_CONSENT_WORDING_KEYS.processing];
  return {
    storage: typeof storage === "string" ? norm(storage) : null,
    processing: typeof processing === "string" ? norm(processing) : null,
  };
};

/** What the family reads in `code`: its own words, or English where the catalogue has none. */
const shown = (code: string) => {
  const own = words(code);
  const source = words(SOURCE);
  return {
    storage: own.storage ?? source.storage,
    processing: own.processing ?? source.processing,
  };
};

/** Whose words `code` must show for the two points, read from its review mark. */
const expected = (code: (typeof LANGUAGES)[number]) => legalTextWords(ACADEMORIX_LOCALES.get(code));

/** The place's stem is followed, within a few characters, by the provider in brackets. */
const pairedWith = (text: string, stem: string, provider: string) => {
  const at = text.indexOf(norm(stem));
  if (at < 0) return false;
  const after = text.indexOf(provider, at + norm(stem).length);
  return after >= 0 && after - (at + norm(stem).length) <= 14;
};

describe("the family consent says where data is stored and processed in one set of words", () => {
  it("covers every app language with a catalogue, and checks the words of each reviewed one", () => {
    expect(LANGUAGES.length).toBe(15);
    // Every language that shows its own words has its place names here; nothing else does.
    const own = LANGUAGES.filter((c) => expected(c) === "own");
    expect(
      own.filter((c) => !(c in LANGUAGE)),
      "add how these languages name the places",
    ).toEqual([]);
    const known = new Set<string>(LANGUAGES);
    expect(Object.keys(LANGUAGE).filter((c) => !known.has(c))).toEqual([]);
  });

  it("whose words follow the review mark: approved English unless a native review is recorded", () => {
    const of = (review: LocaleReview | null) => legalTextWords({ review });
    expect(of("machine")).toBe("approved");
    expect(of("native")).toBe("own");
    // Fail closed (CTO ruling of 29 Nov 2026): nothing recorded shows the approved English.
    expect(of(null)).toBe("approved");
  });

  it("the locations it names are the signed package's: stored in Italy, AI in Sweden + US", () => {
    const named = new Set<string>([
      FAMILY_CONSENT_LOCATIONS.storage.place,
      ...FAMILY_CONSENT_LOCATIONS.ai,
      ...FAMILY_CONSENT_LOCATIONS.video,
    ]);
    expect([...named].sort()).toEqual(["it", "se", "us"]);
    expect(FAMILY_CONSENT_LOCATIONS.storage).toEqual({
      provider: "aws",
      region: "eu-south-1",
      place: "it",
    });
    expect(FAMILY_CONSENT_LOCATIONS.video).toEqual([]);
  });

  // Machine-translated: no words of its own for either point, so the family reads the approved English.
  for (const code of LANGUAGES.filter((c) => expected(c) === "approved"))
    it(`${code}: machine-translated, so the family reads both points in the approved English`, () => {
      const own = words(code);
      const source = words(SOURCE);
      for (const point of POINTS)
        expect(
          own[point] === null || own[point] === source[point],
          `${code} ${point} point: machine-translated (review "machine"), must show English`,
        ).toBe(true);
    });

  // Reviewed (or translated before the mark): its own words, naming the ruling's places.
  for (const code of LANGUAGES.filter((c) => expected(c) === "own"))
    it(`${code}: stored in Helsinki, Finland; processed in each place with its provider; no stale words`, () => {
      const own = words(code);
      const source = words(SOURCE);
      for (const point of POINTS) {
        expect(
          own[point],
          `${code} ${point} point: a reviewed catalogue carries its own words`,
        ).not.toBeNull();
        expect(
          code === SOURCE || own[point] !== source[point],
          `${code} ${point} point: its own translation, not English`,
        ).toBe(true);
      }
      const lang = LANGUAGE[code];
      if (!lang) throw new Error(`${code}: add how the language names the places to LANGUAGE`);
      const storage = own.storage ?? "";
      const processing = own.processing ?? "";
      const has = (text: string, stem: string) => text.includes(norm(stem));
      expect(has(storage, lang.place.it) && has(storage, lang.place.milan), storage).toBe(true);
      for (const p of [...FAMILY_CONSENT_LOCATIONS.ai, ...FAMILY_CONSENT_LOCATIONS.video]) {
        if (!isOutside(p)) throw new Error(`${p}: a processing place has no provider`);
        expect(pairedWith(processing, lang.place[p], PROVIDER[p]), `${code} ${p}`).toBe(true);
      }
      expect(lang.stale.test(storage), storage).toBe(false);
      expect(lang.stale.test(processing), processing).toBe(false);
    });

  it("the console and the mobile step draw both points from the shared keys, never their own words", () => {
    for (const file of [
      "apps/academorix/console/src/components/family-consent/family-consent-step.tsx",
      "apps/academorix/mobile/src/app/family-consent.tsx",
    ]) {
      const src = read(file);
      expect(src, file).toContain("body: FAMILY_CONSENT_WORDING_KEYS.storage");
      expect(src, file).toContain("body: FAMILY_CONSENT_WORDING_KEYS.processing");
      expect(src.match(EN_STALE), file).toBeNull();
      expect(
        src.match(/\b(Qatar|Doha|Milan|Italy|Ireland|Sweden|Netherlands|United States|Bedrock)\b/),
        file,
      ).toBeNull();
    }
  });

  it("apps/academorix/docs/src/internal/policies/ai-consent-texts.md copies the current version's words, every language", () => {
    const doc = read("apps/academorix/docs/src/internal/policies/ai-consent-texts.md");
    const heading = `### First-use family consent, version \`${FAMILY_CONSENT_VERSION}\``;
    const start = doc.indexOf(heading);
    expect(start, heading).toBeGreaterThanOrEqual(0);
    const next = doc.indexOf("\n### ", start + heading.length);
    const section = norm(doc.slice(start, next < 0 ? undefined : next));
    // Each language's line is what its families read: English for a machine-translated one.
    for (const code of LANGUAGES) {
      const w = shown(code);
      expect(section, `${code} storage`).toContain(`- ${code}: ${w.storage}`);
      expect(section, `${code} processing`).toContain(`- ${code}: ${w.processing}`);
    }
    expect(section.match(/our hosting region/i)).toBeNull();
  });
});

/** Old hosting wording: the data hosted or stored in Ireland, or the EU named as the hosting region. */
const IRELAND_HOSTING =
  /\b(?:hosted|hosting|stored|storage|kept)\b[^.;]{0,80}\bIreland\b|\bIreland region\b|Hosting region: EU|hosted in the European Union/i;

describe("the legal pages and web dictionaries on this base agree with the consent's storage", () => {
  const LEGAL = [
    "apps/academorix/docs/src/internal/policies/legal/v1.0/privacy.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md",
  ];

  it("the privacy notice and the DPA in force say academy data is in Helsinki, Finland, for now", () => {
    expect(FAMILY_CONSENT_LOCATIONS.storage.place).toBe("it");
    for (const slug of ["privacy", "dpa"]) {
      const file = `apps/academorix/docs/src/internal/policies/legal/v${LEGAL_VERSION}/${slug}.en.md`;
      const text = norm(read(file));
      expect(text, file).toContain("For now it is in Helsinki, Finland");
      expect(text, file).toContain("European Union: Helsinki, Finland (Hetzner Online GmbH)");
      expect(text, file).not.toContain("Doha");
    }
  });

  it("no legal page, legal source or web dictionary keeps the old Ireland hosting wording", () => {
    const sources = [
      ...LEGAL,
      "apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts",
      "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts",
    ];
    const offenders = sources.filter((f) => IRELAND_HOSTING.test(norm(read(f))));
    const dir = join(ROOT, "apps/academorix/landing/public/i18n");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const dict: unknown = JSON.parse(readFileSync(join(dir, f), "utf8"));
      if (!isRecord(dict) || !isRecord(dict.strings)) throw new Error(`${f} has no strings`);
      // The keys are the English; a dead key that says the old hosting is a stale claim kept alive.
      for (const english of Object.keys(dict.strings))
        if (IRELAND_HOSTING.test(english))
          offenders.push(`apps/academorix/landing/public/i18n/${f}: ${english}`);
    }
    expect(offenders).toEqual([]);
  });

  it("the guard catches the wording it was written for", () => {
    for (const text of [
      "Academy data is hosted in the European Union (Encore Cloud, Ireland region).",
      "Hosting region: EU (Ireland)",
      "Your data is stored in Ireland.",
    ])
      expect(IRELAND_HOSTING.test(text), text).toBe(true);
    expect(IRELAND_HOSTING.test("Processed in the EU (Ireland).")).toBe(false);
  });
});
