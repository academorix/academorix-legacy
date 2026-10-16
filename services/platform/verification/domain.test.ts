import { describe, expect, it } from "vitest";

import {
  aggregateBusiness,
  canTransition,
  expiryOf,
  nextStatus,
  safeReasons,
  type AggregateParty,
  type BusinessFacts,
} from "./domain";
import { evaluatePolicy, latestPolicy, POLICIES, policyAt, policyHash } from "./policy";

describe("status transitions", () => {
  it("moves forward, reaches a decision from any in-flight status, never leaves a decision silently", () => {
    expect(canTransition("session_created", "in_progress")).toBe(true);
    expect(canTransition("session_created", "verified")).toBe(true);
    expect(canTransition("in_progress", "session_created")).toBe(false);
    expect(canTransition("needs_review", "verified")).toBe(true);
    expect(canTransition("verified", "rejected")).toBe(false);
    expect(canTransition("verified", "expired")).toBe(true);
    expect(canTransition("rejected", "session_created")).toBe(true);
    expect(canTransition("verified", "session_created")).toBe(false);
  });

  it("a provider reversing its decision sends the case to a person", () => {
    expect(nextStatus("verified", "rejected")).toBe("needs_review");
    expect(nextStatus("rejected", "verified")).toBe("needs_review");
    expect(nextStatus("verified", "in_progress")).toBeNull();
    expect(nextStatus("in_progress", "in_progress")).toBeNull();
    expect(nextStatus("expired", "verified")).toBeNull();
  });

  it("restricted reasons never reach a client", () => {
    expect(safeReasons(["possible_duplicate", "document_expired", "data_mismatch", "nonsense"])).toEqual([
      "document_expired",
    ]);
  });
});

describe("KYB aggregation", () => {
  const good: BusinessFacts = {
    fromRegistry: true,
    registryStatus: "active",
    registryVerified: true,
    ownershipComplete: true,
  };
  const party = (status: AggregateParty["status"], over: Partial<AggregateParty> = {}): AggregateParty => ({
    requiresVerification: true,
    skipped: false,
    childDeleted: false,
    status,
    ...over,
  });
  const agg = (providerStatus: Parameters<typeof aggregateBusiness>[0]["providerStatus"], facts: BusinessFacts, parties: AggregateParty[]) =>
    aggregateBusiness({ providerStatus, providerReasons: [], facts, parties });

  it("verified only when the registry, ownership and every required person pass", () => {
    expect(agg("verified", good, [party("verified"), party(null, { skipped: true })])).toEqual({
      status: "verified",
      reasons: ["registry_match"],
    });
  });

  it("waits for required people (awaiting_user), not a failure", () => {
    expect(agg("verified", good, [party("in_progress")])).toMatchObject({
      status: "awaiting_user",
      reasons: ["linked_persons_pending"],
    });
    expect(agg("in_progress", good, [party(null)]).status).toBe("awaiting_user");
  });

  it("a missing owner is a coverage gap for a person, never a pass", () => {
    expect(agg("verified", { ...good, ownershipComplete: false }, [])).toMatchObject({
      status: "needs_review",
      reasons: ["ownership_data_incomplete"],
    });
  });

  it("manual entry, a mismatch or an inactive company goes to review", () => {
    expect(agg("verified", { ...good, fromRegistry: false }, []).reasons).toContain("registry_unavailable");
    expect(agg("verified", { ...good, registryVerified: false }, []).reasons).toContain("registry_mismatch");
    expect(agg("verified", { ...good, registryStatus: "inactive" }, []).reasons).toContain("company_inactive");
  });

  it("a failed or deleted person check is reviewed; a provider rejection stands", () => {
    expect(agg("verified", good, [party("rejected")]).reasons).toContain("linked_person_failed");
    expect(agg("verified", good, [party("in_progress", { childDeleted: true })]).status).toBe("needs_review");
    expect(agg("rejected", good, [party("verified")]).status).toBe("rejected");
  });
});

describe("expiry", () => {
  const at = new Date("2026-10-16T00:00:00Z");
  it("is the earlier of the policy period and the document's expiry", () => {
    expect(expiryOf(at, null, undefined)).toBeNull();
    expect(expiryOf(at, 365, "2027-01-31")?.toISOString()).toBe("2027-01-31T23:59:59.000Z");
    expect(expiryOf(at, 10, "2030-01-01")?.toISOString()).toBe("2026-10-26T00:00:00.000Z");
  });
});

describe("policy engine", () => {
  it("staff, guardians and admins are eligible for their purpose; others are not", () => {
    expect(evaluatePolicy({ purpose: "staff_onboarding", roles: ["coach"], country: "AE" })).toMatchObject({
      allowed: true,
    });
    expect(evaluatePolicy({ purpose: "guardian_step_up", roles: ["guardian"], country: null }).allowed).toBe(true);
    expect(evaluatePolicy({ purpose: "tenant_admin", roles: ["coach"], country: null })).toMatchObject({
      allowed: false,
      code: "not_eligible",
    });
    expect(evaluatePolicy({ purpose: "business_payouts", roles: ["admin"], country: null }).allowed).toBe(false);
    expect(evaluatePolicy({ purpose: "business_payouts", roles: ["owner"], country: null }).allowed).toBe(true);
  });

  it("never asks someone whose only role is athlete (may be a child)", () => {
    expect(evaluatePolicy({ purpose: "staff_onboarding", roles: ["athlete"], country: null })).toMatchObject({
      allowed: false,
      code: "minor_subject",
    });
  });

  it("AML is off and a minor is never a subject, in every version", () => {
    for (const p of POLICIES) {
      expect(p.amlScreening).toBe(false);
      expect(p.allowMinorSubject).toBe(false);
      expect(p.evidenceRetentionDays).toBeGreaterThan(0);
    }
  });

  it("published versions are append-only (pinned hashes)", () => {
    const pinned: Record<string, string> = {
      "staff_onboarding@1": "070de6c3ba276562b0c27d3dd91005ed454e66a2ce4493c16c0790d8d10a0711",
      "guardian_step_up@1": "4d777fa895b5ae93aab46df2e250e9f2ab87349031b8c30195a078cf86ac9391",
      "tenant_admin@1": "d8ec5cd4f85a3c99b9b85024173b4d9cfde923b43578c604f0d87821fcd72b26",
      "business_payouts@1": "f3375007719fd61c3d2a4f1e158bbda80bac894fdc5be2a3f67efbf7f004c1f2",
    };
    for (const [key, hash] of Object.entries(pinned)) {
      const [purpose, version] = key.split("@") as [Parameters<typeof latestPolicy>[0], string];
      expect(policyHash(policyAt(purpose, version))).toBe(hash);
    }
    // Every version in the registry is pinned (add the new hash when you add a version).
    expect(POLICIES.map((p) => `${p.purpose}@${p.version}`).sort()).toEqual(Object.keys(pinned).sort());
  });
});
