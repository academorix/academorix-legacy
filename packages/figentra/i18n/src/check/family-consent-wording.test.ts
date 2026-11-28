import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FAMILY_CONSENT_LOCATIONS,
  FAMILY_CONSENT_VERSION,
  FAMILY_CONSENT_WORDING_KEYS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";

/*
 * The first-use family consent's storage and processing points have ONE source: the shared
 * catalogue's two keys (`FAMILY_CONSENT_WORDING_KEYS`), in every app language (CTO ruling of
 * 27 Nov 2026: stored in Qatar (Doha); AI features in Ireland on Amazon Bedrock and in the United
 * States on Anthropic; video analysis in the Netherlands on Google Cloud; only the results kept,
 * stored in Qatar). This drift test fails when
 *  - a language's words name other places than `FAMILY_CONSENT_LOCATIONS`, pair a place with the
 *    wrong provider, or fall back to the vague "hosting region" / old EU wording;
 *  - the console or the mobile step states a place in its own words instead of the two keys;
 *  - `docs/policies/ai-consent-texts.md` copies different words or another version;
 *  - a legal page or a web dictionary on this base says the data is hosted anywhere but Doha,
 *    Qatar, or keeps the old "hosted in the EU (Encore Cloud, Ireland region)" wording.
 */

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
const LOCALES_DIR = join(ROOT, "packages/figentra/i18n/locales");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
/** Compare text as a reader sees it: one normal form (Bengali, Hindi nukta letters), one space. */
const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

type Place = "qa" | "ie" | "us" | "nl";
/** Who processes in each place outside Qatar (the ruling's pairs). */
const PROVIDER: Record<Exclude<Place, "qa">, string> = {
  ie: "Amazon Bedrock",
  us: "Anthropic",
  nl: "Google Cloud",
};

/**
 * How each language names the places (a stem that every inflection the words use contains) and
 * the words of the earlier versions that must not come back (the EU fallback, the vague region).
 */
/** English words of the earlier versions: the vague region, the EU fallback, the UAE, Sweden. */
const EN_STALE = /hosting region|our region|\bEU\b|European Union|\bUAE\b|Sweden/i;

