import { describe, expect, it } from "vitest";

import {
  isPolicyKind,
  PLACEHOLDERS,
  POLICY_KINDS,
  renderTemplate,
  SEED_TEMPLATES,
  STARTER_NOTICE,
  starterText,
  unknownPlaceholders,
} from "../functions/policy-templates.function";

const facts = {
  name: "Northside Football Academy",
  country: "AE",
  currency: "AED",
  contactEmail: "hello@northside.example",
};

describe("starter policy texts", () => {
  it("every kind opens with the not-legal-advice notice", () => {
    for (const kind of POLICY_KINDS)
      expect(starterText(kind, facts).startsWith(STARTER_NOTICE)).toBe(true);
    expect(STARTER_NOTICE).toBe(
      "Starter text, not legal advice: have your counsel review before publishing.",
    );
  });

  it("is filled from the academy's own facts", () => {
    const terms = starterText("terms", facts);
    expect(terms).toContain("Northside Football Academy");
    expect(terms).toContain("United Arab Emirates");
    expect(terms).toContain("AED");
    expect(terms).toContain("hello@northside.example");
    expect(starterText("refund", facts)).toContain("AED");
    expect(starterText("privacy", facts)).toContain("Northside Football Academy");
  });

  it("copes with missing country and contact", () => {
    const text = starterText("privacy", { ...facts, country: null, contactEmail: null });
    expect(text).not.toContain("null");
    expect(text).toContain("ask us at the front desk");
  });

  it("knows its kinds", () => {
    expect(isPolicyKind("terms")).toBe(true);
    expect(isPolicyKind("cookies")).toBe(false);
  });
});

describe("starter policy templates (move 6)", () => {
  it("the seed uses only words the code fills, in every kind", () => {
    for (const kind of POLICY_KINDS) expect(unknownPlaceholders(SEED_TEMPLATES[kind])).toEqual([]);
    expect(PLACEHOLDERS).toEqual(["academyName", "inCountry", "currency", "contactLine"]);
  });

  it("fills the words once and never fills a word an academy's own name carries", () => {
    const out = renderTemplate(
      "Hello {academyName}{inCountry}, fees in {currency}. {contactLine}",
      {
        ...facts,
        name: "Odd {currency} Club",
      },
    );
    expect(out).toBe(
      "Hello Odd {currency} Club in United Arab Emirates, fees in AED. Questions about this policy: hello@northside.example.",
    );
  });

  it("leaves a word it does not know as typed and reports it", () => {
    expect(renderTemplate("a {nope} b", facts)).toBe("a {nope} b");
    expect(unknownPlaceholders("{academyName} {nope} {nope} {x}")).toEqual(["nope", "x"]);
  });

  it("serves an approved template instead of the seed, notice first, and the seed without one", () => {
    const approved = starterText("refund", facts, "Counsel's refund text for {academyName}.");
    expect(approved).toBe(
      `${STARTER_NOTICE}\n\nCounsel's refund text for Northside Football Academy.`,
    );
    expect(starterText("refund", facts, null)).toBe(starterText("refund", facts));
    expect(starterText("refund", facts)).toContain("Refund policy of Northside Football Academy");
  });
});
