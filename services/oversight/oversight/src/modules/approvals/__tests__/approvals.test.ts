import { describe, expect, it } from "vitest";

// The contract package's own pure rules (no import path services use, so by file: both sides must agree).
import * as pkg from "../../../../../../../packages/oversight/api/src/core/approval-engine/engine";
import { holdsAPerson as pkgHoldsAPerson } from "../../../../../../../packages/oversight/api/src/core/privacy/person-in-text";
import { OFFICIAL_ROLES } from "../../audit/functions/audit";
import {
  BUILT_IN_CHAINS,
  EXPIRES_AFTER_DAYS,
  approvalPageSize,
  approversOf,
  buildSteps,
  currentIndex,
  decisionRefusal,
  decodeApprovalCursor,
  effectiveState,
  encodeApprovalCursor,
  expiresAtMsOf,
  fillsStep,
  mayApply,
  mayDecide,
  reasonProblem,
  ruleFor,
  rulesOf,
  transition,
  withdrawRefusal,
  type EngineApproval,
} from "../functions/approvals";
import {
  canDecide,
  canSee,
  countsOf,
  ruleWire,
  stateOf,
  viewOf,
  type ApprovalCaller,
} from "../functions/approvals-view";
import { holdsAPerson } from "../functions/text-guard";
import type { ApprovalRecord } from "../services/approvals-store";

/*
 * The approvals engine's pure rules (ACA-1539): the chains and their roles, the state machine (held to the
 * contract package's own over the same cases), the person-in-text screen (held to the package's), what an
 * official sees and may decide, the wire shape and the route table. No database: the engine over the store
 * and the isolation are in approvals-api.test.ts and approvals-isolation.test.ts.
 */

const NOW = Date.parse("2026-12-01T10:00:00Z");
const DAY = 86_400_000;

const approval = (over: Partial<EngineApproval> = {}): EngineApproval => ({
  byId: "usr_asker",
  state: "pending",
  expiresAtMs: NOW + DAY,
  steps: [{ state: "waiting" }, { state: "waiting" }],
  ...over,
});

describe("the state machine: the service's copy equals the package's", () => {
  const cases: { name: string; a: EngineApproval }[] = [
    { name: "two waiting", a: approval() },
    {
      name: "first approved",
      a: approval({ steps: [{ state: "approved", by: "usr_b" }, { state: "waiting" }] }),
    },
    {
      name: "all approved",
      a: approval({ state: "approved", steps: [{ state: "approved", by: "usr_b" }] }),
    },
    {
      name: "declined",
      a: approval({ state: "declined", steps: [{ state: "declined", by: "usr_b" }] }),
    },
    { name: "withdrawn", a: approval({ state: "withdrawn" }) },
    { name: "expired by time", a: approval({ expiresAtMs: NOW - 1 }) },
    { name: "expired stored", a: approval({ state: "expired" }) },
    { name: "applied", a: approval({ state: "approved", application: { state: "applied" } }) },
    {
      name: "named approver",
      a: approval({ steps: [{ state: "waiting", approverId: "usr_named" }] }),
    },
  ];
  const actors = [
    { id: "usr_asker", key: "usr_asker" },
    { id: "usr_b", key: "usr_b" },
    { id: "usr_c", key: "usr_c" },
    { id: "usr_named", key: "usr_named" },
  ];

  it("decides, transitions, applies, withdraws and expires the same way", () => {
    for (const { name, a } of cases) {
      expect(effectiveState(a, NOW), name).toBe(pkg.effectiveState(a, NOW));
      expect(currentIndex(a), name).toBe(pkg.currentIndex(a));
      expect(mayApply(a), name).toBe(pkg.mayApply(a));
      for (const d of ["approve", "decline"] as const)
        expect(transition(a, d), `${name} ${d}`).toEqual(pkg.transition(a, d));
      for (const actor of actors) {
        expect(decisionRefusal(a, actor, NOW), `${name} ${actor.id}`).toBe(
          pkg.decisionRefusal(a, actor, NOW),
        );
        expect(withdrawRefusal(a, actor, NOW), `${name} ${actor.id}`).toBe(
          pkg.withdrawRefusal(a, actor, NOW),
        );
        for (const fills of [true, false])
          for (const reaches of [true, false])
            expect(mayDecide(a, actor, NOW, { fills: () => fills, reaches }), name).toBe(
              pkg.mayDecide(a, actor, NOW, { fills: () => fills, reaches }),
            );
      }
    }
  });

  it("cuts the chain the same way and builds the same steps", () => {
    for (const c of BUILT_IN_CHAINS) {
      expect(approversOf(c.steps, c.differentPeople)).toEqual(
        pkg.approversOf(c.steps, c.differentPeople),
      );
      expect(buildSteps(approversOf(c.steps, c.differentPeople), "usr_named")).toEqual(
        pkg.buildSteps(pkg.approversOf(c.steps, c.differentPeople), "usr_named"),
      );
    }
    expect(expiresAtMsOf(NOW)).toBe(pkg.expiresAtMsOf(NOW));
    expect(EXPIRES_AFTER_DAYS).toBe(pkg.EXPIRES_AFTER_DAYS);
  });

  it("is four eyes: not the asker, never two steps by one official, applied once", () => {
    const a = approval({ steps: [{ state: "approved", by: "usr_b" }, { state: "waiting" }] });
    expect(decisionRefusal(a, { id: "usr_asker", key: "usr_asker" }, NOW)).toBe("same_approver");
    expect(decisionRefusal(a, { id: "usr_b", key: "usr_b" }, NOW)).toBe("same_approver");
    expect(decisionRefusal(a, { id: "usr_c", key: "usr_c" }, NOW)).toBeNull();
    expect(mayApply(approval({ state: "approved" }))).toBe(true);
    expect(mayApply(approval({ state: "approved", application: { state: "not_applied" } }))).toBe(
      false,
    );
    expect(mayApply(approval({ state: "pending" }))).toBe(false);
  });
});

