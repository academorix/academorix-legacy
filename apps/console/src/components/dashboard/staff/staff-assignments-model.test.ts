import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  inboxDecisions,
  openStaffTransfer,
  staffDecisionCost,
  staffRequestCost,
  transferDecisions,
  transferSentence,
} from "./staff-assignments-model";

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
