import { describe, expect, it } from "vitest";

import {
  listStatus,
  ROSTER_ROW_FIELDS,
  rosterRow,
  teamStatusRow,
} from "../functions/roster.function";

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

/*
 * Lukas's rule 4 (f4): the team's medical status is a list too. A `medical.profile.read` caller
 * (medical staff) gets status words only, never the injury's label; the row has no reader input.
 */
describe("the team medical status row (R1, f4)", () => {
  const injured = { status: "injured", note: "Hamstring strain — not cleared to play" };

  it("shows status words only, never the injury's label", () => {
    const team = teamStatusRow({
      athleteId: "ath_t1",
      name: "Omar Haddad",
      status: injured,
      clearance: "valid",
    });
    expect(team).toEqual({
      athleteId: "ath_t1",
      name: "Omar Haddad",
      status: { status: "injured", note: "Not cleared to play" },
      clearance: "valid",
    });
    expect(JSON.stringify(team)).not.toMatch(/hamstring/i);
  });

  it("keeps the status words of an athlete who is not injured", () => {
    const st = { status: "cleared", note: "No contact drills for 2 weeks" };
    expect(
      teamStatusRow({ athleteId: "ath_t2", name: "Lina Aziz", status: st, clearance: "unknown" })
        .status,
    ).toEqual(st);
  });
});
