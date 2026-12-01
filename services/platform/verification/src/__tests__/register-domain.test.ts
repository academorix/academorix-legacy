import { REVIEW_KEYS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { REQUIREMENT_STATES } from "../modules/verification/functions/requirement-domain.function";
import {
  isDocumentKind,
  isEmptyLegacyItem,
  isOwedItem,
  isRegisterKind,
  isSystemKind,
  keepsFullReference,
  kybRequirementState,
  migratedRowWins,
  planAdoption,
  planHistory,
  reconcileRegister,
  REGISTER_DEFAULT_REQUESTER,
  REGISTER_KINDS,
  registerRequesterOf,
  registerStatusOf,
  stateOfItemStatus,
  type LegacyItem,
  type LegacyReview,
  type RegisterRowFacts,
} from "../modules/verification/actions/register-domain";

/*
 * The one requirements register's pure rules (ACA-2586): what each state is called in the Requirements
 * centre, how the KYB case and ACA-2165's items map into the register, and the before / after count test
 * (no requirement lost, nothing counted twice).
 */

const T1 = "ten_one";
const T2 = "ten_two";
const T3 = "ten_three";

const item = (over: Partial<LegacyItem> & Pick<LegacyItem, "id" | "key">): LegacyItem => ({
  status: "in_review",
  fileIds: ["fil_a"],
  numberLast4: null,
  text: null,
  submittedBy: "usr_member",
  submittedAt: "2026-11-20T10:00:00.000Z",
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  attempt: 1,
  updatedAt: "2026-11-20T10:00:00.000Z",
  reviews: [],
  ...over,
});

const review = (
  over: Partial<LegacyReview> & Pick<LegacyReview, "id" | "action" | "at">,
): LegacyReview => ({
  attempt: 1,
  actorUserId: "usr_member",
  reason: null,
  ...over,
});

describe("kinds and requesters", () => {
  it("every kind has a usual requester, and the review keys sit at the one the shared rule names", () => {
    for (const k of REGISTER_KINDS) expect(REGISTER_DEFAULT_REQUESTER[k]).toBeDefined();
    for (const k of REVIEW_KEYS) expect(isOwedItem(k, REGISTER_DEFAULT_REQUESTER[k])).toBe(true);
  });

  it("the four ACA-2444 kinds are the document kinds; the others are not", () => {
    for (const k of ["trade_licence", "proof_of_address", "background_check", "sms_sender_letter"])
      expect(isDocumentKind(k)).toBe(true);
    for (const k of ["owner_identity", "sms_sender_name", "business_verification"])
      expect(isDocumentKind(k)).toBe(false);
    expect(isRegisterKind("business_verification")).toBe(true);
    expect(isRegisterKind("passport")).toBe(false);
  });

  it("a document someone else asked for is not the item the academy owes", () => {
    expect(isOwedItem("trade_licence", "academorix")).toBe(true);
    expect(isOwedItem("trade_licence", "stripe")).toBe(false);
    expect(isOwedItem("proof_of_address", "stripe")).toBe(false);
    expect(isOwedItem("business_verification", "academorix")).toBe(false);
  });

  it("the KYB row follows its case: no Ops queue of its own", () => {
    expect(isSystemKind("business_verification")).toBe(true);
    expect(isSystemKind("trade_licence")).toBe(false);
  });

  it("a requester named by the sender wins; an unknown one falls back to the kind's usual", () => {
    expect(registerRequesterOf("trade_licence", "stripe")).toBe("stripe");
    expect(registerRequesterOf("trade_licence", "someone")).toBe("academorix");
    expect(registerRequesterOf("sms_sender_name", null)).toBe("telecom_regulator");
  });

  it("a licence number is kept in full (revealed only with a reason); an identity number only as its last four", () => {
    expect(keepsFullReference("trade_licence")).toBe(true);
    expect(keepsFullReference("owner_identity")).toBe(false);
    expect(keepsFullReference("coach_identity")).toBe(false);
  });
});

describe("the words the Requirements centre uses", () => {
  it("names every register state, and escalation is internal", () => {
    expect(REQUIREMENT_STATES.map(registerStatusOf)).toEqual([
      "todo",
      "in_review",
      "changes_requested",
      "done",
      "rejected",
      "in_review",
    ]);
  });

  it("an item status becomes a state; to do is the absence of a row", () => {
    expect(stateOfItemStatus("todo")).toBeNull();
    expect(stateOfItemStatus("in_review")).toBe("submitted");
    expect(stateOfItemStatus("changes_requested")).toBe("reupload_requested");
    expect(stateOfItemStatus("rejected")).toBe("rejected");
    expect(stateOfItemStatus("done")).toBe("approved");
  });

  it("the KYB case maps to a state: verified is approved, a closed failure is rejected, a check in flight waits", () => {
    expect(kybRequirementState("verified")).toBe("approved");
    for (const s of ["rejected", "expired", "cancelled"])
      expect(kybRequirementState(s)).toBe("rejected");
    for (const s of ["submitted", "needs_review"]) expect(kybRequirementState(s)).toBe("submitted");
    for (const s of ["not_started", "session_created", "in_progress", "provider_error", null])
      expect(kybRequirementState(s)).toBe("asked");
  });

  it("only an approved KYB case opens the Pay gate", () => {
    const gate = (s: string) => registerStatusOf(kybRequirementState(s)) === "done";
    expect(gate("verified")).toBe(true);
    for (const s of ["needs_review", "rejected", "in_progress", "not_started", "expired"])
      expect(gate(s)).toBe(false);
  });
});

describe("handing an ACA-2165 item to the register", () => {
  it("an item nobody ever sent is the absence of a row: skipped, not a requirement", () => {
    const empty = item({
      id: "rqi_empty",
      key: "sms_sender_name",
      status: "todo",
      fileIds: [],
      attempt: 0,
      submittedBy: null,
      submittedAt: null,
    });
    expect(isEmptyLegacyItem(empty)).toBe(true);
    expect(planAdoption(empty)).toEqual({ skip: "empty" });
  });

  it("a key the register does not know is refused, never guessed", () => {
    expect(planAdoption(item({ id: "rqi_x", key: "passport" }))).toEqual({ refuse: "unknown_key" });
  });

  it("an item in review becomes a submitted row at its usual requester, keeping its documents' owner id", () => {
    const plan = planAdoption(
      item({ id: "rqi_lic", key: "trade_licence", fileIds: ["fil_a", "fil_b"] }),
    );
    if (!("adopt" in plan)) throw new Error("expected a row");
    expect(plan.adopt).toMatchObject({
      legacyId: "rqi_lic",
      kind: "trade_licence",
      requester: "academorix",
      state: "submitted",
      fileIds: ["fil_a", "fil_b"],
      attempt: 1,
    });
  });

  it("the SMS sender name keeps its own requester, and an identity keeps its last four", () => {
    const sms = planAdoption(item({ id: "rqi_s", key: "sms_sender_name", text: "Oryx" }));
    const id = planAdoption(item({ id: "rqi_i", key: "owner_identity", numberLast4: "1234" }));
    if (!("adopt" in sms) || !("adopt" in id)) throw new Error("expected rows");
    expect(sms.adopt).toMatchObject({ requester: "telecom_regulator", text: "Oryx" });
    expect(id.adopt).toMatchObject({ requester: "academorix", numberLast4: "1234" });
  });

  it("the reviewer's words stay with an item the academy must send again, and go from an approved one", () => {
    const again = planAdoption(
      item({
        id: "rqi_a",
        key: "trade_licence",
        status: "changes_requested",
        decisionReason: "Send every page",
      }),
    );
    const done = planAdoption(
      item({ id: "rqi_d", key: "trade_licence", status: "done", decisionReason: "old words" }),
    );
    if (!("adopt" in again) || !("adopt" in done)) throw new Error("expected rows");
    expect(again.adopt).toMatchObject({
      state: "reupload_requested",
      academyReason: "Send every page",
    });
    expect(done.adopt).toMatchObject({ state: "approved", academyReason: null });
  });

  it("an item reset to to-do after an erased submitter stays open for the academy: asked", () => {
    const reset = planAdoption(
      item({
        id: "rqi_r",
        key: "owner_identity",
        status: "todo",
        fileIds: [],
        submittedBy: null,
        attempt: 2,
        reviews: [review({ id: "rqw_1", action: "submitted", at: "2026-11-20T10:00:00.000Z" })],
      }),
    );
    if (!("adopt" in reset)) throw new Error("expected a row");
    expect(reset.adopt.state).toBe("asked");
    expect(reset.adopt.sentBy).toBeNull();
  });
});

describe("a legacy trail becomes the register's history", () => {
  const trail: LegacyReview[] = [
    review({
      id: "rqw_3",
      action: "approve",
      at: "2026-11-22T10:00:00.000Z",
      actorUserId: "usr_ops",
      attempt: 2,
    }),
    review({ id: "rqw_1", action: "submitted", at: "2026-11-20T10:00:00.000Z" }),
    review({
      id: "rqw_2",
      action: "ask_again",
      at: "2026-11-21T10:00:00.000Z",
      actorUserId: "usr_ops",
      reason: "Send every page",
    }),
    review({ id: "rqw_2b", action: "submitted", at: "2026-11-21T12:00:00.000Z", attempt: 2 }),
  ];

  it("is oldest first and each entry says what state it left behind", () => {
    const h = planHistory(trail);
    expect(h.map((e) => [e.legacyId, e.action, e.stateBefore, e.stateAfter])).toEqual([
      ["rqw_1", "submit", null, "submitted"],
      ["rqw_2", "request_reupload", "submitted", "reupload_requested"],
      ["rqw_2b", "submit", "reupload_requested", "submitted"],
      ["rqw_3", "approve", "submitted", "approved"],
    ]);
  });

  it("an academy's submission and a reviewer's decision keep their own kind; only a decision with a reason carries it", () => {
    const h = planHistory(trail);
    expect(h.map((e) => e.actorKind)).toEqual(["academy", "reviewer", "academy", "reviewer"]);
    expect(h.find((e) => e.action === "request_reupload")?.academyReason).toBe("Send every page");
    expect(h.find((e) => e.action === "approve")?.academyReason).toBeNull();
    expect(h.find((e) => e.action === "submit")?.academyReason).toBeNull();
  });

  it("carries the legacy id of every entry, so a replay counts each once", () => {
    expect(
      planHistory(trail)
        .map((e) => e.legacyId)
        .sort(),
    ).toEqual(["rqw_1", "rqw_2", "rqw_2b", "rqw_3"]);
  });
});

describe("two rows of one identity after the move", () => {
  it("the later one is current; a tie goes to the migrated row", () => {
    expect(migratedRowWins("2026-11-25T00:00:00.000Z", "2026-11-24T00:00:00.000Z")).toBe(true);
    expect(migratedRowWins("2026-11-23T00:00:00.000Z", "2026-11-24T00:00:00.000Z")).toBe(false);
    expect(migratedRowWins("2026-11-24T00:00:00.000Z", "2026-11-24T00:00:00.000Z")).toBe(true);
  });
});

describe("the before / after count test", () => {
  // Before: three registers.
  const tenancyItems = [
    { ...item({ id: "rqi_1", key: "trade_licence", status: "done" }), tenantId: T1 },
    { ...item({ id: "rqi_2", key: "owner_identity", numberLast4: "4321" }), tenantId: T1 },
    {
      ...item({
        id: "rqi_3",
        key: "sms_sender_name",
        status: "todo",
        fileIds: [],
        attempt: 0,
        submittedBy: null,
        submittedAt: null,
      }),
      tenantId: T1,
    },
    { ...item({ id: "rqi_4", key: "coach_identity", status: "changes_requested" }), tenantId: T2 },
  ];
  const documents = [
    // The same trade licence ACA-2444 held for the academy the tenancy item belongs to.
    {
      id: "vrq_lic",
      tenantId: T1,
      kind: "trade_licence" as const,
      requester: "academorix" as const,
    },
    {
      id: "vrq_poa",
      tenantId: T1,
      kind: "proof_of_address" as const,
      requester: "stripe" as const,
    },
    { id: "vrq_bg", tenantId: T3, kind: "background_check" as const, requester: "safety" as const },
  ];
  const kybCases = [
    { caseId: "vcs_1", tenantId: T1 },
    { caseId: "vcs_2", tenantId: T2 },
  ];

  const row = (
    over: Partial<RegisterRowFacts> & Pick<RegisterRowFacts, "id" | "tenantId" | "kind">,
  ): RegisterRowFacts => ({
    requester: "academorix",
    isCurrent: true,
    legacySource: null,
    legacyId: null,
    ...over,
  });

  // After: what the register holds once everything moved (the two trade licences of T1 are one identity).
  const after: RegisterRowFacts[] = [
    row({ id: "vrq_lic", tenantId: T1, kind: "trade_licence", isCurrent: false }),
    row({ id: "vrq_poa", tenantId: T1, kind: "proof_of_address", requester: "stripe" }),
    row({ id: "vrq_bg", tenantId: T3, kind: "background_check", requester: "safety" }),
    row({
      id: "m1",
      tenantId: T1,
      kind: "trade_licence",
      legacySource: "tenancy_item",
      legacyId: "rqi_1",
    }),
    row({
      id: "m2",
      tenantId: T1,
      kind: "owner_identity",
      legacySource: "tenancy_item",
      legacyId: "rqi_2",
    }),
    row({
      id: "m4",
      tenantId: T2,
      kind: "coach_identity",
      legacySource: "tenancy_item",
      legacyId: "rqi_4",
    }),
    row({
      id: "k1",
      tenantId: T1,
      kind: "business_verification",
      legacySource: "kyb",
      legacyId: "vcs_1",
    }),
    row({
      id: "k2",
      tenantId: T2,
      kind: "business_verification",
      legacySource: "kyb",
      legacyId: "vcs_2",
    }),
  ];
  const legacy = { tenancyItems, documents, kybCases };

  it("is balanced: every legacy row is in the register once, the empty one skipped, one current row per identity", () => {
    const r = reconcileRegister(legacy, after);
    expect(r.before).toEqual({ tenancyItems: 4, documents: 3, kybCases: 2, rows: 9 });
    expect(r.after).toEqual({ rows: 8, current: 7, skippedEmpty: 1 });
    expect(r.lost).toEqual([]);
    expect(r.unexpected).toEqual([]);
    expect(r.doubleCounted).toEqual([]);
    expect(r.currentMatchesIdentities).toBe(true);
    expect(r.balanced).toBe(true);
  });

  it("finds a requirement that was lost", () => {
    const r = reconcileRegister(
      legacy,
      after.filter((x) => x.id !== "m2"),
    );
    expect(r.lost).toEqual(["tenancy_item:rqi_2"]);
    expect(r.balanced).toBe(false);
  });

  it("finds a document row that went missing, and a KYB case that was not mirrored", () => {
    const r = reconcileRegister(
      legacy,
      after.filter((x) => x.id !== "vrq_bg" && x.id !== "k2"),
    );
    expect(r.lost.sort()).toEqual(["document:vrq_bg", "kyb:vcs_2"]);
    expect(r.balanced).toBe(false);
  });

  it("finds an identity counted twice: two current rows of one (academy, kind, requester)", () => {
    const twice = after.map((x) => (x.id === "vrq_lic" ? { ...x, isCurrent: true } : x));
    const r = reconcileRegister(legacy, twice);
    expect(r.doubleCounted).toEqual([`${T1}|trade_licence|academorix`]);
    expect(r.balanced).toBe(false);
  });

  it("finds a row that came from nowhere", () => {
    const r = reconcileRegister(legacy, [
      ...after,
      row({
        id: "ghost",
        tenantId: T3,
        kind: "owner_identity",
        legacySource: "tenancy_item",
        legacyId: "rqi_ghost",
      }),
    ]);
    expect(r.unexpected).toEqual(["tenancy_item:rqi_ghost"]);
    expect(r.balanced).toBe(false);
  });

  it("running the move again changes nothing: the same rows balance the same way", () => {
    expect(reconcileRegister(legacy, after)).toEqual(reconcileRegister(legacy, [...after]));
  });
});
