import { describe, expect, it } from "vitest";

import {
  accountRefusal,
  addressesAfter,
  aliasExpiry,
  assistedAskVerdict,
  assistedDecisionVerdict,
  assistedDueAt,
  closedAddress,
  combinedPersonas,
  combinedStatus,
  credentialPlan,
  differentNationalIdentities,
  keepEmailOf,
  MERGE_ALIAS_DAYS,
  mergeDue,
  mergeEligibility,
  mergeStatusNow,
  OPERATOR_SEAT_NOT_CARRIED,
  ownCancelVerdict,
  proofVerdict,
  type MergeAccountFacts,
  type ProofFacts,
} from "../actions/account-merge-rule";

/*
 * ACA-2777: duplicate accounts, link and merge, as pure rules. Every refusal of the issue, the proof
 * of B, the primary address, what moves, and the two operators of an assisted merge.
 */

const ok: MergeAccountFacts = {
  exists: true,
  verified: true,
  erased: false,
  merged: false,
  deletionRequested: false,
  operator: false,
  authority: false,
  recoveryOpen: false,
  ssoOwned: false,
  nationalIds: [],
  openMerge: false,
};
const A = (over: Partial<MergeAccountFacts> = {}) => ({ ...ok, id: "usr_a", ...over });
const B = (over: Partial<MergeAccountFacts> = {}) => ({ ...ok, id: "usr_b", ...over });

describe("mergeEligibility", () => {
  it("two ordinary verified accounts merge", () => {
    expect(mergeEligibility(A(), B())).toEqual({ ok: true });
  });

  it("refuses one account merged with itself", () => {
    expect(mergeEligibility(A(), A())).toEqual({ ok: false, refusal: "same_account" });
  });

  it.each([
    ["closed", { erased: true }],
    ["closed", { merged: true }],
    ["closed", { exists: false }],
    ["deletion", { deletionRequested: true }],
    ["operator", { operator: true }],
    ["operator", { operator: "unknown" as const }],
    ["operator", { authority: true }],
    ["sso", { ssoOwned: true }],
    ["recovery", { recoveryOpen: true }],
    ["unverified", { verified: false }],
    ["busy", { openMerge: true }],
  ] as const)("refuses %s on either side", (refusal, over) => {
    expect(mergeEligibility(A(over), B())).toEqual({ ok: false, refusal });
    expect(mergeEligibility(A(), B(over))).toEqual({ ok: false, refusal });
  });

  it("refuses two different verified national identities", () => {
    expect(mergeEligibility(A({ nationalIds: ["u1"] }), B({ nationalIds: ["u2"] }))).toEqual({
      ok: false,
      refusal: "national_identity",
    });
  });

  it("one national identity, or the same one, does not stop it", () => {
    expect(mergeEligibility(A({ nationalIds: ["u1"] }), B())).toEqual({ ok: true });
    expect(mergeEligibility(A(), B({ nationalIds: ["u1"] }))).toEqual({ ok: true });
    expect(differentNationalIdentities(["u1"], ["u1", "u3"])).toBe(false);
  });

  it("says the first refusal in order: closed before operator before sso", () => {
    expect(mergeEligibility(A({ operator: true }), B({ erased: true }))).toEqual({
      ok: false,
      refusal: "closed",
    });
    expect(mergeEligibility(A({ ssoOwned: true }), B({ operator: true }))).toEqual({
      ok: false,
      refusal: "operator",
    });
    expect(accountRefusal(ok)).toBeNull();
  });
});

