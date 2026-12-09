import { describe, expect, it } from "vitest";

import {
  canDecide,
  canSubmit,
  DECISION_STATUS,
  decisionNeedsReason,
  goLiveGate,
  isOwedRow,
  isVerified,
  LEGAL_DOCUMENTS,
  LEGAL_VERSION,
  legalDocument,
  maskedLast4,
  REQUIREMENT_KEYS,
  REQUIREMENT_SOURCE,
  REVIEW_KEYS,
  REVIEW_REQUESTER,
  requirementRows,
  requirementsKindOf,
  requirementSpecs,
  submissionProblem,
  type RequirementKey,
  type RequirementItemState,
} from "../requirements";

const done = (...keys: RequirementKey[]): RequirementItemState[] =>
  keys.map((key) => ({ key, status: "done" }));
const keysOf = (kind: Parameters<typeof requirementSpecs>[0], f: { c: boolean; o: boolean }) =>
  requirementSpecs(kind, { cardPayments: f.c, foundingOffer: f.o }).map((s) => s.key);

describe("requirements kind", () => {
  it("reads a school and a single coach, everything else is an academy", () => {
    expect(requirementsKindOf("school")).toBe("school");
    expect(requirementsKindOf("single_coach")).toBe("single_coach");
    for (const t of ["academy", "multi_sport", "club", "gym", "", null, undefined])
      expect(requirementsKindOf(t)).toBe("academy");
  });
});

describe("what each kind owes", () => {
  it("an academy: agreements, licence, owner identity, safeguarding lead; payouts only with cards", () => {
    expect(keysOf("academy", { c: false, o: false })).toEqual([
      "terms",
      "dpa",
      "privacy_notice",
      "trade_licence",
      "owner_identity",
      "sms_sender_name",
      "staff_background_checks",
      "safeguarding_lead",
    ]);
    const full = keysOf("academy", { c: true, o: true });
    expect(full).toContain("payout_details");
    expect(full).toContain("business_verification");
    expect(full).toContain("founding_agreement");
  });

  it("a single coach: their own identity replaces the company check; licence only with cards", () => {
    const noCards = keysOf("single_coach", { c: false, o: false });
    expect(noCards).toContain("coach_identity");
    expect(noCards).not.toContain("owner_identity");
    expect(noCards).not.toContain("trade_licence");
    expect(noCards).not.toContain("payout_details");
    expect(noCards).not.toContain("business_verification");
    const cards = keysOf("single_coach", { c: true, o: false });
    expect(cards).toContain("trade_licence");
    expect(cards).toContain("payout_details");
    expect(cards).toContain("business_verification");
    expect(cards).not.toContain("owner_identity");
  });

  it("a school: the terms, a signatory with an authority letter, the safeguarding lead; no payouts", () => {
    const k = keysOf("school", { c: true, o: true });
    expect(k).toEqual(
      expect.arrayContaining(["terms", "signatory_authority", "safeguarding_lead"]),
    );
    expect(k).not.toContain("payout_details");
    expect(k).not.toContain("business_verification");
    expect(k).not.toContain("trade_licence");
    expect(k).not.toContain("owner_identity");
    expect(k).not.toContain("founding_agreement");
  });

  it("every key has a source and appears in some kind", () => {
    for (const key of REQUIREMENT_KEYS) {
      expect(REQUIREMENT_SOURCE[key]).toBeDefined();
      const some = (["academy", "single_coach", "school"] as const).some((kind) =>
        keysOf(kind, { c: true, o: true }).includes(key),
      );
      expect(some).toBe(true);
    }
  });
});

describe("the go-live gate and the verified badge", () => {
  const facts = { cardPayments: false, foundingOffer: false };
  const academy = (...d: RequirementKey[]) => requirementRows("academy", facts, done(...d));

  it("blocks until verification, the agreements and the safeguarding lead are done", () => {
    expect(goLiveGate(academy()).blocked).toEqual([
      "verification",
      "agreements",
      "safeguardingLead",
    ]);
    expect(goLiveGate(academy("terms", "dpa", "privacy_notice")).blocked).toEqual([
      "verification",
      "safeguardingLead",
    ]);
    const all = academy(
      "terms",
      "dpa",
      "privacy_notice",
      "trade_licence",
      "owner_identity",
      "safeguarding_lead",
    );
    expect(goLiveGate(all)).toEqual({ open: true, blocked: [], firstOpen: null });
  });

  it("payouts, the SMS sender name and staff checks do not block go live", () => {
    const g = goLiveGate(
      requirementRows(
        "academy",
        { cardPayments: true, foundingOffer: false },
        done(
          "terms",
          "dpa",
          "privacy_notice",
          "trade_licence",
          "owner_identity",
          "safeguarding_lead",
        ),
      ),
    );
    expect(g.open).toBe(true);
  });

  it("the founding agreement blocks only while a founding offer applies", () => {
    const base = [
      "terms",
      "dpa",
      "privacy_notice",
      "trade_licence",
      "owner_identity",
      "safeguarding_lead",
    ] as const;
    const withOffer = requirementRows(
      "academy",
      { cardPayments: false, foundingOffer: true },
      done(...base),
    );
    expect(goLiveGate(withOffer)).toMatchObject({ open: false, blocked: ["agreements"] });
    expect(goLiveGate(withOffer).firstOpen).toBe("founding_agreement");
  });

  it("in review, asked again and rejected are not done", () => {
    for (const status of ["in_review", "changes_requested", "rejected"] as const) {
      const rows = requirementRows("academy", facts, [{ key: "trade_licence", status }]);
      expect(rows.find((r) => r.key === "trade_licence")?.status).toBe(status);
      expect(goLiveGate(rows).blocked).toContain("verification");
    }
  });

  it("verified needs every verification item of the kind approved", () => {
    expect(isVerified(academy("trade_licence"))).toBe(false);
    expect(isVerified(academy("trade_licence", "owner_identity"))).toBe(true);
    const coach = requirementRows("single_coach", facts, done("coach_identity"));
    expect(isVerified(coach)).toBe(true);
    const school = requirementRows("school", facts, done("signatory_authority"));
    expect(isVerified(school)).toBe(true);
    expect(isVerified([])).toBe(false);
  });
});

