import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONSENT_CENTER_LABELS } from "./consent";

/*
 * Review F8: the AI consent is opt-in, so its text must name everything a capability sends about
 * the child (assistant context.ts, Studio AI) and must not promise a coach reads every result:
 * family and adult-athlete answers are read directly in the app.
 */
const en = JSON.parse(
  readFileSync(join(__dirname, "../../../../figentra/i18n/locales/en.json"), "utf8"),
) as Record<string, string>;

describe("the AI consent text", () => {
  const texts = [
    CONSENT_CENTER_LABELS.ai.description,
    en["mobile.safety.consentKind.ai.description"]!,
    en["mobile.safety.consentKind.ai.descriptionSelf"]!,
  ];

  it("lists what is sent, where, and who reads it", () => {
    for (const t of texts) {
      for (const item of [
        "first name",
        "age",
        "teams",
        "squad role",
        "shirt number",
        "attendance",
        "register status",
        "assessment results",
        "session balances",
        "invoice lines",
        "United States",
        "directly in the app",
      ])
        expect(t).toContain(item);
      expect(t).not.toContain("a coach checks");
    }
  });

  it("the domain text and the app's English text are the same", () => {
    expect(en["mobile.safety.consentKind.ai.description"]).toBe(
      CONSENT_CENTER_LABELS.ai.description,
    );
  });
});
