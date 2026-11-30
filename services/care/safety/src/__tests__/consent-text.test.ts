import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CONSENT_CENTER_LABELS } from "@academorix/domain";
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
      "outside Qatar",
      "Claude API in the United States",
      "Amazon Bedrock in the EU (Sweden)",
      "is hosted on Google Cloud in Doha, Qatar",
      "directly in the app",
    ])
      expect(self).toContain(item);
    expect(self).not.toContain("child");
  });
});

describe("the academy AI notice (A1, A9)", () => {
  it("says where the data is stored and both places it can be processed", () => {
    const to = en["console.assistant.notice.to"]!;
    for (const item of [
      "hosted on Google Cloud in Doha, Qatar",
      "outside Qatar",
      "Anthropic (the Claude API) in the United States",
      "Amazon Bedrock",
      "in the EU (Sweden)",
      "not used to train AI models",
    ])
      expect(to).toContain(item);
  });
});
