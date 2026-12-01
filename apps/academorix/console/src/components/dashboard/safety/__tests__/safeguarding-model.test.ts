import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CONSENT_WITHDRAW_COST,
  EVIDENCE_COST,
  caseSubject,
  caseTimelineRows,
  caseTypedName,
  consentInForce,
  consentStandingWord,
  consentWord,
  decidedByPerson,
  paperFormProblems,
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

describe("consentStandingWord (ACA-2584)", () => {
  const at = "2026-11-28T09:00:00Z";
  it("reads granted only for the person's own yes; a yes with no basis is never theirs", () => {
    assert.equal(consentStandingWord({ granted: true, at, basis: "person" }), "granted");
    // Missing basis: can't be attributed, so legacy paper, never "Given by guardian".
    assert.equal(consentStandingWord({ granted: true, at }), "paperLegacy");
  });
  it("reads a paper form on file apart from the guardian's yes, never as granted", () => {
    assert.equal(consentStandingWord({ granted: true, at, basis: "paper" }), "paper");
    assert.equal(consentStandingWord({ granted: true, at, basis: "paper_legacy" }), "paperLegacy");
  });
  it("keeps ask again, withdrawn and not given whatever the basis", () => {
    const old = { granted: true, at, askAgain: true, basis: "paper_legacy" as const };
    assert.equal(consentStandingWord(old), "askAgain");
    assert.equal(consentStandingWord({ granted: false, at, basis: "paper" }), "withdrawn");
    assert.equal(consentStandingWord({ granted: false, at: null }), "notGiven");
  });
});

describe("decidedByPerson (ACA-2584)", () => {
  const at = "2026-11-28T09:00:00Z";
  it("is true only when the person said yes themselves", () => {
    assert.equal(decidedByPerson({ granted: true, at, basis: "person" }), true);
    assert.equal(decidedByPerson({ granted: true, at }), true);
    assert.equal(decidedByPerson({ granted: true, at, basis: "paper" }), false);
    assert.equal(decidedByPerson({ granted: true, at, basis: "paper_legacy" }), false);
    assert.equal(decidedByPerson({ granted: false, at: null }), false);
  });
  it("R2: after the person's own no a paper form can still be put on file (it waits for them)", () => {
    assert.equal(decidedByPerson({ granted: false, at, basis: "person" }), false);
  });
});

describe("consentStandingWord: waiting and not confirmed (ACA-2584 R2, R4)", () => {
  const at = "2026-11-28T09:00:00Z";
  it("a paper form received after the guardian's no reads as waiting, never as given", () => {
    const pending: Parameters<typeof consentStandingWord>[0] = {
      granted: false,
      at,
      basis: "person",
      pendingPaper: { id: "cpf_1" },
    };
    assert.equal(consentStandingWord(pending), "pending");
    assert.equal(consentInForce(pending), false);
  });
  it("an unattributed legacy tick reads as not confirmed", () => {
    assert.equal(
      consentStandingWord({
        granted: true,
        at,
        basis: "paper_legacy",
        paperForm: { unattributed: true },
      }),
      "unconfirmed",
    );
  });
});

describe("consentInForce: an unconfirmed legacy tick past its grace (R4 ruling, 28 Nov)", () => {
  const now = new Date("2027-01-30T00:00:00.000Z");
  const tick: Parameters<typeof consentStandingWord>[0] = {
    granted: true,
    at: "2026-03-01T09:00:00Z",
    basis: "paper_legacy",
    paperForm: { unattributed: true },
  };
  it("counts through the grace the server set, then not", () => {
    assert.equal(consentInForce({ ...tick, graceUntil: "2027-02-01T00:00:00.000Z" }, now), true);
    assert.equal(consentInForce({ ...tick, graceUntil: "2026-12-28T00:00:00.000Z" }, now), false);
  });
  it("with no end (emergency treatment, a guardian's own yes) it stays in force", () => {
    assert.equal(consentInForce({ ...tick, graceUntil: null }, now), true);
    assert.equal(consentInForce({ granted: true }, now), true);
  });
  it("still reads 'not confirmed' to staff: the label stays while guardians are reminded", () => {
    assert.equal(consentStandingWord(tick), "unconfirmed");
  });
});

describe("paperFormProblems (ACA-2584)", () => {
  const full = {
    kind: "photo",
    formTemplateId: "dtp_1",
    formVersion: 2,
    file: { id: "fil_1" },
    attest: true,
  };
  it("passes a complete form", () => {
    assert.deepEqual(paperFormProblems(full, { needsKind: true }), {
      kind: false,
      form: false,
      version: false,
      scan: false,
      attest: false,
    });
  });
  it("needs the scan, the form, its version and the attestation, unticked by default", () => {
    const empty = {
      kind: null,
      formTemplateId: null,
      formVersion: null,
      file: null,
      attest: false,
    };
    assert.deepEqual(paperFormProblems(empty, { needsKind: true }), {
      kind: true,
      form: true,
      version: true,
      scan: true,
      attest: true,
    });
    assert.equal(paperFormProblems({ ...full, kind: null }, { needsKind: false }).kind, false);
    assert.equal(paperFormProblems({ ...full, formVersion: 0 }, { needsKind: true }).version, true);
  });
});

describe("reasonOrNone", () => {
  it("returns null for an empty reason", () => {
    assert.equal(reasonOrNone("  "), null);
    assert.equal(reasonOrNone(undefined), null);
    assert.equal(reasonOrNone(" welfare check "), "welfare check");
  });
});
