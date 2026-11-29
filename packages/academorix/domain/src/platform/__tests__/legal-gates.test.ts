import { describe, expect, it } from "vitest";

import {
  isProductionEnvironment,
  isUnder13,
  LEGAL_GATE_KEYS,
  LEGAL_GATE_REFUSALS,
  legalGateOpen,
  PRIVACY_LEAD_KEYS,
  privacyLeadContact,
  privacyLeadEmailProblem,
  privacyLeadNameProblem,
} from "../legal-gates";

describe("legal gates", () => {
  it("are the clinical-notes and under-13 gates, each with its own refusal", () => {
    expect([...LEGAL_GATE_KEYS]).toEqual([
      "legal.gates.clinicalNotes",
      "legal.gates.under13Accounts",
    ]);
    expect(LEGAL_GATE_REFUSALS["legal.gates.clinicalNotes"].code).toBe(
      "medical_clinical_notes_paused",
    );
    expect(LEGAL_GATE_REFUSALS["legal.gates.under13Accounts"].code).toBe("people_under_13_paused");
  });

  it("recognises production by the environment name", () => {
    for (const env of ["production", "production-gcp", "prod", "PROD-eu"])
      expect(isProductionEnvironment(env)).toBe(true);
    for (const env of ["", null, undefined, "staging", "staging-gcp", "dev", "pr42", "local"])
      expect(isProductionEnvironment(env)).toBe(false);
  });

  it("by default: closed in production, open everywhere else", () => {
    expect(legalGateOpen("default", "production-gcp")).toBe(false);
    expect(legalGateOpen(undefined, "production")).toBe(false);
    expect(legalGateOpen("default", "staging")).toBe(true);
    expect(legalGateOpen("default", "")).toBe(true);
  });

  it("an operator's on or off wins everywhere", () => {
    expect(legalGateOpen("on", "production-gcp")).toBe(true);
    expect(legalGateOpen("off", "staging")).toBe(false);
    expect(legalGateOpen(" off ", "dev")).toBe(false);
  });

  it("a garbled value never opens a gate in production", () => {
    for (const v of ["yes", "true", "ON ", 1, true, {}, "enabled"])
      expect(legalGateOpen(v, "production")).toBe(false);
  });
});

describe("under 13", () => {
  const on = new Date("2027-06-15T10:00:00Z");
  it("counts from the thirteenth birthday", () => {
    expect(isUnder13("2014-06-15", on)).toBe(false);
    expect(isUnder13("2014-06-16", on)).toBe(true);
    expect(isUnder13("2010-01-01", on)).toBe(false);
    expect(isUnder13("2020-01-01", on)).toBe(true);
  });

  it("an unreadable date of birth counts as under 13 (fails closed)", () => {
    for (const v of ["", "not a date", "15/06/2014"]) expect(isUnder13(v, on)).toBe(true);
  });
});

describe("the Privacy Lead contact", () => {
  it("is two platform settings, empty by default, so nothing shows until an address is set", () => {
    expect(PRIVACY_LEAD_KEYS).toEqual({
      name: "legal.privacyLead.name",
      email: "legal.privacyLead.email",
    });
    expect(privacyLeadContact("", "")).toBeNull();
    expect(privacyLeadContact("Privacy Lead", "")).toBeNull();
    expect(privacyLeadContact("Privacy Lead", "not an address")).toBeNull();
  });

  it("shows the role and its address, and names the role when the name is empty", () => {
    expect(privacyLeadContact("  Privacy   Lead ", " privacy@academorix.com ")).toEqual({
      name: "Privacy Lead",
      email: "privacy@academorix.com",
    });
    expect(privacyLeadContact("", "privacy@academorix.com")).toEqual({
      name: "Privacy Lead",
      email: "privacy@academorix.com",
    });
  });

  it("the settings accept empty or a well-formed value only", () => {
    expect(privacyLeadNameProblem("")).toBeNull();
    expect(privacyLeadNameProblem("Privacy Lead")).toBeNull();
    expect(privacyLeadNameProblem("a\nb")).not.toBeNull();
    expect(privacyLeadNameProblem("x".repeat(81))).not.toBeNull();
    expect(privacyLeadEmailProblem("")).toBeNull();
    expect(privacyLeadEmailProblem("privacy@academorix.com")).toBeNull();
    expect(privacyLeadEmailProblem("two@a.com, three@b.com")).not.toBeNull();
    expect(privacyLeadEmailProblem("nobody")).not.toBeNull();
  });
});
