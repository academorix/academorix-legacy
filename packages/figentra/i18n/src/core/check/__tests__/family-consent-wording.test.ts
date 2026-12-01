import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FAMILY_CONSENT_LOCATIONS,
  FAMILY_CONSENT_VERSION,
  FAMILY_CONSENT_WORDING_KEYS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "#core/definitions/locales";

/*
 * The first-use family consent's storage and processing points have ONE source: the shared
 * catalogue's two keys (`FAMILY_CONSENT_WORDING_KEYS`), in every app language (CTO rulings of
 * 27 and 28 Nov 2026: stored in Qatar (Doha); AI features in Sweden on Amazon Bedrock, as DPA v1.0
 * Annex C says, and in the United States on Anthropic; video analysis in the Netherlands on Google
 * Cloud; only the results kept, stored in Qatar). This drift test fails when
 *  - a language's words name other places than `FAMILY_CONSENT_LOCATIONS`, pair a place with the
 *    wrong provider, or fall back to the vague "hosting region" / old EU wording;
 *  - the console or the mobile step states a place in its own words instead of the two keys;
 *  - `apps/academorix/help/src/internal/policies/ai-consent-texts.md` copies different words or another version;
 *  - a legal page or a web dictionary on this base says the data is hosted anywhere but Doha,
 *    Qatar, or keeps the old "hosted in the EU (Encore Cloud, Ireland region)" wording.
 */

const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));
const LOCALES_DIR = join(ROOT, "packages/figentra/i18n/assets/lang");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
/** Compare text as a reader sees it: one normal form (Bengali, Hindi nukta letters), one space. */
const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

type Place = "qa" | "se" | "us" | "nl";
/** Who processes in each place outside Qatar (the ruling's pairs). */
const PROVIDER: Record<Exclude<Place, "qa">, string> = {
  se: "Amazon Bedrock",
  us: "Anthropic",
  nl: "Google Cloud",
};

/**
 * How each language names the places (a stem that every inflection the words use contains) and
 * the words of the earlier versions that must not come back (the EU fallback, the vague region).
 */
/**
 * English words of the earlier versions: the vague region, the EU fallback, the UAE, and Ireland
 * (version .4 named Ireland for Amazon Bedrock; it runs in Sweden, DPA v1.0 Annex C).
 */
const EN_STALE = /hosting region|our region|\bEU\b|European Union|\bUAE\b|Ireland/i;

const LANGUAGE: Record<string, { place: Record<Place | "doha", string>; stale: RegExp }> = {
  en: {
    place: {
      qa: "Qatar",
      doha: "Doha",
      se: "Sweden",
      us: "United States",
      nl: "Netherlands",
    },
    stale: EN_STALE,
  },
  ar: {
    place: {
      qa: "قطر",
      doha: "الدوحة",
      se: "السويد",
      us: "الولايات المتحدة",
      nl: "هولندا",
    },
    stale: /منطقة الاستضافة|الاتحاد الأوروبي|الإمارات|أيرلندا/,
  },
  ru: {
    place: { qa: "Катар", doha: "Доха", se: "Швеци", us: "США", nl: "Нидерланд" },
    stale: /регион|ЕС|ОАЭ|Ирланди/,
  },
  fr: {
    place: { qa: "Qatar", doha: "Doha", se: "Suède", us: "États-Unis", nl: "Pays-Bas" },
    stale: /région d’hébergement|\bUE\b|Émirats|Irlande/,
  },
  es: {
    place: { qa: "Catar", doha: "Doha", se: "Suecia", us: "Estados Unidos", nl: "Países Bajos" },
    stale: /región de alojamiento|\bUE\b|Emiratos|Irlanda/,
  },
  "pt-BR": {
    place: {
      qa: "Catar",
      doha: "Doha",
      se: "Suécia",
      us: "Estados Unidos",
      nl: "Países Baixos",
    },
    stale: /região de hospedagem|\bUE\b|Emirados|Irlanda/,
  },
  de: {
    place: { qa: "Katar", doha: "Doha", se: "Schweden", us: "USA", nl: "Niederlande" },
    stale: /Hosting-Region|\bEU\b|Emirate|Irland/,
  },
  tr: {
    place: { qa: "Katar", doha: "Doha", se: "İsveç", us: "ABD", nl: "Hollanda" },
    stale: /barındırma bölgesi|\bAB\b|AB’|Emirlik|İrlanda/,
  },
  hi: {
    place: { qa: "क़तर", doha: "दोहा", se: "स्वीडन", us: "अमेरिका", nl: "नीदरलैंड्स" },
    stale: /\bEU\b|यूरोपीय संघ|अमीरात|आयरलैंड/,
  },
  ur: {
    place: { qa: "قطر", doha: "دوحہ", se: "سویڈن", us: "امریکہ", nl: "نیدرلینڈز" },
    stale: /\bEU\b|یورپی یونین|امارات|آئرلینڈ/,
  },
  bn: {
    place: {
      qa: "কাতার",
      doha: "দোহা",
      se: "সুইডেন",
      us: "মার্কিন যুক্তরাষ্ট্র",
      nl: "নেদারল্যান্ডস",
    },
    stale: /\bEU\b|ইউরোপীয় ইউনিয়ন|আমিরাত|আয়ারল্যান্ড/,
  },
  ml: {
    place: { qa: "ഖത്ത", doha: "ദോഹ", se: "സ്വീഡ", us: "അമേരിക്ക", nl: "നെതർലൻഡ്സ" },
    stale: /\bEU\b|യൂറോപ്യൻ യൂണിയൻ|എമിറേറ്റ്|അയർലൻഡ്/,
  },
  fil: {
    place: {
      qa: "Qatar",
      doha: "Doha",
      se: "Sweden",
      us: "United States",
      nl: "Netherlands",
    },
    stale: /hosting region|\bEU\b|\bUAE\b|Ireland/,
  },
  fa: {
    place: { qa: "قطر", doha: "دوحه", se: "سوئد", us: "ایالات متحده", nl: "هلند" },
    stale: /اتحادیهٔ اروپا|اتحادیه اروپا|امارات|ایرلند/,
  },
  "zh-Hans": {
    place: { qa: "卡塔尔", doha: "多哈", se: "瑞典", us: "美国", nl: "荷兰" },
    stale: /欧盟|阿联酋|爱尔兰|托管区域/,
  },
};

