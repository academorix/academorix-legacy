/**
 * @file dsl-ops-confirm-rules.test.ts
 * @description Unit tests for Academorix Ops confirming a safeguarding-lead change in a one-owner
 * academy (ACA-2885 s2, owner ruling 30 Nov): the rule (`opsConfirmRefusal`), when an Ops
 * confirmation lets the grant go ahead (`usableConfirmation` / `dslGrantCheck` with
 * `opsConfirmers`), which confirmers need a roster read (`opsConfirmerCandidates`), and the operator
 * gate (`opsGateRefusal`: operator, step-up, reason; dsl-ops-gate.ts throws the matching refusal).
 *
 *   allowed for a one-owner academy · refused for a two-owner academy · refused without step-up ·
 *   refused without a reason · the owner can't confirm their own change · tenant B is never affected
 *   (a confirmation only ever counts for its own grantee, giver and path, and an Ops confirmer counts
 *   only in a one-owner academy)
 *
 * Purpose: pin the s2 rules without a database (the Encore suite is dsl-ops-confirm.test.ts).
 * Boundary: imports the pure rules only; never a service, client, database or the Encore runtime.
 * Runtime: vitest.
 * Governing contract: Linear ACA-2885 (s2), ACA-2707 (operator step-up).
 */
import { describe, expect, it } from "vitest";

import {
  dslGrantCheck,
  opsConfirmerCandidates,
  opsConfirmRefusal,
  opsGateRefusal,
  usableConfirmation,
  type ConfirmationFact,
  type NominationFact,
} from "../actions/dsl-nominations-rules";

const NOW = new Date("2026-11-30T12:00:00Z");
const DAY = 86_400_000;
const ROOT = "t_root";

const OWNER = "usr_owner";
const SUBJECT = "usr_subject";
const OPERATOR = "usr_operator";
const OTHER_OWNER = "usr_owner_two";

/** A waiting request: the owner gives the role to someone who asked lately (owner = giver). */
const waiting = (over: Partial<ConfirmationFact> = {}): ConfirmationFact => ({
  id: "dgc_1",
  subject: SUBJECT,
  grantor: OWNER,
  via: "grant",
  nominationId: null,
  status: "requested",
  expiresAt: new Date(NOW.getTime() + 3 * DAY),
  confirmedBy: null,
  ...over,
});

const opsFact = (over: Partial<ConfirmationFact> = {}) => ({
  ...waiting(over),
  requestedBy: OWNER,
});

/** The subject asked someone 10 days ago: the 90-day rule applies to them. */
const recentAsk: NominationFact[] = [
  {
    id: "dsn_1",
    nominatedBy: SUBJECT,
    nomineeUserId: "usr_someone",
    position: "lead",
    grantId: null,
    status: "declined",
    createdAt: new Date(NOW.getTime() - 10 * DAY),
    expiresAt: new Date(NOW.getTime() - 3 * DAY),
    decidedBy: "usr_someone",
    decidedAt: new Date(NOW.getTime() - 9 * DAY),
  },
];

describe("opsConfirmRefusal (ACA-2885 s2)", () => {
  const one = new Set([OWNER]);
  const two = new Set([OWNER, OTHER_OWNER]);
  const none = new Set<string>();

  it("allows an operator in an academy with exactly one owner", () => {
    expect(
      opsConfirmRefusal({
        operator: OPERATOR,
        confirmation: opsFact(),
        owners: one,
        excluded: new Set([OWNER, SUBJECT]),
        now: NOW,
      }),
    ).toBeNull();
  });

  it("refuses with two or more owners (the different-owner rule stays)", () => {
    expect(
      opsConfirmRefusal({
        operator: OPERATOR,
        confirmation: opsFact(),
        owners: two,
        excluded: new Set([OWNER, SUBJECT]),
        now: NOW,
      }),
    ).toBe("not_single_owner");
  });

  it("refuses an academy with no owner in force", () => {
    expect(
      opsConfirmRefusal({
        operator: OPERATOR,
        confirmation: opsFact(),
        owners: none,
        excluded: new Set(),
        now: NOW,
      }),
    ).toBe("not_single_owner");
  });

  it("the owner can't confirm their own change, even as an operator", () => {
    for (const operator of [OWNER, SUBJECT]) {
      expect(
        opsConfirmRefusal({
          operator,
          confirmation: opsFact(),
          owners: one,
          excluded: new Set(),
          now: NOW,
        }),
      ).toBe("in_grant");
    }
    // Whoever was refused (the person accepting) and anyone excluded (whoever asked) too.
    expect(
      opsConfirmRefusal({
        operator: OPERATOR,
        confirmation: { ...opsFact(), requestedBy: OPERATOR },
        owners: one,
        excluded: new Set(),
        now: NOW,
      }),
    ).toBe("in_grant");
    expect(
      opsConfirmRefusal({
        operator: OPERATOR,
        confirmation: opsFact(),
        owners: one,
        excluded: new Set([OPERATOR]),
        now: NOW,
      }),
    ).toBe("in_grant");
  });

  it("refuses a request no longer waiting (confirmed, used or run out)", () => {
    for (const c of [
      opsFact({ status: "confirmed", confirmedBy: OTHER_OWNER }),
      opsFact({ status: "used", confirmedBy: OTHER_OWNER }),
      opsFact({ expiresAt: new Date(NOW.getTime() - 1) }),
    ])
      expect(
        opsConfirmRefusal({
          operator: OPERATOR,
          confirmation: c,
          owners: new Set([OWNER]),
          excluded: new Set(),
          now: NOW,
        }),
      ).toBe("closed");
  });
});