describe("proofVerdict", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  const proof = (over: Partial<ProofFacts> = {}): ProofFacts => ({
    method: "session_cookie",
    sessionId: "ses_1",
    actingFor: false,
    readOnly: false,
    purpose: false,
    sessionCreatedAt: now - 60_000,
    enrolled: false,
    secondFactor: null,
    now,
    ...over,
  });

  it("a fresh own sign-in of B without a second step proves B", () => {
    expect(proofVerdict(proof())).toEqual({ ok: true });
  });

  it("refuses a key, a support session, a narrowed token and no session", () => {
    for (const over of [
      { method: "api_key" },
      { actingFor: true },
      { readOnly: true },
      { purpose: true },
      { sessionId: null },
    ])
      expect(proofVerdict(proof(over))).toEqual({ ok: false, refusal: "not_allowed" });
  });

  it("refuses a sign-in older than ten minutes, or from the future", () => {
    expect(proofVerdict(proof({ sessionCreatedAt: now - 11 * 60_000 }))).toEqual({
      ok: false,
      refusal: "sign_in_again",
    });
    expect(proofVerdict(proof({ sessionCreatedAt: now + 5 * 60_000 }))).toEqual({
      ok: false,
      refusal: "sign_in_again",
    });
    expect(proofVerdict(proof({ sessionCreatedAt: null }))).toEqual({
      ok: false,
      refusal: "sign_in_again",
    });
  });

  it("B's second step is needed when B has one; an emailed code is not it", () => {
    expect(proofVerdict(proof({ enrolled: true }))).toEqual({ ok: false, refusal: "second_step" });
    expect(proofVerdict(proof({ enrolled: true, secondFactor: "email_code" }))).toEqual({
      ok: false,
      refusal: "second_step",
    });
    for (const f of ["totp", "backup_code", "passkey"])
      expect(proofVerdict(proof({ enrolled: true, secondFactor: f }))).toEqual({ ok: true });
  });
});

describe("addresses", () => {
  it("the chosen address stays primary, the other becomes the alias", () => {
    expect(addressesAfter("kept", "a@x.com", "b@x.com")).toEqual({
      primary: "a@x.com",
      alias: "b@x.com",
    });
    expect(addressesAfter("merged", "a@x.com", "b@x.com")).toEqual({
      primary: "b@x.com",
      alias: "a@x.com",
    });
    expect(keepEmailOf("merged")).toBe("merged");
    expect(keepEmailOf("other")).toBeNull();
  });

  it("the closed row gets an address nobody can mail; the alias lasts 90 days", () => {
    expect(closedAddress("usr_b")).toBe("merged+usr_b@invalid.academorix.com");
    const at = new Date("2026-11-30T00:00:00Z");
    expect(aliasExpiry(at).getTime() - at.getTime()).toBe(MERGE_ALIAS_DAYS * 86_400_000);
  });
});

describe("what moves", () => {
  it("B's password and authenticator move only when A has none", () => {
    expect(
      credentialPlan({ password: false, totp: false }, { password: true, totp: true }),
    ).toEqual({ movePassword: true, moveTotp: true });
    expect(credentialPlan({ password: true, totp: true }, { password: true, totp: true })).toEqual({
      movePassword: false,
      moveTotp: false,
    });
  });

  it("a membership keeps a suspension, then active, then pending, then left", () => {
    expect(combinedStatus("active", "suspended")).toBe("suspended");
    expect(combinedStatus("left", "active")).toBe("active");
    expect(combinedStatus("pending", "left")).toBe("pending");
    expect(combinedStatus("active", "pending")).toBe("active");
    expect(combinedStatus("ended", "active")).toBe("ended");
    expect(combinedPersonas(["family", "coach"], ["family", "athlete"])).toEqual([
      "athlete",
      "coach",
      "family",
    ]);
  });
});

