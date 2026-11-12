import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CONSENT_CENTER_LABELS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * Review F8: the app's AI consent texts (a guardian's and an adult athlete's own) say the same as
 * the domain text: everything sent, where, and that families read answers directly.
 */
const en = JSON.parse(
  readFileSync(join(__dirname, "../../../packages/figentra/i18n/locales/en.json"), "utf8"),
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
      "United States",
      "directly in the app",
    ])
      expect(self).toContain(item);
    expect(self).not.toContain("child");
  });
});
