import { describe, expect, it } from "vitest";

import {
  academyReason,
  academyStatus,
  academyView,
  DECIDED_ACTIONS,
  decideRequirement,
  DEFAULT_REQUESTER,
  DOCUMENT_LINK_TTL_S,
  maskReference,
  needsAcademyReason,
  openingAudit,
  REQUIREMENT_DECISIONS,
  REQUIREMENT_KINDS,
  REQUIREMENT_STATES,
  revealAudit,
  startOfUtcDay,
  trailBody,
  validReference,
} from "./requirement-domain";

/*
 * The requirement register's pure rules (ACA-2444): decisions only from a waiting state, what the
 * academy sees, the masked reference, and the audit facts of an opening and a reveal (never the
 * value, never a URL).
 */
const facts = {
  id: "vrq_test",
  kind: "trade_licence" as const,
  requester: "academorix" as const,
  rootPath: "root",
};

describe("requirement decisions", () => {
  it("apply only to a requirement waiting for a person", () => {
    for (const from of ["submitted", "escalated"] as const) {
      expect(decideRequirement(from, "approve")).toBe("approved");
      expect(decideRequirement(from, "request_reupload")).toBe("reupload_requested");
      expect(decideRequirement(from, "reject")).toBe("rejected");
    }
    for (const from of ["approved", "rejected", "reupload_requested"] as const)
      for (const action of REQUIREMENT_DECISIONS)
        expect(decideRequirement(from, action)).toBeNull();
  });

  it("escalate moves a waiting item to the senior queue once", () => {
    expect(decideRequirement("submitted", "escalate")).toBe("escalated");
    expect(decideRequirement("escalated", "escalate")).toBeNull();
    expect(DECIDED_ACTIONS).not.toContain("escalate");
  });

  it("reject and send again need the reason the academy sees (10–500)", () => {
    expect(needsAcademyReason("reject")).toBe(true);
    expect(needsAcademyReason("request_reupload")).toBe(true);
    expect(needsAcademyReason("approve")).toBe(false);
    expect(needsAcademyReason("escalate")).toBe(false);
    expect(academyReason("  too short ")).toBeNull();
    expect(academyReason("The licence has expired.")).toBe("The licence has expired.");
    expect(academyReason("x".repeat(501))).toBeNull();
  });

  it("every kind has a usual requester", () => {
    for (const k of REQUIREMENT_KINDS) expect(DEFAULT_REQUESTER[k]).toBeTruthy();
  });
});

describe("what the academy sees", () => {
  it("escalation reads as in review; the reason shows on reject and send again only", () => {
    expect(academyStatus("escalated")).toBe("in_review");
    expect(academyStatus("submitted")).toBe("in_review");
    for (const s of REQUIREMENT_STATES) {
      const v = academyView({ state: s, academyReason: "Please send the full page." });
      expect(v.reason).toBe(
        s === "rejected" || s === "reupload_requested" ? "Please send the full page." : null,
      );
    }
  });
});

describe("the reference", () => {
  it("is masked to its last 4", () => {
    expect(maskReference("CN-1234567")).toBe("•••• 4567");
    expect(maskReference("123")).toBe("••••");
    expect(maskReference(null)).toBeNull();
  });

  it("accepts letters, digits and separators, at most 64", () => {
    expect(validReference(" CN-12/34.5 ")).toBe("CN-12/34.5");
    expect(validReference("<script>")).toBeNull();
    expect(validReference("")).toBeNull();
    expect(validReference("1".repeat(65))).toBeNull();
  });
});

describe("audit facts", () => {
  const licence = "fake-CN-9876543210";

  it("a reveal records who / when / why, never the value", () => {
    const input = revealAudit(facts, "Checking the licence against the registry");
    expect(input.reason).toBe("Checking the licence against the registry");
    expect(JSON.stringify(input)).not.toContain(licence);
    expect(JSON.stringify(input)).not.toContain("9876");
    expect(input.changes?.map((c) => c.field)).toEqual(["reference"]);
  });

  it("an opening is record.viewed with the file id, never a URL", () => {
    const input = openingAudit(facts, "fil_abc");
    expect(input.action).toBe("record.viewed");
    expect(JSON.stringify(input)).not.toMatch(/https?:/);
  });

  it("trail lines carry ids, kinds and the reason only", () => {
    expect(trailBody(facts, "opened")).toBe(
      "Requirement vrq_test (trade_licence): document opened",
    );
    expect(trailBody(facts, "revealed", "Registry check")).toBe(
      "Requirement vrq_test (trade_licence): reference revealed — Registry check",
    );
  });
});

describe("times", () => {
  it("links live five minutes; openings count from 00:00 UTC", () => {
    expect(DOCUMENT_LINK_TTL_S).toBe(300);
    expect(startOfUtcDay(new Date("2026-11-27T23:59:00+04:00")).toISOString()).toBe(
      "2026-11-27T00:00:00.000Z",
    );
  });
});