describe("review decisions", () => {
  it("map to a status, and a reason is needed unless it is an approval", () => {
    expect(DECISION_STATUS).toEqual({
      approve: "done",
      ask_again: "changes_requested",
      reject: "rejected",
    });
    expect(decisionNeedsReason("approve")).toBe(false);
    expect(decisionNeedsReason("ask_again")).toBe(true);
    expect(decisionNeedsReason("reject")).toBe(true);
  });

  it("the academy submits from todo or after a refusal; a person decides only what is in review", () => {
    expect(["todo", "changes_requested", "rejected"].every((s) => canSubmit(s as never))).toBe(
      true,
    );
    expect(canSubmit("in_review")).toBe(false);
    expect(canSubmit("done")).toBe(false);
    expect(canDecide("in_review")).toBe(true);
    expect(canDecide("done")).toBe(false);
    expect(canDecide("todo")).toBe(false);
  });
});

describe("what a submission must carry", () => {
  it("a licence needs a file", () => {
    expect(submissionProblem("trade_licence", {})).toBe("requirements_file_needed");
    expect(submissionProblem("trade_licence", { fileIds: ["f1"] })).toBeNull();
  });
  it("an identity needs a file and the last four, never the whole number", () => {
    expect(submissionProblem("owner_identity", { fileIds: ["f"] })).toBe(
      "requirements_number_last4",
    );
    expect(submissionProblem("owner_identity", { fileIds: ["f"], numberLast4: "12345" })).toBe(
      "requirements_number_last4",
    );
    expect(submissionProblem("owner_identity", { fileIds: ["f"], numberLast4: "5678" })).toBeNull();
    expect(submissionProblem("coach_identity", { numberLast4: "5678" })).toBe(
      "requirements_file_needed",
    );
  });
  it("a signatory needs a letter and a name", () => {
    expect(submissionProblem("signatory_authority", { fileIds: ["f"] })).toBe(
      "requirements_signatory_name",
    );
    expect(
      submissionProblem("signatory_authority", { fileIds: ["f"], text: "Aisha Rahman" }),
    ).toBeNull();
  });
  it("an SMS sender name is 3 to 11 letters and digits, starting with a letter", () => {
    for (const bad of ["", "ab", "1Academy", "Academy Name!", "ThisIsTooLongName"])
      expect(submissionProblem("sms_sender_name", { text: bad })).toBe("requirements_sender_name");
    for (const good of ["Oryx", "Oryx FC", "Falcon2"])
      expect(submissionProblem("sms_sender_name", { text: good })).toBeNull();
  });
  it("masks an identity number to its last four", () => {
    expect(maskedLast4("A1234 5678")).toBe("•••• 5678");
  });
});

