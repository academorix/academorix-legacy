import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  careerMoves,
  inboxDecisions,
  openStaffTransfer,
  staffDecisionCost,
  staffRequestCost,
  transferDecisions,
  transferSentence,
} from "../staff-assignments-model";

describe("transferSentence", () => {
  it("names the state, both branches and the date", () => {
    const s = transferSentence(
      { status: "approved", fromBranchName: "Marina", toBranchName: "Downtown" },
      "1 Dec",
    );
    assert.equal(s.key, "console.staff.assignments.state.approved");
    assert.deepEqual(s.values, { from: "Marina", to: "Downtown", date: "1 Dec" });
  });
});

describe("transferDecisions", () => {
  it("a requested transfer can be approved, rejected or cancelled", () => {
    assert.deepEqual(transferDecisions("requested"), ["approve", "reject", "cancel"]);
  });
  it("an approved one can only be cancelled; closed ones take nothing", () => {
    assert.deepEqual(transferDecisions("approved"), ["cancel"]);
    for (const s of ["completed", "rejected", "cancelled"] as const)
      assert.deepEqual(transferDecisions(s), []);
  });
});

describe("costs", () => {
  it("approving tells the staff member; rejecting a request does not", () => {
    assert.equal(staffDecisionCost("approve", "requested"), "people");
    assert.equal(staffDecisionCost("reject", "requested"), "reversible");
    assert.equal(staffDecisionCost("cancel", "approved"), "people");
  });
  it("a plain request is reversible, request-and-approve is not", () => {
    assert.equal(staffRequestCost(false), "reversible");
    assert.equal(staffRequestCost(true), "people");
  });
});

describe("openStaffTransfer", () => {
  it("finds the requested or approved one", () => {
    const rows = [{ status: "completed" as const }, { status: "requested" as const }];
    assert.equal(openStaffTransfer(rows), rows[1]);
    assert.equal(openStaffTransfer([{ status: "rejected" as const }]), null);
  });
});

describe("inboxDecisions", () => {
  it("follows the server: approve / reject only with canDecide, cancel only with canCancel", () => {
    const r = { status: "requested" as const };
    assert.deepEqual(inboxDecisions({ ...r, canDecide: true, canCancel: true }), [
      "approve",
      "reject",
      "cancel",
    ]);
    assert.deepEqual(inboxDecisions({ ...r, canDecide: false, canCancel: true }), ["cancel"]);
    assert.deepEqual(inboxDecisions({ status: "approved", canDecide: true, canCancel: false }), []);
  });
});

describe("careerMoves (People 360 timeline, ACA-448)", () => {
  const assignments = [
    {
      id: "sas_2",
      branchName: "Downtown",
      role: "head_coach" as const,
      effectiveFrom: "2026-09-01",
      transferId: "stt_1",
    },
    {
      id: "sas_1",
      branchName: "Marina",
      role: "coach" as const,
      effectiveFrom: "2026-01-10",
      transferId: null,
    },
  ];
  const transfer = (id: string, status: "completed" | "requested" | "rejected") => ({
    id,
    status,
    fromBranchName: "Marina",
    toBranchName: "Downtown",
    role: "head_coach" as const,
    effectiveOn: "2026-09-01",
  });

  it("lists the first assignment and the completed move once each, newest first", () => {
    const out = careerMoves({ assignments, transfers: [transfer("stt_1", "completed")] });
    assert.deepEqual(
      out.map((m) => [m.kind, m.date, m.values]),
      [
        ["transferred", "2026-09-01", { from: "Marina", to: "Downtown", role: "head_coach" }],
        ["assigned", "2026-01-10", { branch: "Marina", role: "coach" }],
      ],
    );
  });

  it("leaves out open and refused transfers", () => {
    const out = careerMoves({
      assignments: [assignments[1]!],
      transfers: [transfer("stt_2", "requested"), transfer("stt_3", "rejected")],
    });
    assert.deepEqual(
      out.map((m) => m.kind),
      ["assigned"],
    );
  });
});