const catalogue = (code: string) =>
  JSON.parse(readFileSync(join(LOCALES_DIR, `${code}.json`), "utf8")) as Record<string, unknown>;

const words = (code: string) => {
  const c = catalogue(code);
  const storage = c[FAMILY_CONSENT_WORDING_KEYS.storage];
  const processing = c[FAMILY_CONSENT_WORDING_KEYS.processing];
  return {
    storage: typeof storage === "string" ? norm(storage) : null,
    processing: typeof processing === "string" ? norm(processing) : null,
  };
};

/** The place's stem is followed, within a few characters, by the provider in brackets. */
const pairedWith = (text: string, stem: string, provider: string) => {
  const at = text.indexOf(norm(stem));
  if (at < 0) return false;
  const after = text.indexOf(provider, at + norm(stem).length);
  return after >= 0 && after - (at + norm(stem).length) <= 14;
};

describe("the family consent says where data is stored and processed in one set of words", () => {
  it("covers every app language, each with a catalogue", () => {
    const languages = ACADEMORIX_LOCALES.codes.filter((c) =>
      existsSync(join(LOCALES_DIR, `${c}.json`)),
    );
    expect([...languages].sort()).toEqual(Object.keys(LANGUAGE).sort());
    expect(languages.length).toBe(15);
  });

  it("the locations it names are the ruling's: stored in Qatar, AI in Sweden + US, video in NL", () => {
    const named = new Set<string>([
      FAMILY_CONSENT_LOCATIONS.storage.place,
      ...FAMILY_CONSENT_LOCATIONS.ai,
      ...FAMILY_CONSENT_LOCATIONS.video,
    ]);
    expect([...named].sort()).toEqual(["nl", "qa", "se", "us"]);
    expect(FAMILY_CONSENT_LOCATIONS.storage.place).toBe("qa");
  });

  for (const [code, lang] of Object.entries(LANGUAGE))
    it(`${code}: stored in Qatar (Doha); processed in each place with its provider; no stale words`, () => {
      const w = words(code);
      expect(w.storage, `${code} storage point`).not.toBeNull();
      expect(w.processing, `${code} processing point`).not.toBeNull();
      const storage = w.storage ?? "";
      const processing = w.processing ?? "";
      const has = (text: string, stem: string) => text.includes(norm(stem));
      expect(has(storage, lang.place.qa) && has(storage, lang.place.doha), storage).toBe(true);
      expect(has(processing, lang.place.qa), processing).toBe(true);
      for (const p of [...FAMILY_CONSENT_LOCATIONS.ai, ...FAMILY_CONSENT_LOCATIONS.video]) {
        const place = p as Exclude<Place, "qa">;
        expect(pairedWith(processing, lang.place[place], PROVIDER[place]), `${code} ${p}`).toBe(
          true,
        );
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
        src.match(/\b(Qatar|Doha|Ireland|Sweden|Netherlands|United States|Bedrock)\b/),
        file,
      ).toBeNull();
    }
  });

  it("apps/academorix/help/src/internal/policies/ai-consent-texts.md copies the current version's words, every language", () => {
    const doc = read("apps/academorix/help/src/internal/policies/ai-consent-texts.md");
    const heading = `### First-use family consent, version \`${FAMILY_CONSENT_VERSION}\``;
    const start = doc.indexOf(heading);
    expect(start, heading).toBeGreaterThanOrEqual(0);
    const next = doc.indexOf("\n### ", start + heading.length);
    const section = norm(doc.slice(start, next < 0 ? undefined : next));
    for (const code of Object.keys(LANGUAGE)) {
      const w = words(code);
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
    "apps/academorix/help/src/internal/policies/legal/v1.0/privacy.en.md",
    "apps/academorix/help/src/internal/policies/legal/v1.0/dpa.en.md",
    "apps/academorix/help/src/internal/policies/legal/v1.0/terms.en.md",
  ];

  it("the privacy notice and the DPA say academy data is hosted in Doha, Qatar", () => {
    expect(FAMILY_CONSENT_LOCATIONS.storage.place).toBe("qa");
    for (const file of LEGAL.slice(0, 2))
      expect(norm(read(file)), file).toContain(
        "hosted on Google Cloud in Doha, Qatar (region me-central1)",
      );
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
      const dict = JSON.parse(readFileSync(join(dir, f), "utf8")) as { strings: object };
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
