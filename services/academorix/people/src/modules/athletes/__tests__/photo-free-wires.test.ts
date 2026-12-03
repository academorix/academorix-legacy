/**
 * @file photo-free-wires.test.ts
 * @description ACA-3954 (CTO ruling 3 Dec, child data): people's list wires never carry a child's
 * photo, even when the athlete row holds one. `teamRoster` and `athleteSummaries` are shaped by
 * these two functions; a revert that reads `x.photoUrl` again fails here.
 * Purpose: pin the photo-free shape. Boundary: pure functions only. Runtime: plain vitest (no
 * Encore runtime needed). Governing contract: Linear ACA-3954.
 */
import { describe, expect, it } from "vitest";

import { athleteSummaryWire, rosterEntryWire } from "../functions/photo-free-wires.function";

const PHOTO = "https://files.example.test/athletes/ath_1/face.jpg";

const athlete = {
  id: "ath_1",
  firstName: "Lina",
  lastName: "Haddad",
  dateOfBirth: "2015-04-02",
  status: "active",
  scopePath: "root.branch_a",
  photoUrl: PHOTO,
};

describe("ACA-3954 people list wires send no photo", () => {
  it("teamRoster: a roster row carries null even when the athlete row holds a photo", () => {
    const row = rosterEntryWire({ id: "enr_1", squadRole: "player", jerseyNumber: 7 }, athlete);
    expect(row.photoUrl).toBeNull();
    expect(JSON.stringify(row)).not.toContain(PHOTO);
    expect(row).toEqual({
      enrollmentId: "enr_1",
      athleteId: "ath_1",
      firstName: "Lina",
      lastName: "Haddad",
      photoUrl: null,
      dateOfBirth: "2015-04-02",
      squadRole: "player",
      jerseyNumber: 7,
    });
  });

  it("teamRoster: a missing jersey number reads as null", () => {
    expect(rosterEntryWire({ id: "enr_2", squadRole: "player" }, athlete).jerseyNumber).toBeNull();
  });

  it("athleteSummaries: a summary carries null and keeps only this athlete's team nodes", () => {
    const row = athleteSummaryWire(athlete, [
      { athleteId: "ath_1", scopePath: "root.branch_a.team_1" },
      { athleteId: "ath_1", scopePath: "root.branch_a.team_1" },
      { athleteId: "ath_2", scopePath: "root.branch_b.team_9" },
    ]);
    expect(row.photoUrl).toBeNull();
    expect(JSON.stringify(row)).not.toContain(PHOTO);
    expect(row).toEqual({
      id: "ath_1",
      firstName: "Lina",
      lastName: "Haddad",
      photoUrl: null,
      status: "active",
      scopePath: "root.branch_a",
      teamPaths: ["root.branch_a.team_1"],
    });
  });
});
