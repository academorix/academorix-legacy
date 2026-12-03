import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { careWorld, code, inYears, type CareWorld } from "./test-world";

/*
 * ACA-3192: `GET /safety/credentials` is the Staff credentials page's data (every staff member's
 * credentials, issuer and the last 4 of a reference). It answers only a caller who may open that
 * page, by the same console-area rule the console's nav and route gate read: `safety.manage`, or
 * `reception.checkin` (the front desk, a head coach; board SafetyMapP1). Before, any console role
 * read it (`console.access` only): a coach, finance, medical staff.
 *
 * Follow-up (CTO 3 Dec): the rows are narrowed by node on the server. A reader whose page
 * permission sits on the academy's root (owner, admin, the academy's front desk) sees every staff
 * member; a head coach (their grant is on their team's node) sees only their own teams' staff.
 * Another team's staff, office staff with no team and another academy's staff are not listed, and
 * a direct write-and-read of one outside the caller's reach answers not_found.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("credboard");
});

const board = (as: AuthData) => code(safety.credentialBoard({ authData: as }));
const as = (role: string) =>
  authAs({ tenantID: w.tenantId, grants: [grant(role, w.rootPath)], name: `A ${role}` });

describe("who reads the staff credential board", () => {
  it("the page's roles: owner, admin, branch manager, front desk, head coach", async () => {
    expect(await board(w.owner)).toBe("ok");
    expect(await board(w.admin)).toBe("ok");
    expect(await board(w.frontDesk)).toBe("ok");
    expect(await board(as("branch_manager"))).toBe("ok");
    expect(await board(w.headCoach)).toBe("ok");
  });

  it("no other console role: coach, finance, medical staff", async () => {
    expect(await board(w.coach)).toBe("permission_denied");
    expect(await board(as("finance"))).toBe("permission_denied");
    expect(await board(w.medic)).toBe("permission_denied");
  });

  it("nobody outside the console: the DSL rota by its role alone, a guardian, an athlete", async () => {
    expect(await board(w.dsl)).toBe("permission_denied");
    expect(await board(w.guardian)).toBe("permission_denied");
    expect(await board(w.teen)).toBe("permission_denied");
  });

  it("the refusal is the stable missing_permission code, with no row in it", async () => {
    await expect(safety.credentialBoard({ authData: w.coach })).rejects.toMatchObject({
      code: "permission_denied",
      details: { fields: [{ field: "code", message: "missing_permission" }] },
    });
  });
});

describe("whose credentials a reader sees (by node, on the server)", () => {
  /** Staff on U12 (not the head coach's team) and office staff on no team, synced into safety. */
  let u12Staff: string;
  let officeStaff: string;
  /** The other academy's world (its own tenant). */
  let other: CareWorld;
  beforeAll(async () => {
    const o = { authData: w.owner };
    u12Staff = w.staff.u12;
    officeStaff = newPublicId("staff");
    await safety.syncStaff(
      { staffId: u12Staff, name: "Rana U12", title: "coach", teamIds: [w.u12.id] },
      o,
    );
    await safety.syncStaff({ staffId: officeStaff, name: "Fadi Office", title: "registrar" }, o);
    other = await careWorld("credboard-other");
  });

  const ids = async (who: AuthData) =>
    (await safety.credentialBoard({ authData: who })).rows.map((r) => r.staffId);
  const save = (who: AuthData, staffId: string) =>
    code(
      safety.saveCredential(
        {
          idempotencyKey: idem(),
          staffId,
          kind: "first_aid",
          issuer: "Red Crescent",
          referenceLast4: "0001",
          issuedOn: "2024-01-01",
          expiresOn: inYears(2),
        },
        { authData: who },
      ),
    );

  it("owner, admin and the academy's front desk keep the whole academy", async () => {
    for (const reader of [w.owner, w.admin, w.frontDesk]) {
      const seen = await ids(reader);
      expect(seen).toEqual(
        expect.arrayContaining([w.staff.head, w.staff.assistant, u12Staff, officeStaff]),
      );
    }
  });

  it("a head coach of U10 sees U10's staff only: not U12's, not office staff", async () => {
    const seen = await ids(w.headCoach);
    expect(seen).toEqual(expect.arrayContaining([w.staff.head, w.staff.assistant]));
    expect(seen).not.toContain(u12Staff);
    expect(seen).not.toContain(officeStaff);
    const narrowed = await safety.credentialBoard({ authData: w.headCoach });
    // The counts are over the narrowed rows, never the academy's.
    expect(narrowed.counts.verified + narrowed.counts.blocked).toBe(narrowed.rows.length);
  });

  it("a head coach granted on U12 sees U12's staff and not U10's", async () => {
    const u12Head = authAs({
      tenantID: w.tenantId,
      grants: [grant("head_coach", w.u12.path)],
      name: "U12 Head",
    });
    const seen = await ids(u12Head);
    expect(seen).toContain(u12Staff);
    expect(seen).not.toContain(w.staff.head);
    expect(seen).not.toContain(w.staff.assistant);
    expect(seen).not.toContain(officeStaff);
  });

  it("another academy's staff are never listed, for its head coach or its owner", async () => {
    for (const reader of [w.headCoach, w.owner]) {
      const seen = await ids(reader);
      expect(seen).not.toContain(other.staff.head);
      expect(seen).not.toContain(other.staff.assistant);
    }
  });

  it("a direct read outside the reach is not_found: another team's, another academy's", async () => {
    // safety.manage on U10's node only: U10 staff are in reach, U12 and office staff are not.
    const u10Manager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.u10.path)],
      name: "U10 Manager",
    });
    expect(await save(u10Manager, w.staff.assistant)).toBe("ok");
    expect(await save(u10Manager, u12Staff)).toBe("not_found");
    expect(await save(u10Manager, officeStaff)).toBe("not_found");
    expect(await ids(u10Manager)).not.toContain(u12Staff);
    // The owner's academy-wide grant never reaches another academy's staff member.
    expect(await save(w.owner, other.staff.head)).toBe("not_found");
    // A head coach does not write credentials at all.
    expect(await save(w.headCoach, w.staff.head)).toBe("permission_denied");
  });
});

