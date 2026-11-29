import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, scheduling, studio, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";

/*
 * Shot & event maps (row 12.24): tagging, undo (void / restore), aggregations, and who may read
 * a minor's performance data (coaches, console staff, the family — nobody else, no other tenant).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const shot = (teamId: string, athleteId: string, sessionId: string, x: number, y: number) => ({
  idempotencyKey: idem(),
  teamId,
  sessionId,
  athleteId,
  kind: "shot",
  from: { x, y },
  target: "on_target",
  result: "success" as const,
  t: 60_000,
  period: 1,
});

describe("event maps: tagging and team aggregations", () => {
  let w: OpsWorld;
  let B: OpsWorld;
  const session = newPublicId("event");
  beforeAll(async () => {
    w = await opsWorld("evmapa");
    B = await opsWorld("evmapb");
  });

  it("tags, aggregates by zone and undoes through void / restore", async () => {
    const athlete = w.u10.athletes[0]!;
    const inBox = await studio.tagMapEvent(shot(w.u10.id, athlete, session, 0.5, 0.05), {
      authData: w.owner,
    });
    await studio.tagMapEvent(
      { ...shot(w.u10.id, athlete, session, 0.1, 0.8), result: "fail" },
      { authData: w.owner },
    );
    let { maps } = await studio.teamEventMap({ teamId: w.u10.id }, { authData: w.owner });
    expect(maps).toHaveLength(1);
    expect(maps[0]!.sportKey).toBe("football");
    expect(maps[0]!.zones.find((z) => z.zone === "six_yard")).toMatchObject({
      attempts: 1,
      successes: 1,
      pct: 100,
    });
    expect(maps[0]!.zones.find((z) => z.zone === "outside")).toMatchObject({
      attempts: 1,
      pct: 0,
    });
    expect(maps[0]!.trend).toEqual([{ sessionId: session, attempts: 2, successes: 1, pct: 50 }]);

    const undone = await studio.voidMapEvent(
      { idempotencyKey: idem(), id: inBox.id, voided: true },
      { authData: w.owner },
    );
    expect(undone.voided).toBe(true);
    // Voiding twice is a no-op.
    await studio.voidMapEvent(
      { idempotencyKey: idem(), id: inBox.id, voided: true },
      { authData: w.owner },
    );
    ({ maps } = await studio.teamEventMap({ teamId: w.u10.id }, { authData: w.owner }));
    expect(maps[0]!.zones.find((z) => z.zone === "six_yard")!.attempts).toBe(0);
    expect(maps[0]!.events.find((e) => e.id === inBox.id)!.voided).toBe(true);

    await studio.voidMapEvent(
      { idempotencyKey: idem(), id: inBox.id, voided: false },
      { authData: w.owner },
    );
    ({ maps } = await studio.teamEventMap({ teamId: w.u10.id }, { authData: w.owner }));
    expect(maps[0]!.zones.find((z) => z.zone === "six_yard")!.attempts).toBe(1);
  });

  it("rejects what the sport's map doesn't know and athletes outside the team", async () => {
    const athlete = w.u10.athletes[0]!;
    expect(
      await code(
        studio.tagMapEvent(
          { ...shot(w.u10.id, athlete, session, 0.5, 0.5), kind: "dunk" },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.tagMapEvent(shot(w.u10.id, athlete, session, 1.5, 0.5), { authData: w.owner }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.tagMapEvent(shot(w.u10.id, w.u12.athletes[0]!, session, 0.5, 0.5), {
          authData: w.owner,
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.tagMapEvent(shot(w.u10.id, athlete, newPublicId("board"), 0.5, 0.5), {
          authData: w.owner,
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("is idempotent on the Idempotency-Key", async () => {
    const req = shot(w.u10.id, w.u10.athletes[1]!, newPublicId("event"), 0.4, 0.3);
    const first = await studio.tagMapEvent(req, { authData: w.owner });
    const again = await studio.tagMapEvent(req, { authData: w.owner });
    expect(again.id).toBe(first.id);
  });

  it("isolation: another tenant can't read, tag or undo", async () => {
    const mine = await studio.tagMapEvent(shot(w.u10.id, w.u10.athletes[0]!, session, 0.5, 0.2), {
      authData: w.owner,
    });
    expect(await code(studio.teamEventMap({ teamId: w.u10.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        studio.tagMapEvent(shot(w.u10.id, w.u10.athletes[0]!, session, 0.5, 0.2), {
          authData: B.owner,
        }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        studio.voidMapEvent(
          { idempotencyKey: idem(), id: mine.id, voided: true },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    // Another academy's athlete is not_found, not an empty map (cross-tenant misses are 404).
    expect(
      await code(studio.athleteEventMap({ athleteId: w.u10.athletes[0]! }, { authData: B.owner })),
    ).toBe("not_found");
  });

  it("staff without Studio access can't read a team map", async () => {
    // Front desk holds studio.use in the role catalogue; the DSL role does not.
    const dsl = authAs({ tenantID: w.tenantId, grants: [grant("dsl", w.rootPath)] });
    expect(await code(studio.teamEventMap({ teamId: w.u10.id }, { authData: dsl }))).toBe(
      "permission_denied",
    );
  });
});

describe("event maps: the family sees their child's map, nobody else's", () => {
  let P: TestWorld;
  let athleteId: string;
  let guardianId: string;
  let teamId: string;
  let coach: ReturnType<typeof authAs>;
  beforeAll(async () => {
    P = await buildTestWorld("evmapf");
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: P.branch.id, name: "Map U10" },
      { authData: P.owner },
    );
    teamId = toPublicId("team", fromPublicId("scope", node.id));
    await people.syncTeam({
      tenantId: P.tenantId,
      team: {
        id: teamId,
        scopeId: node.id,
        scopePath: node.path,
        branchScopeId: P.branch.id,
        branchPath: P.branch.path,
        branchName: "Branch",
        seasonId: P.seasonId,
        seasonName: "2026/27",
        seasonStatus: "active",
        name: "Map U10",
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
    const r = await people.createAthlete(draft(teamId) as never, { authData: P.owner });
    athleteId = r.athlete.id;
    guardianId = r.guardians[0]!.userId;
    await P.claim(guardianId);
    await scheduling.syncTeam(
      {
        teamId,
        name: "Map U10",
        sportKey: "football",
        ageGroup: "U10",
        branchScopeId: P.branch.id,
        branchName: "Branch",
      },
      { authData: P.owner },
    );
    await scheduling.syncRoster(
      {
        teamId,
        members: [{ athleteId, firstName: r.athlete.firstName, lastName: r.athlete.lastName }],
      },
      { authData: P.owner },
    );
    coach = authAs({ tenantID: P.tenantId, grants: [grant("coach", node.path)], name: "Coach" });
  });

  it("guardian reads the child's live tags; undone tags and team maps stay hidden", async () => {
    const session = newPublicId("event");
    const kept = await studio.tagMapEvent(shot(teamId, athleteId, session, 0.5, 0.1), {
      authData: coach,
    });
    const undone = await studio.tagMapEvent(shot(teamId, athleteId, session, 0.2, 0.9), {
      authData: coach,
    });
    await studio.voidMapEvent(
      { idempotencyKey: idem(), id: undone.id, voided: true },
      { authData: coach },
    );
    const g = P.guardianAuth(guardianId);
    const { maps } = await studio.athleteEventMap({ athleteId }, { authData: g });
    expect(maps[0]!.events.map((e) => e.id)).toEqual([kept.id]);
    expect(await code(studio.teamEventMap({ teamId }, { authData: g }))).toBe("permission_denied");
    expect(
      await code(studio.tagMapEvent(shot(teamId, athleteId, session, 0.5, 0.1), { authData: g })),
    ).toBe("permission_denied");
  });

  it("a stranger in the same academy gets not_found", async () => {
    const stranger = authAs({ tenantID: P.tenantId, grants: [grant("guardian", P.rootPath)] });
    expect(await code(studio.athleteEventMap({ athleteId }, { authData: stranger }))).toBe(
      "not_found",
    );
  });
});
