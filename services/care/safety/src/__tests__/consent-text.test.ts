import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  AI_CONSENT_TEXT_VERSION,
  CONSENT_CENTER_LABELS,
  consentTextVersion,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * Review F8: the app's AI consent texts (a guardian's and an adult athlete's own) say the same as
 * the domain text: everything sent, where it is processed (the two providers, A9) and hosted
 * (Google Cloud in Doha, Qatar, ACA-2125), and that families read answers directly. The console
 * notice names the same places.
 */
const en = JSON.parse(
  readFileSync(
    join(__dirname, "../../../../../packages/figentra/i18n/assets/lang/en.json"),
    "utf8",
  ),
) as Record<string, string>;

describe("the AI consent text in the apps", () => {
  it("the guardian's text is the domain text", () => {
    expect(en["mobile.safety.consentKind.ai.description"]).toBe(
      CONSENT_CENTER_LABELS.ai.description,
    );
  });

  it("the adult athlete's own text lists the same items", () => {
    const self = en["mobile.safety.consentKind.ai.descriptionSelf"]!;
    for (const item of [
      "squad role",
      "shirt number",
      "register status",
      "invoice lines",
      "which processes it in Sweden and the United States",
      "Claude API in the United States",
      "Amazon Bedrock in the EU (Sweden)",
      "is hosted on Amazon Web Services in Milan, Italy, for now",
      "directly in the app",
      // ACA-2499: the match video passage, in the athlete's own words.
      "If your academy turns it on",
      "your coaches' questions about a match analysed from video",
      "times of match events and measured numbers",
      "never the video, a picture or a face",
      "only when a coach has confirmed who is who",
      "said yes to Video analysis",
      "Only the coaches of your team can ask",
    ])
      expect(self).toContain(item);
    expect(self).not.toContain("child");
  });

  it("Arabic carries the match video passage; Russian serves the approved English (ACA-2499)", () => {
    const read = (lang: string): Record<string, string> =>
      JSON.parse(
        readFileSync(
          join(__dirname, `../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
          "utf8",
        ),
      );
    const ar = read("ar");
    const ru = read("ru");
    // A catalogue with no native review recorded never carries consent text (i18n check config
    // `legalTexts`, CTO ruling 29 Nov). Russian is one of those, so it has no copy of these keys
    // and a Russian reader gets the approved English text, passage included. Once a native review
    // of ru is recorded this fails on purpose: then assert the Russian passage again.
    const config: { legalTexts: { targets: string[] } } = JSON.parse(
      readFileSync(
        join(__dirname, "../../../../../packages/figentra/i18n/check.config.json"),
        "utf8",
      ),
    );
    expect(config.legalTexts.targets).toContain("assets/lang/ru.json");
    for (const key of [
      "mobile.safety.consentKind.ai.description",
      "mobile.safety.consentKind.ai.descriptionSelf",
    ]) {
      expect(ar[key]).toContain("«تحليل الفيديو»");
      expect(ar[key]).toContain("«لاعباً من فريقنا»");
      expect(ru[key]).toBeUndefined();
      expect(en[key]).toContain("said yes to Video analysis");
      expect(en[key]).toContain('"a player of ours"');
    }
  });
});

describe("the AI consent text names no condition and no model (ACA-2872 r7)", () => {
  it("neither the guardian's text nor the adult athlete's own says 'if Academorix switches to it'", () => {
    for (const key of [
      "mobile.safety.consentKind.ai.description",
      "mobile.safety.consentKind.ai.descriptionSelf",
    ]) {
      expect(en[key], key).not.toMatch(/switch/i);
      expect(en[key], key).not.toMatch(/GLM|Z\.ai|Kimi|MiniMax/i);
      expect(en[key], key).toContain("or Amazon Bedrock in the EU (Sweden). ");
    }
  });

  it("they are versioned with the ledger: one AI_CONSENT_TEXT_VERSION for both, 2026-12-03.1", () => {
    // 2026-11-30.1 (r7) and the ACA-2499 match video passage together (ACA-2630, 2026-11-30.2),
    // then the interim EU location words (ACA-3137, 2026-12-03.1).
    expect(AI_CONSENT_TEXT_VERSION).toBe("2026-12-03.1");
    expect(consentTextVersion("ai")).toBe(AI_CONSENT_TEXT_VERSION);
  });
});

describe("the academy AI notice (A1, A9)", () => {
  it("says where the data is stored and both places it can be processed", () => {
    const to = en["console.assistant.notice.to"]!;
    for (const item of [
      // signed row 8, verbatim (ACA-3137, RULING-e5)
      "The data itself is hosted on Amazon Web Services in Milan, Italy, for now.",
      "Anthropic (the Claude API) in the United States",
      "Amazon Bedrock",
      "in the EU (Sweden)",
      "not used to train AI models",
    ])
      expect(to).toContain(item);
  });
});
