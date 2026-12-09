import { AI_NOTICE_VERSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import ar from "../../../../assets/lang/ar.json";
import en from "../../../../assets/lang/en.json";

/*
 * D11 of the Hetzner pack (ACA-4070; signed by the owner in the CTO session chat, 9 Dec 2026 ~15:50Z,
 * "okay draft publish where the data currently stored";
 * docs/policies/FOR-OWNER-SIGNATURE-hetzner-finland-2026-12-09.md): the academy AI notice's "To whom"
 * line says where the data is hosted now (Hetzner, Helsinki, Finland) and the one AI sub-processor
 * (Anthropic, the Claude API, in the United States). It names no model, no Google Cloud, Doha or Qatar
 * and no Amazon Bedrock or Sweden. The text is versioned legal text, so the change is exactly one
 * AI_NOTICE_VERSION bump: an academy that accepted 2026-11-30.1 re-accepts in Settings, AI (addendum
 * decision D3). This replaces the r6 pin (2026-11-30.1, ACA-2872), whose words are no longer served.
 */

const KEY = "console.assistant.notice.to";
const PREVIOUS = "2026-11-30.1";
const SIGNED = "2026-12-09.1";

/** The signed words, verbatim (D11.1 "New"). */
const D11: Record<"en" | "ar", string> = {
  en: "To whom: your data is hosted with Hetzner in Helsinki, Finland, for now. To answer a request, the facts it needs are processed in the United States by Academorix's sub-processor Anthropic (the Claude API). It is not used to train AI models.",
  ar: "إلى من: تُستضاف بيانات الأكاديمية حالياً لدى Hetzner في هلسنكي، فنلندا. وللإجابة عن الطلب، تُعالَج الحقائق التي يحتاجها في الولايات المتحدة لدى معالج فرعي لأكاديموريكس هو Anthropic (واجهة Claude البرمجية). ولا تُستخدَم لتدريب نماذج الذكاء الاصطناعي.",
};

const catalogue = { en, ar } as Record<"en" | "ar", Record<string, string>>;

describe("the AI notice version is bumped once for D11 (ACA-4070)", () => {
  it("the signed version is in force, and it moved past the r6 version", () => {
    expect(AI_NOTICE_VERSION).toBe(SIGNED);
    expect(AI_NOTICE_VERSION).not.toBe(PREVIOUS);
    expect(AI_NOTICE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d{1,4}$/);
  });
});

describe("the To-whom line is the signed D11 sentence, word for word", () => {
  for (const lang of ["en", "ar"] as const) {
    it(`${lang}: the signed words`, () => {
      expect(catalogue[lang][KEY]).toBe(D11[lang]);
    });

    it(`${lang}: no former place or processor, and no model`, () => {
      const t = catalogue[lang][KEY] ?? "";
      expect(t).not.toMatch(
        /Google|Doha|Qatar|الدوحة|قطر|Bedrock|Sweden|السويد|Milan|ميلانو|GLM|Kimi/,
      );
      expect(t).toContain("Hetzner");
      expect(t).toContain("Anthropic");
    });
  }
});
