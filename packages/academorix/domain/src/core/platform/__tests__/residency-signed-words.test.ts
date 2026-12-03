import { describe, expect, it } from "vitest";

import { residencyWord, type ResidencyWordKey, type ResidencyWords } from "../residency-display";

/*
 * The `residency` words the owner signed in the interim EU hosting package (3 Dec 2026, FIG-88;
 * OWNER-DRAFTS/interim-eu-hosting-package-milan-2026-12-03.md: the family notice's location table, and
 * the privacy / DPA main paragraph). These strings are pinned on purpose: a change to any of them is
 * a change to signed words, so it fails here and needs the owner's new signature first.
 * Paris, the Swedish staging label and the banners are not signed words (neutral, fallback or
 * staging only) and are not pinned here.
 */
const words = async (locale: "en" | "ar"): Promise<ResidencyWords> =>
  (
    (await import(`../../../../assets/lang/${locale}/residency.json`)) as {
      default: ResidencyWords;
    }
  ).default;

const SIGNED: Readonly<Record<"en" | "ar", Readonly<Partial<Record<ResidencyWordKey, string>>>>> = {
  en: {
    "region.eu_milan": "European Union (Milan, Italy)",
    "region.uae": "United Arab Emirates",
    "region.bhr": "Bahrain",
    "region.ksa": "Saudi Arabia",
    "status.active_temporary": "Active (temporary)",
    "status.paused": "Paused due to current circumstances",
    "fallback.line":
      "Academy data, including backups, is hosted with Amazon Web Services (AWS), in one location at a time.",
  },
  ar: {
    "region.eu_milan": "الاتحاد الأوروبي (ميلانو، إيطاليا)",
    "region.uae": "الإمارات العربية المتحدة",
    "region.bhr": "البحرين",
    "region.ksa": "المملكة العربية السعودية",
    "status.active": "نشِط",
    "status.active_temporary": "نشِط (مؤقتاً)",
    "status.paused": "متوقّف بسبب الظروف الراهنة",
    "fallback.line":
      "تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، لدى Amazon Web Services (AWS)، في موقع واحد في كل مرة.",
  },
};

describe("residency words carry the owner's signed text (ACA-3137, 3 Dec 2026)", () => {
  for (const locale of ["en", "ar"] as const)
    for (const [key, signed] of Object.entries(SIGNED[locale]))
      it(`${locale} ${key} is the signed string`, async () => {
        expect(residencyWord(key as ResidencyWordKey, await words(locale))).toBe(signed);
      });

  it("the Arabic paused status never adds «مؤقتًا»", async () => {
    const ar = await words("ar");
    expect(residencyWord("status.paused", ar)).not.toMatch(/مؤقت/);
  });
});