describe("states", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  it("an unconfirmed or unapproved merge lapses at its time; a waiting one never does", () => {
    const past = new Date(now - 1);
    expect(mergeStatusNow({ status: "awaiting_proof", expiresAt: past, now })).toBe("lapsed");
    expect(mergeStatusNow({ status: "proved", expiresAt: past, now })).toBe("lapsed");
    expect(mergeStatusNow({ status: "pending_approval", expiresAt: past, now })).toBe("lapsed");
    expect(mergeStatusNow({ status: "waiting", expiresAt: past, now })).toBe("waiting");
  });

  it("an approved merge runs 72 hours after the approval", () => {
    const approved = new Date(now);
    const due = assistedDueAt(approved);
    expect(due.getTime() - now).toBe(72 * 3_600_000);
    expect(mergeDue({ status: "waiting", dueAt: due, now: due.getTime() - 1 })).toBe(false);
    expect(mergeDue({ status: "waiting", dueAt: due, now: due.getTime() })).toBe(true);
    expect(mergeDue({ status: "cancelled", dueAt: due, now: due.getTime() })).toBe(false);
  });
});

describe("the two operators of an assisted merge", () => {
  const ask = (over = {}) => ({
    askerId: "usr_op1",
    keptUserId: "usr_a",
    mergedUserId: "usr_b",
    capabilities: ["support"],
    fresh: true,
    ...over,
  });
  it("an operator holding support with a fresh factor asks", () => {
    expect(assistedAskVerdict(ask())).toEqual({ ok: true });
    expect(assistedAskVerdict(ask({ capabilities: ["roster"] }))).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(assistedAskVerdict(ask({ fresh: false }))).toEqual({
      ok: false,
      refusal: "stale_factor",
    });
    expect(assistedAskVerdict(ask({ askerId: "usr_b" }))).toEqual({ ok: false, refusal: "self" });
    expect(assistedAskVerdict(ask({ mergedUserId: "usr_a" }))).toEqual({
      ok: false,
      refusal: "same_account",
    });
  });

  const decide = (over = {}) => ({
    decision: "approve" as const,
    status: "pending_approval" as const,
    deciderId: "usr_op2",
    requestedBy: "usr_op1",
    keptUserId: "usr_a",
    mergedUserId: "usr_b",
    capabilities: ["support"],
    fresh: true,
    ...over,
  });
  it("only another operator approves or declines, never the asker or an account", () => {
    expect(assistedDecisionVerdict(decide())).toEqual({ ok: true });
    expect(assistedDecisionVerdict(decide({ decision: "decline" }))).toEqual({ ok: true });
    expect(assistedDecisionVerdict(decide({ deciderId: "usr_op1" }))).toEqual({
      ok: false,
      refusal: "single_approver",
    });
    expect(assistedDecisionVerdict(decide({ deciderId: "usr_a" }))).toEqual({
      ok: false,
      refusal: "self",
    });
    expect(assistedDecisionVerdict(decide({ status: "waiting" }))).toEqual({
      ok: false,
      refusal: "not_pending",
    });
  });

  it("the asker or another operator may cancel until it runs", () => {
    expect(
      assistedDecisionVerdict(
        decide({ decision: "cancel", deciderId: "usr_op1", status: "waiting" }),
      ),
    ).toEqual({ ok: true });
    expect(assistedDecisionVerdict(decide({ decision: "cancel", status: "done" }))).toEqual({
      ok: false,
      refusal: "not_pending",
    });
  });

  it("either account, signed in as itself, may cancel until it runs; nobody else", () => {
    const own = { keptUserId: "usr_a", mergedUserId: "usr_b", status: "waiting" as const };
    expect(ownCancelVerdict({ ...own, callerId: "usr_b" })).toEqual({ ok: true });
    expect(ownCancelVerdict({ ...own, callerId: "usr_c" })).toEqual({
      ok: false,
      refusal: "not_found",
    });
    expect(ownCancelVerdict({ ...own, callerId: "usr_a", status: "done" })).toEqual({
      ok: false,
      refusal: "not_pending",
    });
  });
});

describe("what a merge never carries (ACA-3117)", () => {
  it("says the operator seat is not carried over and who restores it", () => {
    expect(OPERATOR_SEAT_NOT_CARRIED).toMatch(/operator seat is never carried over/);
    expect(OPERATOR_SEAT_NOT_CARRIED).toMatch(/roster holder must add the kept account again/);
  });
});