describe("the person-in-text screen: the service's copy equals the package's", () => {
  const texts = [
    "The corrective plan was not met by the agreed date.",
    "Reply due 2026-11-20 under CC-2026-027.",
    "Seasons 2024 2025 and ages 12 13 14 15.",
    "Call 0501234567 about it",
    "mail someone@example.com",
    "born on 12/03/2012",
    "ولد في 12/03/2012",
    "ATH-2026-0001 was there",
    "tel +971 50 123 4567",
    "",
  ];
  it("refuses exactly the same words", () => {
    for (const t of texts) expect({ t, p: holdsAPerson(t) }).toEqual({ t, p: pkgHoldsAPerson(t) });
  });
});

describe("the chains", () => {
  it("governs only when governing is on", () => {
    expect(ruleFor(false, "warning")).toBeNull();
    expect(ruleFor(true, "warning")?.id).toBe("rule_warning");
    expect(rulesOf(false).every((r) => !r.governed)).toBe(true);
    expect(rulesOf(true).every((r) => r.governed)).toBe(true);
  });

  it("has a rule for the actions the contract's built-in chains govern", () => {
    const governs = rulesOf(true).map((r) => r.action.governs);
    expect(governs.sort()).toEqual(["fine", "measure", "publish_pack", "suspension", "warning"]);
    expect(ruleFor(true, "close_case")).toBeNull();
    expect(ruleFor(true, "notice")).toBeNull();
  });

  it("never lets the proposer decide, and needs the stated number of different people", () => {
    for (const r of rulesOf(true)) {
      expect(r.approvers.length, r.id).toBe(r.differentPeople - 1);
      expect(r.approvers.length, r.id).toBeGreaterThan(0);
    }
    expect(ruleFor(true, "fine")?.approvers).toEqual(["chairman", "second_approver"]);
    expect(ruleFor(true, "publish_pack")?.approvers).toEqual(["head_of_licensing", "chairman"]);
  });

  it("never counts on a role no official can fill", () => {
    for (const r of rulesOf(true))
      for (const step of r.approvers)
        expect(
          OFFICIAL_ROLES.some((role) => fillsStep(role, step)),
          `${r.id} ${step}`,
        ).toBe(true);
    // The extra roles are not on the principal: nobody fills them yet.
    expect(OFFICIAL_ROLES.some((role) => fillsStep(role, "reviewer"))).toBe(false);
    expect(OFFICIAL_ROLES.some((role) => fillsStep(role, "approver"))).toBe(false);
  });

  it("fills steps by role, the appeals committee and the second approver", () => {
    expect(fillsStep("chairman", "chairman")).toBe(true);
    expect(fillsStep("inspector", "chairman")).toBe(false);
    expect(fillsStep("analyst", "appeals_committee")).toBe(true);
    expect(fillsStep("call_centre", "appeals_committee")).toBe(false);
    expect(fillsStep("head_of_licensing", "second_approver")).toBe(true);
    expect(fillsStep("inspector", "second_approver")).toBe(false);
  });

  it("serves the rules on the wire without a name", () => {
    const rule = ruleWire(ruleFor(true, "suspension")!);
    expect(rule).toEqual({
      id: "rule_suspension",
      action: { kind: "issue_case_step", step: "measure", governs: "suspension" },
      source: { kind: "built_in", chain: "suspension" },
      proposer: "head_of_licensing",
      approvers: ["appeals_committee", "chairman"],
      differentPeople: 3,
      governed: true,
    });
  });
});