describe("an Ops confirmation lets the grant go ahead only in a one-owner academy", () => {
  const confirmedByOps = waiting({ status: "confirmed", confirmedBy: OPERATOR });
  const base = {
    subject: SUBJECT,
    grantor: OWNER,
    nominator: null,
    via: "grant" as const,
    nominationId: null,
    nominations: recentAsk,
    confirmations: [confirmedByOps],
    ownerGrants: [],
    rootPath: ROOT,
    now: NOW,
  };

  it("one owner, operator on the roster: confirmed", () => {
    expect(
      dslGrantCheck({ ...base, owners: new Set([OWNER]), opsConfirmers: new Set([OPERATOR]) }),
    ).toEqual({ kind: "confirmed", confirmationId: "dgc_1" });
  });

  it("a second owner since: the Ops confirmation no longer counts", () => {
    expect(
      dslGrantCheck({
        ...base,
        owners: new Set([OWNER, OTHER_OWNER]),
        opsConfirmers: new Set([OPERATOR]),
      }),
    ).toEqual({ kind: "confirm_required", waitingId: null });
  });

  it("the operator left the roster (or it can't be read): not counted", () => {
    expect(dslGrantCheck({ ...base, owners: new Set([OWNER]) })).toEqual({
      kind: "confirm_required",
      waitingId: null,
    });
    expect(dslGrantCheck({ ...base, owners: new Set([OWNER]), opsConfirmers: new Set() })).toEqual({
      kind: "confirm_required",
      waitingId: null,
    });
  });

  it("an owner's confirmation still counts as before", () => {
    const byOwner = waiting({ status: "confirmed", confirmedBy: OTHER_OWNER });
    expect(
      usableConfirmation({
        confirmations: [byOwner],
        subject: SUBJECT,
        grantor: OWNER,
        via: "grant",
        nominationId: null,
        owners: new Set([OWNER, OTHER_OWNER]),
        excluded: new Set([OWNER, SUBJECT]),
        now: NOW,
      })?.id,
    ).toBe("dgc_1");
  });

  it("tenant B is never affected: a confirmation counts only for its own grantee, giver and path", () => {
    // Academy B's grant (another grantee, another giver) never finds academy A's confirmation,
    // and an operator counts only where there is exactly one owner.
    expect(
      usableConfirmation({
        confirmations: [confirmedByOps],
        subject: "usr_b_subject",
        grantor: "usr_b_owner",
        via: "grant",
        nominationId: null,
        owners: new Set(["usr_b_owner"]),
        excluded: new Set(),
        opsConfirmers: new Set([OPERATOR]),
        now: NOW,
      }),
    ).toBeNull();
    expect(
      usableConfirmation({
        confirmations: [confirmedByOps],
        subject: SUBJECT,
        grantor: OWNER,
        via: "nomination",
        nominationId: "dsn_b",
        owners: new Set([OWNER]),
        excluded: new Set(),
        opsConfirmers: new Set([OPERATOR]),
        now: NOW,
      }),
    ).toBeNull();
  });
});

describe("opsConfirmerCandidates: when the roster is read", () => {
  it("only for open confirmations by a non-owner in a one-owner academy", () => {
    const list = [
      waiting({ id: "dgc_ops", status: "confirmed", confirmedBy: OPERATOR }),
      waiting({ id: "dgc_owner", status: "confirmed", confirmedBy: OWNER }),
      waiting({ id: "dgc_wait" }),
      waiting({
        id: "dgc_old",
        status: "confirmed",
        confirmedBy: "usr_gone",
        expiresAt: new Date(NOW.getTime() - 1),
      }),
    ];
    expect(opsConfirmerCandidates(list, new Set([OWNER]), NOW)).toEqual([OPERATOR]);
    expect(opsConfirmerCandidates(list, new Set([OWNER, OTHER_OWNER]), NOW)).toEqual([]);
  });
});

describe("opsGateRefusal: operator, step-up, reason (in that order)", () => {
  const REASON = "Owner asked by phone; single-owner academy, ticket 4411.";
  const ok = {
    operator: true,
    underSupport: false,
    freshFactor: true,
    reason: REASON,
    reasonMin: 10,
    reasonMax: 2000,
  };

  it("passes an operator with a fresh second factor and a reason", () => {
    expect(opsGateRefusal(ok)).toBeNull();
    expect(opsGateRefusal({ ...ok, reason: `   ${REASON}   ` })).toBeNull();
  });

  it("refuses without step-up", () => {
    expect(opsGateRefusal({ ...ok, freshFactor: false })).toBe("step_up");
  });

  it("refuses without a reason (or one too short or too long)", () => {
    for (const reason of [undefined, null, "", "   ", "too short", "x".repeat(2001)])
      expect(opsGateRefusal({ ...ok, reason })).toBe("reason");
  });

  it("anyone but an operator in their own session first, before step-up or reason", () => {
    expect(opsGateRefusal({ ...ok, operator: false })).toBe("not_operator");
    expect(opsGateRefusal({ ...ok, operator: false, freshFactor: false, reason: "" })).toBe(
      "not_operator",
    );
    expect(opsGateRefusal({ ...ok, underSupport: true })).toBe("not_operator");
    // Step-up is asked before the reason, so the retry after the confirm dialog is the first time
    // the reason is read.
    expect(opsGateRefusal({ ...ok, freshFactor: false, reason: "" })).toBe("step_up");
  });
});