const LANGUAGE: Record<string, { place: Record<Place | "doha", string>; stale: RegExp }> = {
  en: {
    place: {
      qa: "Qatar",
      doha: "Doha",
      ie: "Ireland",
      us: "United States",
      nl: "Netherlands",
    },
    stale: EN_STALE,
  },
  ar: {
    place: {
      qa: "قطر",
      doha: "الدوحة",
      ie: "أيرلندا",
      us: "الولايات المتحدة",
      nl: "هولندا",
    },
    stale: /منطقة الاستضافة|الاتحاد الأوروبي|الإمارات|السويد/,
  },
  ru: {
    place: { qa: "Катар", doha: "Доха", ie: "Ирланди", us: "США", nl: "Нидерланд" },
    stale: /регион|ЕС|ОАЭ|Швеци/,
  },
  fr: {
    place: { qa: "Qatar", doha: "Doha", ie: "Irlande", us: "États-Unis", nl: "Pays-Bas" },
    stale: /région d’hébergement|\bUE\b|Émirats|Suède/,
  },
  es: {
    place: { qa: "Catar", doha: "Doha", ie: "Irlanda", us: "Estados Unidos", nl: "Países Bajos" },
    stale: /región de alojamiento|\bUE\b|Emiratos|Suecia/,
  },
  "pt-BR": {
    place: {
      qa: "Catar",
      doha: "Doha",
      ie: "Irlanda",
      us: "Estados Unidos",
      nl: "Países Baixos",
    },
    stale: /região de hospedagem|\bUE\b|Emirados|Suécia/,
  },
  de: {
    place: { qa: "Katar", doha: "Doha", ie: "Irland", us: "USA", nl: "Niederlande" },
    stale: /Hosting-Region|\bEU\b|Emirate|Schweden/,
  },
  tr: {
    place: { qa: "Katar", doha: "Doha", ie: "İrlanda", us: "ABD", nl: "Hollanda" },
    stale: /barındırma bölgesi|\bAB\b|AB’|Emirlik|İsveç/,
  },
  hi: {
    place: { qa: "क़तर", doha: "दोहा", ie: "आयरलैंड", us: "अमेरिका", nl: "नीदरलैंड्स" },
    stale: /\bEU\b|यूरोपीय संघ|अमीरात|स्वीडन/,
  },
  ur: {
    place: { qa: "قطر", doha: "دوحہ", ie: "آئرلینڈ", us: "امریکہ", nl: "نیدرلینڈز" },
    stale: /\bEU\b|یورپی یونین|امارات|سویڈن/,
  },
  bn: {
    place: {
      qa: "কাতার",
      doha: "দোহা",
      ie: "আয়ারল্যান্ড",
      us: "মার্কিন যুক্তরাষ্ট্র",
      nl: "নেদারল্যান্ডস",
    },
    stale: /\bEU\b|ইউরোপীয় ইউনিয়ন|আমিরাত|সুইডেন/,
  },
  ml: {
    place: { qa: "ഖത്ത", doha: "ദോഹ", ie: "അയർലൻഡ", us: "അമേരിക്ക", nl: "നെതർലൻഡ്സ" },
    stale: /\bEU\b|യൂറോപ്യൻ യൂണിയൻ|എമിറേറ്റ്|സ്വീഡൻ/,
  },
  fil: {
    place: {
      qa: "Qatar",
      doha: "Doha",
      ie: "Ireland",
      us: "United States",
      nl: "Netherlands",
    },
    stale: /hosting region|\bEU\b|\bUAE\b|Sweden/,
  },
  fa: {
    place: { qa: "قطر", doha: "دوحه", ie: "ایرلند", us: "ایالات متحده", nl: "هلند" },
    stale: /اتحادیهٔ اروپا|اتحادیه اروپا|امارات|سوئد/,
  },
  "zh-Hans": {
    place: { qa: "卡塔尔", doha: "多哈", ie: "爱尔兰", us: "美国", nl: "荷兰" },
    stale: /欧盟|阿联酋|瑞典|托管区域/,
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

  it("the locations it names are the ruling's: stored in Qatar, AI in Ireland + US, video in NL", () => {
    const named = new Set<string>([
      FAMILY_CONSENT_LOCATIONS.storage.place,
      ...FAMILY_CONSENT_LOCATIONS.ai,
      ...FAMILY_CONSENT_LOCATIONS.video,
    ]);
    expect([...named].sort()).toEqual(["ie", "nl", "qa", "us"]);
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
      "apps/console/src/components/family-consent/family-consent-step.tsx",
      "apps/mobile/app/family-consent.tsx",
    ]) {
      const src = read(file);
      expect(src, file).toContain("body: FAMILY_CONSENT_WORDING_KEYS.storage");
      expect(src, file).toContain("body: FAMILY_CONSENT_WORDING_KEYS.processing");
      expect(src.match(EN_STALE), file).toBeNull();
      expect(
        src.match(/\b(Qatar|Doha|Ireland|Netherlands|United States|Bedrock)\b/),
        file,
      ).toBeNull();
    }
  });

  it("docs/policies/ai-consent-texts.md copies the current version's words, every language", () => {
    const doc = read("docs/policies/ai-consent-texts.md");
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
    "docs/legal/v1.0/privacy.en.md",
    "docs/legal/v1.0/dpa.en.md",
    "docs/legal/v1.0/terms.en.md",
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
      "apps/web/lib/marketing/content/docs/legal.ts",
      "apps/web/lib/marketing/content/docs/legal-v1.generated.ts",
    ];
    const offenders = sources.filter((f) => IRELAND_HOSTING.test(norm(read(f))));
    const dir = join(ROOT, "apps/web/public/i18n");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const dict = JSON.parse(readFileSync(join(dir, f), "utf8")) as { strings: object };
      // The keys are the English; a dead key that says the old hosting is a stale claim kept alive.
      for (const english of Object.keys(dict.strings))
        if (IRELAND_HOSTING.test(english)) offenders.push(`apps/web/public/i18n/${f}: ${english}`);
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
