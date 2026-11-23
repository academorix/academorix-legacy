import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CONSENT_CENTER_LABELS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * The app's video analysis and skills challenges consent texts say the same as the domain's
 * (docs/policies/ai-consent-texts.md B1 as updated 2026-11-12, and B11): video is hosted on Google
 * Cloud in Doha, Qatar (ACA-2125) and, if processed in Ireland, nothing is kept there; never the UAE.
 */
const catalog = (lang: string) =>
  JSON.parse(
    readFileSync(join(__dirname, `../../../packages/figentra/i18n/locales/${lang}.json`), "utf8"),
  ) as Record<string, string>;

describe("the video analysis consent text in the apps", () => {
  it("English is the domain text, with the storage and processing regions", () => {
    const en = catalog("en");
    const t = en["mobile.safety.consentKind.video_analysis.description"]!;
    expect(t).toBe(CONSENT_CENTER_LABELS.video_analysis.description);
    expect(t).toContain("Video is hosted on Google Cloud in Doha, Qatar");
    expect(t).toContain("Ireland (EU)");
    expect(t).not.toContain("in the UAE");
    expect(en["mobile.safety.consentKind.skills_challenges.description"]).toBe(
      CONSENT_CENTER_LABELS.skills_challenges.description,
    );
  });

  it("the Arabic and Russian drafts name Ireland too", () => {
    expect(catalog("ar")["mobile.safety.consentKind.video_analysis.description"]).toContain(
      "أيرلندا",
    );
    expect(catalog("ru")["mobile.safety.consentKind.video_analysis.description"]).toContain(
      "Ирландии",
    );
  });
});