describe("the words", () => {
  it("asks 20 to 500 characters to decline and up to 500 otherwise", () => {
    expect(reasonProblem("", "approve")).toBeNull();
    expect(reasonProblem("x".repeat(500), "approve")).toBeNull();
    expect(reasonProblem("x".repeat(501), "approve")).not.toBeNull();
    expect(reasonProblem("too short", "decline")).not.toBeNull();
    expect(reasonProblem("x".repeat(20), "decline")).toBeNull();
    expect(reasonProblem("", "withdraw")).toBeNull();
    expect(reasonProblem("x".repeat(501), "note")).not.toBeNull();
  });
});

describe("the cursor and the page size", () => {
  it("round-trips a sequence number and refuses anything that is not ours", () => {
    for (const n of [1, 25, 123456]) expect(decodeApprovalCursor(encodeApprovalCursor(n))).toBe(n);
    for (const bad of [
      "",
      "x",
      "apr:1",
      Buffer.from("apr:0").toString("base64url"),
      "a".repeat(80),
      "%%%",
    ])
      expect(decodeApprovalCursor(bad), bad).toBeNull();
  });
  it("takes 1 to 100, 25 by default", () => {
    expect(approvalPageSize(undefined)).toBe(25);
    expect(approvalPageSize(1)).toBe(1);
    expect(approvalPageSize(100)).toBe(100);
    for (const bad of [0, 101, -1, 2.5, Number.NaN])
      expect(approvalPageSize(bad), String(bad)).toBeNull();
  });
});

/* ------------------------------------------------------------------ what an official sees */

const record = (over: Partial<ApprovalRecord> = {}): ApprovalRecord => ({
  id: `apr_${"a".repeat(32)}`,
  seq: 1,
  ruleId: "rule_suspension",
  action: { kind: "issue_case_step", step: "measure", governs: "suspension" },
  subject: { kind: "case", id: "CC-2026-027", academyRef: "ACA-1" },
  method: "issueCaseStep",
  payload: { caseId: "CC-2026-027" },
  byId: "usr_asker",
  byRole: "head_of_licensing",
  at: new Date(NOW - 1000),
  expiresAt: new Date(NOW + 6 * DAY),
  note: null,
  state: "pending",
  closedAt: null,
  application: null,
  withdrawnKey: null,
  revision: 3,
  steps: [
    {
      idx: 0,
      role: "appeals_committee",
      state: "waiting",
      decidedBy: null,
      decidedRole: null,
      decidedAt: null,
      reason: null,
      decidedKey: null,
    },
    {
      idx: 1,
      role: "chairman",
      state: "waiting",
      decidedBy: null,
      decidedRole: null,
      decidedAt: null,
      reason: null,
      decidedKey: null,
    },
  ],
  ...over,
});

const as = (role: string, userId = `usr_${role}`): ApprovalCaller => ({ userId, role });

describe("who sees and who decides", () => {
  it("lets the asker and the chain's roles see it, in reach", () => {
    const a = record();
    expect(canSee(as("head_of_licensing", "usr_asker"), a, true)).toBe(true);
    expect(canSee(as("chairman"), a, true)).toBe(true);
    expect(canSee(as("inspector"), a, true)).toBe(true); // fills the appeals committee
    // Not in the case section: an analyst has `standards`, not `cases`.
    expect(canSee(as("analyst"), a, true)).toBe(false);
    expect(canSee(as("safeguarding_lead"), a, true)).toBe(false);
    expect(canSee(as("call_centre"), a, true)).toBe(false);
  });

  it("hides an approval about an academy outside the caller's reach, except from the asker", () => {
    const a = record();
    expect(canSee(as("chairman"), a, false)).toBe(false);
    expect(canSee(as("head_of_licensing"), a, false)).toBe(false);
    expect(canSee(as("head_of_licensing", "usr_asker"), a, false)).toBe(true);
  });

  it("lets viewAccess see a standard's approval and an analyst too, but not a case's", () => {
    const standard = record({ subject: { kind: "standard", id: "std_1", academyRef: null } });
    expect(canSee(as("analyst"), standard, true)).toBe(true);
    expect(canSee(as("head_of_licensing"), standard, true)).toBe(true);
    expect(canSee(as("inspector"), standard, true)).toBe(false);
  });

  it("lets only the current step's role decide, never the asker", () => {
    const a = record();
    expect(canDecide(as("inspector"), a, NOW, true)).toBe(true);
    expect(canDecide(as("chairman"), a, NOW, true)).toBe(false); // the second step waits
    expect(canDecide(as("head_of_licensing", "usr_asker"), a, NOW, true)).toBe(false);
    expect(canDecide(as("inspector"), a, NOW, false)).toBe(false);
    const second = record({
      steps: [
        {
          ...record().steps[0]!,
          state: "approved",
          decidedBy: "usr_i1",
          decidedRole: "inspector",
          decidedAt: new Date(NOW),
          decidedKey: "k".repeat(64),
        },
        record().steps[1]!,
      ],
    });
    expect(canDecide(as("chairman"), second, NOW, true)).toBe(true);
    expect(canDecide(as("inspector", "usr_i1"), second, NOW, true)).toBe(false);
    expect(canDecide(as("inspector", "usr_i2"), second, NOW, true)).toBe(false); // not the chairman's step
    expect(canDecide(as("chairman"), record({ state: "declined" }), NOW, true)).toBe(false);
    expect(canDecide(as("inspector"), record({ expiresAt: new Date(NOW - 1) }), NOW, true)).toBe(
      false,
    );
  });

  it("works the state out from the clock, whatever was stored", () => {
    expect(stateOf(record(), NOW)).toBe("pending");
    expect(stateOf(record({ expiresAt: new Date(NOW - 1) }), NOW)).toBe("expired");
    expect(stateOf(record({ state: "approved" }), NOW + 10 * DAY)).toBe("approved");
  });
});