describe("a branch reader sees their branch's staff only (batch-48 review)", () => {
  /** A second branch (Northside) with one team (U14) and one staff member on it. */
  let north: { path: string };
  let u14Staff: string;
  /** Downtown's U12 staff and an office staff member on no team. */
  let downtownU12Staff: string;
  let officeStaff: string;
  beforeAll(async () => {
    const o = { authData: w.owner };
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: w.rootScopeId, name: "Northside" },
      o,
    );
    north = { path: branch.path };
    const team = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U14 Boys" },
      o,
    );
    const u14 = { id: toPublicId("team", fromPublicId("scope", team.id)), path: team.path };
    // Safety learns a team's node from the roster sync: one athlete on U14.
    await safety.syncAthlete(
      {
        athleteId: newPublicId("athlete"),
        scopePath: u14.path,
        firstName: "North",
        lastName: "Kid",
        dateOfBirth: `${new Date().getUTCFullYear() - 13}-01-15`,
        guardians: [],
        teams: [{ teamId: u14.id, teamName: "U14 Boys", teamPath: u14.path }],
      },
      o,
    );
    u14Staff = newPublicId("staff");
    await safety.syncStaff(
      { staffId: u14Staff, name: "Nabil North", title: "coach", teamIds: [u14.id] },
      o,
    );
    downtownU12Staff = w.staff.u12;
    await safety.syncStaff(
      { staffId: downtownU12Staff, name: "Rana U12", title: "coach", teamIds: [w.u12.id] },
      o,
    );
    officeStaff = newPublicId("staff");
    await safety.syncStaff({ staffId: officeStaff, name: "Hala Office", title: "registrar" }, o);
  });

  const ids = async (who: AuthData) =>
    (await safety.credentialBoard({ authData: who })).rows.map((r) => r.staffId);
  const on = (role: string, path: string) =>
    authAs({ tenantID: w.tenantId, grants: [grant(role, path)], name: `${role} ${path}` });

  it("Downtown's front desk and branch manager: Downtown's teams, not Northside, not office", async () => {
    for (const role of ["front_desk", "branch_manager"]) {
      const seen = await ids(on(role, w.branch.path));
      expect(seen).toEqual(expect.arrayContaining([w.staff.head, downtownU12Staff]));
      expect(seen).not.toContain(u14Staff);
      expect(seen).not.toContain(officeStaff);
    }
  });

  it("Northside's front desk and branch manager: Northside's team only", async () => {
    for (const role of ["front_desk", "branch_manager"]) {
      const seen = await ids(on(role, north.path));
      expect(seen).toContain(u14Staff);
      expect(seen).not.toContain(w.staff.head);
      expect(seen).not.toContain(downtownU12Staff);
      expect(seen).not.toContain(officeStaff);
    }
  });

  it("office staff stay with the academy's root readers", async () => {
    expect(await ids(w.frontDesk)).toEqual(expect.arrayContaining([officeStaff, u14Staff]));
  });
});

describe("the board's level, from the server (wave f6: academy, node or team)", () => {
  const level = async (who: AuthData) => {
    const b = await safety.credentialBoard({ authData: who });
    return { scope: b.scope, scopePath: b.scopePath };
  };

  it("root readers get academy and no path: owner, admin, the academy's front desk", async () => {
    for (const who of [w.owner, w.admin, w.frontDesk])
      expect(await level(who)).toEqual({ scope: "academy", scopePath: null });
  });

  it("a branch front desk and branch manager get node with their branch's path", async () => {
    for (const role of ["front_desk", "branch_manager"])
      expect(
        await level(
          authAs({ tenantID: w.tenantId, grants: [grant(role, w.branch.path)], name: role }),
        ),
        role,
      ).toEqual({ scope: "node", scopePath: w.branch.path });
  });

  it("a head coach on their team gets team and no path", async () => {
    expect(await level(w.headCoach)).toEqual({ scope: "team", scopePath: null });
  });
});
