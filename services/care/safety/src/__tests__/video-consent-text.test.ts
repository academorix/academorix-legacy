import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CONSENT_CENTER_LABELS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * The app's video analysis and skills challenges consent texts say the same as the domain's
 * (apps/academorix/docs/src/internal/policies/ai-consent-texts.md B1 and B11): video is hosted on Amazon Web Services in Milan, Italy, for now
 * (ACA-3137, the signed interim EU hosting; Google Cloud in Doha, Qatar before it, ACA-2125) and analysed on secure servers in the EU, or in the US if the EU is unavailable, where
 * nothing is kept (CTO ruling of 27 Nov 2026); never the UAE, and no longer a named EU country.
 * A language with no native review recorded shows the English (CTO ruling of 29 Nov 2026).
 */
const catalog = (lang: string) =>
  JSON.parse(
    readFileSync(
      join(__dirname, `../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
      "utf8",
    ),
  ) as Record<string, string>;

describe("the video analysis consent text in the apps", () => {
  it("English is the domain text, with the storage and processing regions", () => {
    const en = catalog("en");
    const t = en["mobile.safety.consentKind.video_analysis.description"]!;
    expect(t).toBe(CONSENT_CENTER_LABELS.video_analysis.description);
    expect(t).toContain(
      "Video is hosted on Amazon Web Services in Milan, Italy, for now. It returns to the Gulf when service there resumes.",
    );
    expect(t).toContain("secure servers in the EU, or in the US if the EU is unavailable");
    expect(t).not.toContain("Ireland");
    expect(t).not.toContain("in the UAE");
    expect(en["mobile.safety.consentKind.skills_challenges.description"]).toBe(
      CONSENT_CENTER_LABELS.skills_challenges.description,
    );
  });

  it("the Arabic text says the EU with the US as the fallback, and no named country", () => {
    for (const key of [
      "mobile.safety.consentKind.video_analysis.description",
      "mobile.safety.consentKind.skills_challenges.description",
      "console.care.safety.kit.consentKindDescription.skills_challenges",
    ]) {
      const ar = catalog("ar")[key]!;
      expect(ar, key).toContain("الاتحاد الأوروبي");
      expect(ar, key).toContain("الولايات المتحدة");
      expect(ar, key).not.toContain("أيرلندا");
    }
  });

  it("Russian shows the English text until a native review (CTO ruling of 29 Nov 2026)", () => {
    // No native review of Russian is recorded, so its consent texts fail closed: they leave the
    // catalogue and a Russian reader sees the English text checked above.
    const ru = catalog("ru");
    for (const key of [
      "mobile.safety.consentKind.video_analysis.description",
      "mobile.safety.consentKind.skills_challenges.description",
      "console.care.safety.kit.consentKindDescription.skills_challenges",
    ])
      expect(Object.hasOwn(ru, key), key).toBe(false);
  });
});
