import { fromPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, tenancy } from "~encore/clients";

import { buildTestWorld, draft, idem, type TestWorld } from "../testing";

/*
 * Port of the athlete half of the retired fixture adapter's archive tests: archiving is the
 * console's only "delete" — a reason is required, enrollments end, each id succeeds or fails
 * on its own, and archiving twice is a no-op. Teams / branches / seasons belong to structure;
 * its archive guard asks `teamEnrollmentCounts`.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("arc");
});

describe("archive athletes", () => {
  it("requires a reason and archives them (enrollments end)", async () => {
    const a = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    expect(
      await code(
        people.archiveAthletes(
          { idempotencyKey: idem(), ids: [a.athlete.id] },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "Moved abroad" },
      { authData: W.owner },
    );
    expect(r).toEqual({ archived: [a.athlete.id], failed: [] });
    const d = await people.getAthlete({ id: a.athlete.id }, { authData: W.owner });
    expect(d.athlete.status).toBe("archived");
    expect(d.enrollments.map((e) => e.endReason)).toEqual(["archived"]);
    expect(d.lastStatusChange).toMatchObject({ action: "archive", reason: "Moved abroad" });
  });

  it("is idempotent per record, and each id succeeds or fails on its own", async () => {
    const a = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const b = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: b.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: "2099-01-01",
        reason: "Move",
      },
      { authData: W.owner },
    );
    await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "Left" },
      { authData: W.owner },
    );
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id, b.athlete.id, "ath_nope"], reason: "Tidy-up" },
      { authData: W.owner },
    );
    expect(r.archived).toEqual([a.athlete.id]); // already archived: no-op success
    expect(r.failed.map((f) => f.id)).toEqual([b.athlete.id, "ath_nope"]);
    expect(r.failed[0]!.reason).toMatch(/open transfer/);
  });

  it("is for status roles only; the team guard counts active enrollments", async () => {
    const a = await people.createAthlete(draft(W.teams.swim.id) as never, {
      authData: W.frontDesk,
    });
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "x" },
      { authData: W.frontDesk },
    );
    expect(r.archived).toEqual([]);
    expect(r.failed[0]!.reason).toMatch(/can't archive/);
    const before = await people.teamEnrollmentCounts({
      tenantId: W.tenantId,
      teamIds: [W.teams.swim.id, W.teams.u12.id],
    });
    expect(before.counts[W.teams.u12.id]).toBe(0);
    expect(before.counts[W.teams.swim.id]).toBeGreaterThanOrEqual(1);
    await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "Left" },
      { authData: W.owner },
    );
    const after = await people.teamEnrollmentCounts({
      tenantId: W.tenantId,
      teamIds: [W.teams.swim.id],
    });
    expect(after.counts[W.teams.swim.id]).toBe(before.counts[W.teams.swim.id]! - 1);
  });
});

/*
 * The structure half of the fixture's archiveRecords (tenancy.archiveStructure): a team whose id
 * is its scope node's, known to people, so the guard sees real enrollments. (Archiving an empty
 * team, and replays of it, are in tenancy/tenant-context.test.ts.)
 */
describe("archive teams (tenancy guard over people's enrollments)", () => {
  async function structureTeam(name: string) {
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: W.branch.id, name },
      { authData: W.owner },
    );
    const teamId = toPublicId("team", fromPublicId("scope", node.id));
    await people.syncTeam({
      tenantId: W.tenantId,
      team: {
        id: teamId,
        scopeId: node.id,
        scopePath: node.path,
        branchScopeId: W.branch.id,
        branchPath: W.branch.path,
        branchName: "Downtown",
        seasonId: W.seasonId,
        seasonName: "2026/27",
        seasonStatus: "active",
        name,
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 20,
        status: "active",
        ageRule: null,
        coachUserIds: [],
        plan: null,
        registrationWindow: null,
      },
    });
    return teamId;
  }

  it("refuses a team with athletes enrolled (the reason says why), replaying per key", async () => {
    const full = await structureTeam("Archive Full");
    await people.createAthlete(draft(full), { authData: W.frontDesk });
    const k = idem();
    const r = await tenancy.archiveStructure(
      { idempotencyKey: k, resource: "teams", ids: [full] },
      { authData: W.owner },
    );
    expect(r).toEqual({
      archived: [],
      failed: [{ id: full, reason: "Archive Full has 1 athlete enrolled — transfer them first" }],
    });
    const again = await tenancy.archiveStructure(
      { idempotencyKey: k, resource: "teams", ids: [full] },
      { authData: W.owner },
    );
    expect(again).toEqual(r);
    expect(
      await code(
        tenancy.archiveStructure(
          { idempotencyKey: idem(), resource: "teams", ids: [full] },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });
});
