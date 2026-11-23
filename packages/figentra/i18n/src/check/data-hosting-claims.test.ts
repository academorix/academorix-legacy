import { describe, expect, it } from "vitest";

import ar from "../../locales/ar.json";
import en from "../../locales/en.json";
import ru from "../../locales/ru.json";

/*
 * ACA-2125: academy data, backups included, is hosted on Google Cloud in Doha, Qatar
 * (me-central1) until the announced move to AWS in the UAE (DPA v1.0 section 8, Privacy section
 * 10). No catalogue value may say the data is stored, kept or hosted in the UAE or "in this
 * country". A key that names the UAE for another true reason is allow-listed below by name.
 */

const ALLOWED: Readonly<Record<string, string>> = {
  "console.settings.organization.vatNumberHint": "the UAE tax registration number (TRN), not data",
  "identity.uaePass.consent":
    "what UAE PASS shares; says the Emirates ID number is not stored readably",
  "identity.uaePass.sop1.body": "the UAE PASS app and the Emirates ID, not where data is hosted",
  "setting.tax.vat.period.description":
    "the UAE VAT return default; records kept for retention, not a place",
};

// Arabic diacritics (harakat, shadda, sukun, dagger alif) vary between writers; match without them.
const bare = (s: string) => s.replace(/[ً-ْٰ]/g, "");

const CLAIMS: Record<"en" | "ar" | "ru", readonly RegExp[]> = {
  en: [
    /\b(stor(?:e|ed|es|age)|stays?|kept|keeps?|hosted|hosts|servers?|resides?|held|saved|data|video|clips?|private)\b[^.;]{0,60}\b(?:in|within|inside)\s+(?:the\s+)?(?:UAE|United Arab Emirates)\b/i,
    /\bin this country\b/i,
    /\(Academorix, UAE\)/,
  ],
  ar: [
    /(تخزن|يخزن|مخزنة|مخزن|تبقى|يبقى|تحفظ|يحفظ|محفوظة|تستضاف|يستضاف|مستضاف|خوادم|تخزين|بيانات|البيانات|الفيديو|المقاطع|الخاص)[^.؛]{0,60}(?:في|داخل)\s+الإمارات(?!ية)/,
    /في هذا البلد|في هذه الدولة/,
    /\(أكاديموريكس، الإمارات\)/,
  ],
  ru: [
    /(хран[а-яё]*|оста[а-яё]*|размещ[а-яё]*|сервер[а-яё]*|данн[а-яё]*|видео|клип[а-яё]*|закрыт[а-яё]*)[^.;]{0,60}\sв\s+ОАЭ/i,
    /в этой стране/i,
    /\(Academorix, ОАЭ\)/,
  ],
};

const CATALOGS = { en, ar, ru } as Record<"en" | "ar" | "ru", Record<string, unknown>>;

describe("no catalogue value claims academy data is hosted in the UAE (ACA-2125)", () => {
  for (const lang of ["en", "ar", "ru"] as const)
    it(`${lang}: every storage or hosting claim names Doha, Qatar, not the UAE`, () => {
      const offenders = Object.entries(CATALOGS[lang])
        .filter(([key, value]) => typeof value === "string" && !(key in ALLOWED))
        .filter(([, value]) =>
          CLAIMS[lang].some((re) =>
            re.test(lang === "ar" ? bare(value as string) : (value as string)),
          ),
        )
        .map(([key]) => key);
      expect(offenders).toEqual([]);
    });

  it("every allow-listed key still exists, with a reason", () => {
    for (const [key, reason] of Object.entries(ALLOWED)) {
      expect(typeof (en as Record<string, unknown>)[key], key).toBe("string");
      expect(reason.length).toBeGreaterThan(10);
    }
  });

  it("the texts that say where data lives use the one shared phrase", () => {
    const PHRASE = {
      en: "hosted on Google Cloud in Doha, Qatar",
      ar: "على Google Cloud في الدوحة، قطر",
      ru: "в Google Cloud в Дохе, Катар",
    } as const;
    for (const key of [
      "console.settings.privacy.regionHelper",
      "console.assistant.notice.to",
      "mobile.safety.consentKind.ai.description",
      "mobile.safety.consentKind.ai.descriptionSelf",
      "mobile.safety.consentKind.video_analysis.description",
      "mobile.safety.consentKind.skills_challenges.description",
      "console.care.safety.kit.consentKindDescription.skills_challenges",
      "console.trialVideo.consent.text.guardian",
      "console.trialVideo.consent.text.trialist",
      "console.video.highlights.privacyNote",
      "console.trialVideo.uploadHelp",
      "console.skills.howNote",
      "mobile.skills.howNote",
      "support.chat.privacy.chatwoot",
    ])
      for (const lang of ["en", "ar", "ru"] as const)
        expect(CATALOGS[lang][key], `${lang} ${key}`).toContain(PHRASE[lang]);
  });
});
