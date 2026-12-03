import { describe, expect, it } from "vitest";

import { listStatus, ROSTER_ROW_FIELDS, rosterRow } from "../functions/roster.function";

/*
 * CTO ruling R1 (3 Dec): the medical roster shows counts and status words only, for every reader,
 * medical staff included. No clinical field (allergy, immunisations, a diagnosis) is on the wire.
 */

const row = rosterRow({
  athleteId: "ath_r1",
  name: "Omar Haddad",
  teamName: "U10",
  status: { status: "injured", note: "Hamstring strain — not cleared to play" },
  clearance: "valid",
  clearanceExpiresOn: "2027-06-01",
  injuries: [{ status: "open" }, { status: "resolved" }, { status: "open" }],
  canManageClearances: true,
});

describe("the medical roster row (R1)", () => {
  it("carries exactly the status fields, and no clinical one", () => {
    expect(Object.keys(row).sort()).toEqual([...ROSTER_ROW_FIELDS].sort());
    for (const clinical of [
      "severeAllergy",
      "immunisationsDue",
      "allergies",
      "conditions",
      "medications",
      "clinicalNotes",
      "label",
      "diagnosis",
    ])
      expect(row).not.toHaveProperty(clinical);
  });

  it("never names the diagnosis in the status words", () => {
    expect(row.status).toEqual({ status: "injured", note: "Not cleared to play" });
    expect(JSON.stringify(row)).not.toMatch(/hamstring/i);
  });

  it("counts the open injuries", () => {
    expect(row.openInjuries).toBe(2);
  });

  it("keeps a coach-safe note that is not an injury's", () => {
    const st = { status: "cleared", note: "No contact drills for 2 weeks" };
    expect(listStatus(st, false)).toEqual(st);
  });
});