describe("the wire shape", () => {
  it("holds ids and codes: no name, no payload, no key hash", () => {
    const a = record({
      note: "Corrective plan not met",
      steps: [
        {
          ...record().steps[0]!,
          state: "approved",
          decidedBy: "usr_i1",
          decidedRole: "inspector",
          decidedAt: new Date(NOW),
          reason: "Plan reviewed in full",
          decidedKey: "k".repeat(64),
        },
        record().steps[1]!,
      ],
    });
    const v = viewOf(as("chairman"), a, NOW, true);
    expect(v.approvalId).toBe(a.id);
    expect(v.subject).toEqual({ kind: "case", id: "CC-2026-027", academyRef: "ACA-1" });
    expect(v.summary).toEqual({ key: "suspension", params: { id: "CC-2026-027" } });
    expect(v.requestedBy).toEqual({ officialId: "usr_asker", role: "head_of_licensing" });
    expect(v.steps.map((s) => [s.index, s.state, s.current])).toEqual([
      [0, "approved", false],
      [1, "waiting", true],
    ]);
    expect(v.steps[0]?.decidedBy).toEqual({ officialId: "usr_i1", role: "inspector" });
    expect(v.revision).toBe("3");
    expect(v.can).toEqual({ decide: true, withdraw: false });
    const json = JSON.stringify(v);
    expect(json).not.toContain("payload");
    expect(json).not.toContain("k".repeat(64));
    expect(json).not.toContain("decidedKey");
    expect(json).not.toContain('"name"');
  });

  it("lets only the asker withdraw, only while pending, and closes an expired one at its end", () => {
    const a = record();
    expect(viewOf(as("head_of_licensing", "usr_asker"), a, NOW, true).can.withdraw).toBe(true);
    expect(viewOf(as("chairman"), a, NOW, true).can.withdraw).toBe(false);
    const expired = viewOf(
      as("head_of_licensing", "usr_asker"),
      record({ expiresAt: new Date(NOW - 1) }),
      NOW,
      true,
    );
    expect(expired.state).toBe("expired");
    expect(expired.can).toEqual({ decide: false, withdraw: false });
    expect(expired.closedAt).toBe(new Date(NOW - 1).toISOString());
  });

  it("says what became of an approved action", () => {
    const applied = record({
      state: "approved",
      closedAt: new Date(NOW),
      application: { state: "applied", at: new Date(NOW), reason: null },
    });
    expect(viewOf(as("chairman"), applied, NOW, true).application).toEqual({
      state: "applied",
      at: new Date(NOW).toISOString(),
    });
    const not = record({
      state: "approved",
      closedAt: new Date(NOW),
      application: { state: "not_applied", at: new Date(NOW), reason: "step_not_allowed" },
    });
    expect(viewOf(as("chairman"), not, NOW, true).application?.reason).toBe("step_not_allowed");
  });

  it("counts the tabs over what the caller sees", () => {
    const visible = [
      { a: record({ id: `apr_${"1".repeat(32)}` }), reach: true },
      { a: record({ id: `apr_${"2".repeat(32)}`, state: "approved" }), reach: true },
      { a: record({ id: `apr_${"3".repeat(32)}`, byId: "usr_inspector" }), reach: true },
    ];
    const counts = countsOf(
      as("inspector"),
      visible,
      visible.map((v) => v.a),
      NOW,
    );
    expect(counts.mine).toBe(1); // the first: its current step is the appeals committee
    expect(counts.requested).toBe(1);
    expect(counts.pending).toBe(0); // an inspector does not hold viewAccess
    expect(counts.states).toEqual({
      pending: 2,
      approved: 1,
      declined: 0,
      withdrawn: 0,
      expired: 0,
    });
    expect(
      countsOf(
        as("chairman"),
        visible,
        visible.map((v) => v.a),
        NOW,
      ).pending,
    ).toBe(2);
  });
});
