import { describe, expect, it } from "vitest";
import {
  PROVIDER_OUTCOME_STATUSES,
  PURPOSE_SUBJECT,
  REVIEW_ACTIONS,
  REVIEW_ACTION_STATUS,
  STATUS_EVENT,
  TERMINAL_STATUSES,
  VERIFICATION_EVENTS,
  VERIFICATION_PURPOSES,
  VERIFICATION_STATUSES,
  aggregateBusinessStatus,
  verificationAttemptsLeft,
  canTransitionVerification,
  isStillValid,
  isValidNextPolicyVersion,
  partiesRequiringKyc,
  verificationRequirementFor,
  verificationExpiresAt,
  safeReasons,
  toVerificationSummary,
  validateVerificationPolicy,
  type VerificationPolicy,
} from "./index";

const undecided = {
  vendor_evidence: null,
  case_metadata: null,
  consent: null,
  review: null,
  webhook_event: null,
} as const;

const decided = {
  vendor_evidence: 30,
  case_metadata: 365,
  consent: 365,
  review: 365,
  webhook_event: 30,
} as const;

function personPolicy(over: Partial<VerificationPolicy> = {}): VerificationPolicy {
  return {
    purpose: "staff_onboarding",
    version: 1,
    countries: [],
    checks: ["document", "liveness", "face_match"],
    amlScreening: false,
    validDays: null,
    retentionDays: undecided,
    maxAttempts: 3,
    noticeVersion: "",
    allowMinorSubject: false,
    ...over,
  };
}

function businessPolicy(over: Partial<VerificationPolicy> = {}): VerificationPolicy {
  return {
    ...personPolicy(),
    purpose: "business_payouts",
    checks: [],
    business: {
      acceptedSources: ["registry"],
      partiesRequiringKyc: ["authorized_representative", "ubo"],
      uboThresholdPct: 25,
      requireRepresentativeAuthority: true,
    },
    ...over,
  };
}

describe("statuses", () => {
  it("allows the happy path and blocks skipping the provider", () => {
    expect(canTransitionVerification("not_started", "session_created")).toBe(true);
    expect(canTransitionVerification("submitted", "verified")).toBe(true);
    expect(canTransitionVerification("not_started", "verified")).toBe(false);
  });

  it("re-opens terminal statuses only through a new attempt or a review", () => {
    for (const s of TERMINAL_STATUSES) {
      expect(canTransitionVerification(s, "in_progress")).toBe(false);
      expect(canTransitionVerification(s, "submitted")).toBe(false);
      expect(canTransitionVerification(s, "verified")).toBe(false);
    }
    expect(canTransitionVerification("rejected", "needs_review")).toBe(true);
  });

  it("lets every open status be cancelled (consent withdrawn)", () => {
    for (const s of VERIFICATION_STATUSES) {
      if (TERMINAL_STATUSES.includes(s) || s === "not_required") continue;
      expect(canTransitionVerification(s, "cancelled")).toBe(true);
    }
  });

  it("reaches every status from a start state", () => {
    const reached = new Set<string>(["not_required", "not_started"]);
    for (const a of VERIFICATION_STATUSES)
      for (const b of VERIFICATION_STATUSES) if (canTransitionVerification(a, b)) reached.add(b);
    expect([...reached].sort()).toEqual([...VERIFICATION_STATUSES].sort());
  });

  it("keeps our own start states out of provider outcomes", () => {
    const outcomes: readonly string[] = PROVIDER_OUTCOME_STATUSES;
    expect(outcomes).not.toContain("not_required");
    expect(outcomes).not.toContain("not_started");
    expect(outcomes).not.toContain("session_created");
  });

  it("maps announced statuses to known events", () => {
    for (const s of VERIFICATION_STATUSES) {
      const e = STATUS_EVENT[s];
      if (e !== null) expect(VERIFICATION_EVENTS).toContain(e);
    }
  });
});

describe("reasons and summaries", () => {
  it("hides anti-fraud and screening reasons from clients", () => {
    expect(
      safeReasons([
        "document_expired",
        "possible_duplicate",
        "data_mismatch",
        "screening_possible_match",
      ]),
    ).toEqual(["document_expired"]);
  });

  it("builds a summary without restricted reasons", () => {
    const s = toVerificationSummary({
      caseId: "vcs_1",
      subjectKind: "person",
      purpose: "staff_onboarding",
      status: "needs_review",
      reasons: ["possible_duplicate", "manual_review_required"],
      policyVersion: 2,
      verifiedAt: null,
      expiresAt: null,
    });
    expect(s.reasons).toEqual(["manual_review_required"]);
    expect(Object.keys(s).sort()).toEqual(
      [
        "caseId",
        "expiresAt",
        "policyVersion",
        "purpose",
        "reasons",
        "status",
        "subjectKind",
        "verifiedAt",
      ].sort(),
    );
  });

  it("maps every purpose to a subject kind", () => {
    for (const p of VERIFICATION_PURPOSES) expect(PURPOSE_SUBJECT[p]).toBeDefined();
    expect(PURPOSE_SUBJECT.business_payouts).toBe("business");
    expect(PURPOSE_SUBJECT.business_party).toBe("person");
  });

  it("every review action lands on a status a review may move to", () => {
    for (const a of REVIEW_ACTIONS) {
      const to = REVIEW_ACTION_STATUS[a];
      if (to === "needs_review") continue;
      expect(canTransitionVerification("needs_review", to)).toBe(true);
    }
  });
});

