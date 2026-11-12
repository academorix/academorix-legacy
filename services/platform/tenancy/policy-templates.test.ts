import { describe, expect, it } from "vitest";

import { isPolicyKind, POLICY_KINDS, STARTER_NOTICE, starterText } from "./policy-templates";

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