describe("the legal documents an acceptance names", () => {
  // The hash of each approved source file is checked in services/platform/tenancy/src/__tests__/requirements-documents.test.ts.
  it("is looked up by kind, version and locale; an unknown one is null", () => {
    // v1.0 to v1.0.5 (the archive) and v1.0.6 (in force), three documents in two languages each.
    expect(LEGAL_DOCUMENTS.length).toBe(42);
    expect(legalDocument("terms", "1.0", "en")?.path).toBe("/legal/terms");
    expect(legalDocument("terms", "1.0.1", "en")?.path).toBe("/legal/terms");
    expect(legalDocument("terms", "1.0.2", "en")?.path).toBe("/legal/terms");
    expect(legalDocument("terms", "1.0.2", "ar")?.path).toBe("/legal/terms");
    expect(legalDocument("dpa", "1.0.3", "ar")?.path).toBe("/legal/dpa");
    expect(legalDocument("dpa", "1.0.4", "ar")?.path).toBe("/legal/dpa");
    expect(legalDocument("dpa", "1.0.5", "ar")?.path).toBe("/legal/dpa");
    expect(legalDocument("dpa", "1.0.6", "ar")?.path).toBe("/legal/dpa");
    expect(legalDocument("terms", "9.9", "en")).toBeNull();
    expect(legalDocument("founding_agreement", "1.0", "en")).toBeNull();
  });
  it("carries every version with its own hashes; v1.0.6 is current", () => {
    expect(LEGAL_VERSION).toBe("1.0.6");
    for (const version of ["1.0", "1.0.1", "1.0.2", "1.0.3", "1.0.4", "1.0.5", "1.0.6"])
      for (const kind of ["terms", "dpa", "privacy_notice"] as const)
        for (const locale of ["en", "ar"] as const)
          expect(
            legalDocument(kind, version, locale)?.sha256,
            `${kind} ${version} ${locale}`,
          ).toMatch(/^[0-9a-f]{64}$/);
    // The correction changed the text, so each document has a new hash (an acceptance names one).
    for (const kind of ["terms", "dpa", "privacy_notice"] as const)
      for (const locale of ["en", "ar"] as const)
        expect(legalDocument(kind, "1.0.1", locale)?.sha256).not.toBe(
          legalDocument(kind, "1.0", locale)?.sha256,
        );
    // v1.0.2 changed the Terms only: the privacy notice and the DPA are the v1.0.1 files.
    for (const locale of ["en", "ar"] as const) {
      expect(legalDocument("terms", "1.0.2", locale)?.sha256).not.toBe(
        legalDocument("terms", "1.0.1", locale)?.sha256,
      );
      for (const kind of ["dpa", "privacy_notice"] as const)
        expect(legalDocument(kind, "1.0.2", locale)?.sha256).toBe(
          legalDocument(kind, "1.0.1", locale)?.sha256,
        );
    }
    // v1.0.3 (ACA-3058) changed the privacy notice and the DPA only: the Terms are the v1.0.2 files.
    for (const locale of ["en", "ar"] as const) {
      expect(legalDocument("terms", "1.0.3", locale)?.sha256).toBe(
        legalDocument("terms", "1.0.2", locale)?.sha256,
      );
      for (const kind of ["dpa", "privacy_notice"] as const)
        expect(legalDocument(kind, "1.0.3", locale)?.sha256).not.toBe(
          legalDocument(kind, "1.0.2", locale)?.sha256,
        );
    }
    // v1.0.4 (ACA-3058) changed the Arabic privacy notice and DPA only (the brand in Arabic script):
    // the Terms and the English privacy notice and DPA are the v1.0.3 files.
    for (const locale of ["en", "ar"] as const)
      expect(legalDocument("terms", "1.0.4", locale)?.sha256).toBe(
        legalDocument("terms", "1.0.3", locale)?.sha256,
      );
    for (const kind of ["dpa", "privacy_notice"] as const) {
      expect(legalDocument(kind, "1.0.4", "en")?.sha256).toBe(
        legalDocument(kind, "1.0.3", "en")?.sha256,
      );
      expect(legalDocument(kind, "1.0.4", "ar")?.sha256).not.toBe(
        legalDocument(kind, "1.0.3", "ar")?.sha256,
      );
    }
    // v1.0.5 (ACA-3137, the interim EU hosting) changes all six documents: each has a new hash.
    for (const kind of ["terms", "dpa", "privacy_notice"] as const)
      for (const locale of ["en", "ar"] as const)
        expect(legalDocument(kind, "1.0.5", locale)?.sha256).not.toBe(
          legalDocument(kind, "1.0.4", locale)?.sha256,
        );
    // The v1.0 hashes are production's (apps/academorix/docs/src/internal/policies/legal/v1.0/SHA256SUMS at 1867a1d118).
    expect(legalDocument("terms", "1.0", "en")?.sha256).toBe(
      "8892da38a29c3b6f9f618f49644c49faefd05925a406f4a808904aad0070caf2",
    );
  });
});

describe("the one requirements register (ACA-2586)", () => {
  it("names the requester of every row an academy owes by key", () => {
    for (const key of REVIEW_KEYS) expect(REVIEW_REQUESTER[key]).toBeDefined();
    expect(isOwedRow("trade_licence", "academorix")).toBe(true);
    expect(isOwedRow("sms_sender_name", "telecom_regulator")).toBe(true);
  });

  it("a document someone else asked for is a request, not the item the academy owes", () => {
    expect(isOwedRow("trade_licence", "stripe")).toBe(false);
    expect(isOwedRow("sms_sender_name", "academorix")).toBe(false);
    expect(isOwedRow("proof_of_address", "stripe")).toBe(false);
    expect(isOwedRow("business_verification", "academorix")).toBe(false);
  });

  it("the business verification row is derived and never blocks go-live", () => {
    expect(REQUIREMENT_SOURCE.business_verification).toBe("derived");
    const rows = requirementRows("academy", { cardPayments: true, foundingOffer: false }, []);
    const kyb = rows.find((r) => r.key === "business_verification");
    expect(kyb?.gates).toBe(false);
    expect(goLiveGate(rows).blocked).not.toContain("business_verification");
  });
});