describe("KYB aggregation", () => {
  it("passes the entity status through until the entity itself is verified", () => {
    expect(aggregateBusinessStatus("needs_review", []).status).toBe("needs_review");
  });

  it("waits for required parties without calling it a failure", () => {
    const r = aggregateBusinessStatus("verified", [
      { role: "authorized_representative", required: true, status: "in_progress" },
      { role: "director", required: false, status: null },
    ]);
    expect(r).toEqual({
      status: "awaiting_user",
      reasons: ["linked_persons_pending", "representative_pending"],
    });
  });

  it("verifies once every required party is verified", () => {
    const r = aggregateBusinessStatus("verified", [
      { role: "ubo", required: true, status: "verified" },
      { role: "shareholder", required: false, status: "rejected" },
    ]);
    expect(r.status).toBe("verified");
  });

  it("sends a rejected required party to review, never to auto-reject", () => {
    const r = aggregateBusinessStatus("verified", [
      { role: "ubo", required: true, status: "rejected" },
    ]);
    expect(r.status).toBe("needs_review");
  });

  it("applies the UBO threshold to shareholders", () => {
    const parties = [
      {
        role: "shareholder" as const,
        providerPartyId: "a",
        ownershipPct: 30,
        source: "registry" as const,
      },
      {
        role: "shareholder" as const,
        providerPartyId: "b",
        ownershipPct: 10,
        source: "registry" as const,
      },
      {
        role: "authorized_representative" as const,
        providerPartyId: "c",
        source: "declared" as const,
      },
    ];
    const ids = partiesRequiringKyc(parties, {
      partiesRequiringKyc: ["ubo", "authorized_representative"],
      uboThresholdPct: 25,
    }).map((p) => p.providerPartyId);
    expect(ids).toEqual(["a", "c"]);
  });
});

describe("policy", () => {
  it("accepts an off policy with undecided retention", () => {
    expect(validateVerificationPolicy(personPolicy())).toEqual([]);
    expect(validateVerificationPolicy(businessPolicy())).toEqual([]);
  });

  it("refuses to switch a policy on before retention and notice are decided", () => {
    const problems = validateVerificationPolicy(personPolicy({ countries: ["AE"] }));
    expect(problems).toContain("an active policy needs a notice version");
    expect(problems.some((p) => p.startsWith("retention for vendor_evidence"))).toBe(true);
    expect(
      validateVerificationPolicy(
        personPolicy({ countries: ["AE"], noticeVersion: "v1", retentionDays: decided }),
      ),
    ).toEqual([]);
  });

  it("rejects malformed policies", () => {
    expect(validateVerificationPolicy(personPolicy({ countries: ["uae"] })).length).toBeGreaterThan(
      0,
    );
    expect(validateVerificationPolicy(personPolicy({ checks: ["face_match"] }))).toContain(
      "face_match needs the document check",
    );
    expect(validateVerificationPolicy(businessPolicy({ business: undefined }))).toContain(
      "a business policy needs business rules",
    );
    expect(
      validateVerificationPolicy(businessPolicy({ checks: ["document"] })).length,
    ).toBeGreaterThan(0);
  });

  it("only accepts the next version of the same purpose", () => {
    const v1 = personPolicy();
    expect(isValidNextPolicyVersion(null, v1)).toBe(true);
    expect(isValidNextPolicyVersion(v1, personPolicy({ version: 2 }))).toBe(true);
    expect(isValidNextPolicyVersion(v1, personPolicy({ version: 1 }))).toBe(false);
    expect(isValidNextPolicyVersion(v1, businessPolicy({ version: 2 }))).toBe(false);
  });

  it("routes a minor to the guardian and requires nothing outside the country list", () => {
    const p = personPolicy({ countries: ["AE"] });
    expect(verificationRequirementFor(p, { country: "ae", isMinor: false })).toBe("required");
    expect(verificationRequirementFor(p, { country: "AE", isMinor: true })).toBe("guardian_route");
    expect(verificationRequirementFor(p, { country: "SA", isMinor: false })).toBe("not_required");
    expect(verificationRequirementFor(personPolicy(), { country: "AE", isMinor: false })).toBe(
      "not_required",
    );
  });

  it("counts attempts left", () => {
    expect(verificationAttemptsLeft(personPolicy(), 1)).toBe(2);
    expect(verificationAttemptsLeft(personPolicy(), 5)).toBe(0);
  });

  it("expires a result after validDays or the document expiry, whichever is first", () => {
    const at = "2026-01-01T00:00:00.000Z";
    expect(isStillValid(at, 365, new Date("2026-06-01"))).toBe(true);
    expect(isStillValid(at, 365, new Date("2027-01-02"))).toBe(false);
    expect(isStillValid(at, null, new Date("2040-01-01"))).toBe(true);
    expect(verificationExpiresAt(at, 365, "2026-03-01")).toBe("2026-03-01T00:00:00.000Z");
    expect(verificationExpiresAt(at, 30, "2030-01-01")).toBe("2026-01-31T00:00:00.000Z");
    expect(verificationExpiresAt(at, null, null)).toBeNull();
  });
});
