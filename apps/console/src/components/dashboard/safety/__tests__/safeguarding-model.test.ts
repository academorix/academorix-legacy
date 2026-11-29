import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CONSENT_WITHDRAW_COST,
  EVIDENCE_COST,
  caseSubject,
  caseTimelineRows,
  caseTypedName,
  consentInForce,
  consentWord,
  reasonOrNone,
  transitionCost,
  withdrawableKinds,
} from "../safeguarding-model";

describe("transitionCost", () => {
  it("asks for referring and closing, nothing for the other moves", () => {
    assert.equal(transitionCost("referred"), "people");
    assert.equal(transitionCost("closed"), "people");
    assert.equal(transitionCost("investigating"), "reversible");
    assert.equal(transitionCost("triage"), "reversible");
  });
  it("treats evidence as irreversible and a withdrawal as reaching people", () => {
    assert.equal(EVIDENCE_COST, "irreversible");
    assert.equal(CONSENT_WITHDRAW_COST, "people");
  });
});

describe("caseSubject", () => {
  it("never fills in a name the server did not return", () => {
    assert.equal(caseSubject({ athleteName: "" }), null);
    assert.equal(caseSubject({ athleteName: "   " }), null);
    assert.equal(caseSubject({}), null);
    assert.equal(caseSubject({ athleteName: " Adam " }), "Adam");
  });
  it("types the reference, not a child's name", () => {
    assert.equal(caseTypedName({ reference: "SG-0042" }), "SG-0042");
  });
});

describe("caseTimelineRows", () => {
  it("marks a status move as a change and a plain note as a note", () => {
    const rows = caseTimelineRows([
      { at: "2026-11-01T10:00:00Z", by: "u1", byName: "A", text: "x", status: null },
      { at: "2026-11-01T10:00:00Z", by: "u2", byName: "B", text: "y", status: "closed" },
    ]);
    assert.deepEqual(
      rows.map((r) => r.kind),
      ["notes", "changes"],
    );
    assert.notEqual(rows[0]!.id, rows[1]!.id);
  });
});

describe("consentWord", () => {
  it("reads opt-in: no decision is not given", () => {
    assert.equal(consentWord({ granted: true, at: "2026-01-01T00:00:00Z" }), "granted");
    assert.equal(consentWord({ granted: false, at: "2026-01-01T00:00:00Z" }), "withdrawn");
    assert.equal(consentWord({ granted: false, at: null }), "notGiven");
  });
  it("shows a yes to an older wording as ask again, not granted (ACA-2158)", () => {
    const s = { granted: true, at: "2026-01-01T00:00:00Z", askAgain: true };
    assert.equal(consentWord(s), "askAgain");
    assert.equal(consentInForce(s), false);
    assert.equal(consentInForce({ granted: true, askAgain: false }), true);
    assert.equal(consentInForce({ granted: false }), false);
  });
  it("lists only granted purposes as withdrawable", () => {
    const current = { a: { granted: true }, b: { granted: false }, c: { granted: true } };
    assert.deepEqual(withdrawableKinds(current, ["a", "b", "c"]), ["a", "c"]);
  });
});

describe("reasonOrNone", () => {
  it("returns null for an empty reason", () => {
    assert.equal(reasonOrNone("  "), null);
    assert.equal(reasonOrNone(undefined), null);
    assert.equal(reasonOrNone(" welfare check "), "welfare check");
  });
});
