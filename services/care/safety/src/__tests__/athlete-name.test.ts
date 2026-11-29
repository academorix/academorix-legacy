import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant } from "../../../../lib/testing";
import { sessionLaterToday } from "../../../../academy/scheduling/src/__tests__/test-world";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * `GET /safety/athletes/:athleteId/name` (review of 23fc2ae83, M-B / M-C): the name a concern or
 * incident screen shows when opened for one child. The child's coaches (at any time: "Concerned"
 * is open to them whenever), owners, admins and roles with attendance.take on a child's team,
 * the DSL rota and the child's guardians get first name, last initial and team; everyone else,
 * another academy and an unknown id get the same not_found. It is a
 * safety read, so it answers while the academy is suspended.
 */

let w: CareWorld;
let B: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("athname");
  B = await careWorld("athnameb");
  adam = w.u10.athletes[0]!;
});

const nameOf = (athleteId: string, as: AuthData) =>
  safety.safetyAthleteName({ athleteId }, { authData: as });
const sus = (a: AuthData) => ({ ...a, tenantStatus: "suspended" as const });
const ADAM = { athleteId: "", firstName: "Adam", lastInitial: "H", teamName: "U10 Boys" };

describe("who reads a child's name for a safety screen", () => {
  it("the child's coach, off duty (no session now) and on duty", async () => {
    // No session yet in this academy: the head coach is off duty and still reads the name.
    expect(await nameOf(adam, w.headCoach)).toEqual({ ...ADAM, athleteId: adam });
    expect(await nameOf(adam, w.coach)).toEqual({ ...ADAM, athleteId: adam });
    await sessionLaterToday(w);
    expect(await nameOf(adam, w.headCoach)).toEqual({ ...ADAM, athleteId: adam });
  });

  it.each(["owner", "admin"] as const)(
    "the academy's %s, including while suspended",
    async (role) => {
      expect(await nameOf(adam, w[role])).toEqual({ ...ADAM, athleteId: adam });
      expect(await nameOf(adam, sus(w[role]))).toEqual({ ...ADAM, athleteId: adam });
      expect(await code(nameOf(adam, B[role]))).toBe("not_found");
      expect(await code(nameOf(newPublicId("athlete"), w[role]))).toBe("not_found");
    },
  );

  it("a guardian of the child and the DSL rota", async () => {
    expect(await nameOf(adam, w.guardian)).toEqual({ ...ADAM, athleteId: adam });
    expect(await nameOf(adam, w.dsl)).toEqual({ ...ADAM, athleteId: adam });
  });

  it("everyone else answers not_found, the same as an unknown id", async () => {
    const u12Coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    const member = authAs({ tenantID: w.tenantId, grants: [] });
    for (const [who, as] of [
      ["a coach of another team", u12Coach],
      ["another child's guardian", w.otherGuardian],
      ["a member with no grant", member],
      ["the front desk", w.frontDesk],
      ["another academy's coach", B.headCoach],
      ["another academy's DSL", B.dsl],
    ] as const)
      expect(await code(nameOf(adam, as)), who).toBe("not_found");
    expect(await code(nameOf(newPublicId("athlete"), w.dsl))).toBe("not_found");
    expect(await code(nameOf(newPublicId("athlete"), w.headCoach))).toBe("not_found");
  });

  it("answers while the academy is suspended (and refuses the same people)", async () => {
    expect(await nameOf(adam, sus(w.headCoach))).toEqual({ ...ADAM, athleteId: adam });
    expect(await nameOf(adam, sus(w.guardian))).toEqual({ ...ADAM, athleteId: adam });
    expect(await nameOf(adam, sus(w.dsl))).toEqual({ ...ADAM, athleteId: adam });
    expect(await code(nameOf(adam, sus(w.otherGuardian)))).toBe("not_found");
  });

  it("a child on two teams: the caller's own team, else the first by name", async () => {
    const both = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: both,
        scopePath: w.u12.path,
        firstName: "Rami",
        lastName: "Saleh",
        dateOfBirth: `${new Date().getUTCFullYear() - 11}-01-15`,
        athleteUserId: null,
        guardians: [],
        teams: [
          { teamId: w.u12.id, teamName: "U12 Girls", teamPath: w.u12.path },
          { teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path },
        ],
      },
      { authData: w.owner },
    );
    const u12Coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    expect((await nameOf(both, u12Coach)).teamName).toBe("U12 Girls");
    expect((await nameOf(both, w.headCoach)).teamName).toBe("U10 Boys");
    // The DSL coaches neither: the first team by name, every time.
    for (let i = 0; i < 3; i++) expect((await nameOf(both, w.dsl)).teamName).toBe("U10 Boys");
  });
});
