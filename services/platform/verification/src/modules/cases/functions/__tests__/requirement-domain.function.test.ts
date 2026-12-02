import { describe, expect, it } from "vitest";

import {
  academyReason,
  academyStatus,
  academyView,
  askAudit,
  askRecipients,
  DECIDED_ACTIONS,
  decideRequirement,
  decisionAudit,
  DEFAULT_REQUESTER,
  DOCUMENT_LINK_TTL_S,
  maskReference,
  needsAcademyReason,
  OPEN_FOR_UPLOAD,
  OPEN_STATES,
  openingAudit,
  reasonCarriesReference,
  REQUIREMENT_DECISIONS,
  REQUIREMENT_KINDS,
  REQUIREMENT_STATES,
  revealAudit,
  startOfUtcDay,
  submittedAudit,
  trailBody,
  validReference,
} from "../../../verification/functions/requirement-domain.function";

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

describe("asking an academy for a document", () => {
  it("an asked requirement waits for the academy, not a reviewer", () => {
    expect(OPEN_FOR_UPLOAD).toContain("asked");
    expect(OPEN_STATES).toEqual(
      expect.arrayContaining(["asked", "reupload_requested", "rejected", "submitted", "escalated"]),
    );
    expect(OPEN_STATES).not.toContain("approved");
    for (const action of REQUIREMENT_DECISIONS)
      expect(decideRequirement("asked", action)).toBeNull();
    expect(academyStatus("asked")).toBe("asked");
    expect(academyView({ state: "asked", academyReason: "left over" })).toEqual({
      status: "asked",
      reason: null,
    });
  });

  it("only owners and admins hear about it, once each", () => {
    expect(
      askRecipients([
        { userId: "usr_o", role: "owner" },
        { userId: "usr_a", role: "admin" },
        { userId: "usr_a", role: "admin" },
        { userId: "usr_c", role: "coach" },
        { userId: "usr_f", role: "finance" },
      ]),
    ).toEqual(["usr_o", "usr_a"]);
    expect(askRecipients([])).toEqual([]);
  });

  it("the audit record names who, why, the kind and the requester; no value or file", () => {
    const input = askAudit(facts, "Stripe needs the licence for payouts");
    expect(input.action).toBe("requirement.asked");
    expect(input.reason).toBe("Stripe needs the licence for payouts");
    expect(input.target).toEqual({ type: "requirement", id: "vrq_test", label: "trade_licence" });
    expect(input.changes?.map((c) => [c.field, c.after])).toEqual([
      ["state", "asked"],
      ["kind", "trade_licence"],
      ["requester", "academorix"],
    ]);
    expect(JSON.stringify(input)).not.toMatch(/fil_|https?:/);
    expect(trailBody(facts, "asked", "Payouts")).toBe(
      "Requirement vrq_test (trade_licence): asked of the academy — Payouts",
    );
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

  it("an opening is record.viewed with the file id and the reason, never a URL", () => {
    const input = openingAudit(facts, "fil_abc", "Checking the licence holder's name");
    expect(input.action).toBe("record.viewed");
    expect(input.target).toEqual({
      type: "requirement_document",
      id: "vrq_test",
      label: "trade_licence",
    });
    expect(input.reason).toBe("Checking the licence holder's name");
    expect(input.changes).toEqual([{ field: "file", after: "fil_abc", class: "internal" }]);
    expect(JSON.stringify(input)).not.toMatch(/https?:/);
  });

  it("trail lines carry ids, kinds and the reason only", () => {
    expect(trailBody(facts, "opened", "Checking the holder")).toBe(
      "Requirement vrq_test (trade_licence): document opened — Checking the holder",
    );
    expect(trailBody(facts, "revealed", "Registry check")).toBe(
      "Requirement vrq_test (trade_licence): reference revealed — Registry check",
    );
  });
});

describe("a reason never carries the reference", () => {
  const ref = "CN-9876543210";
  it("matches the reference without case, whitespace or - / . separators", () => {
    for (const reason of [
      "Checking CN-9876543210 against the registry",
      "Checking cn-9876543210 against the registry",
      "Checking CN 9876 543 210 against the registry",
      "Checking CN/98.76-54 32\t10 against the registry",
      "CN9876543210",
    ])
      expect(reasonCarriesReference(reason, ref), reason).toBe(true);
  });

  it("lets a normal reason through, and a part of the reference", () => {
    expect(reasonCarriesReference("Checking the licence against the registry", ref)).toBe(false);
    expect(reasonCarriesReference("The masked view ends 3210, checking it", ref)).toBe(false);
    // The academy's reason: say what is wrong without the number.
    expect(
      reasonCarriesReference("The licence number does not match the document, send it again", ref),
    ).toBe(false);
    expect(
      reasonCarriesReference("The licence number CN 9876-543210 does not match the document", ref),
    ).toBe(true);
  });

  it("does not look for a reference under 4 characters once compacted, or none", () => {
    expect(reasonCarriesReference("Reason mentions A-1-2 in passing", "A-1-2")).toBe(false);
    expect(reasonCarriesReference("Reason mentions AB12 in passing", "A-B.1/2")).toBe(true);
    expect(reasonCarriesReference("Checking the licence against the registry", null)).toBe(false);
    expect(reasonCarriesReference("", ref)).toBe(false);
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

describe("the audit records of a send and of a decision (ACA-2586)", () => {
  const row = { id: "vrq_one", kind: "owner_identity", rootPath: "root" };

  it("a send records the row, its states and counts: never a document, a number or a reference", () => {
    const a = submittedAudit(row, {
      previousState: "asked",
      attempt: 2,
      fileIds: ["fil_a", "fil_b"],
      referenceSet: true,
    });
    expect(a).toMatchObject({
      action: "requirement.submitted",
      scopePath: "root",
      target: { type: "requirement", id: "vrq_one", label: "owner_identity" },
    });
    expect(a.changes).toEqual([
      { field: "state", before: "asked", after: "submitted", class: "public" },
      { field: "attempt", after: 2, class: "public" },
      { field: "documents", after: 2, class: "public" },
      { field: "reference", after: "set", class: "internal" },
    ]);
  });

  it("a single document's opaque id is kept (as ACA-2444 recorded it); a new row has no state before", () => {
    const a = submittedAudit(row, {
      previousState: null,
      attempt: 1,
      fileIds: ["fil_a"],
      referenceSet: false,
    });
    expect(a.changes).toContainEqual({ field: "file", after: "fil_a", class: "internal" });
    expect(a.changes).toContainEqual({
      field: "state",
      before: null,
      after: "submitted",
      class: "public",
    });
    expect(JSON.stringify(a)).not.toContain("reference");
  });

  it("a decision records who moved which row from which state to which, and the academy's reason", () => {
    const a = decisionAudit(
      row,
      "request_reupload",
      { from: "submitted", to: "reupload_requested" },
      "Send every page",
    );
    expect(a.action).toBe("requirement.review_request_reupload");
    expect(a.changes).toEqual([
      { field: "state", before: "submitted", after: "reupload_requested", class: "public" },
      { field: "academy_reason", after: "Send every page", class: "internal" },
    ]);
    const approve = decisionAudit(row, "approve", { from: "submitted", to: "approved" }, null);
    expect(approve.changes).toHaveLength(1);
  });
});
