import { emptyBoardContent, type BoardContent } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, scheduling, studio, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "../lib/testing";
import { buildWorld, draft, type TestWorld } from "../people/testing";
import { oneOff, opsWorld, type OpsWorld } from "../scheduling/test-world";
import { BoardRow, MedicalRow } from "./entities";
import { getOrm } from "./orm";

/* Ported from packages/api/src/fixtures/studio.test.ts, against the real services. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const board = (
  tokens: { athleteId: string | null; id: string; role?: string; note?: string }[] = [],
) => {
  const c: BoardContent = emptyBoardContent("field", "football-11" as never);
  return {
    ...c,
    tokens: tokens.map((t, i) => ({
      id: t.id,
      layerId: "players",
      kind: "player" as const,
      athleteId: t.athleteId as never,
      label: `P${i + 1}`,
      number: null,
      role: t.role ?? null,
      slotId: null,
      x: 10 + i,
      y: 20,
      note: t.note ?? null,
    })),
  };
};

const drillDraft = {
  title: "Rondo 4v2",
  category: "technical",
  objective: "Quick passing under pressure",
  durationMin: 12,
  intensity: 3,
  minPlayers: 6,
  maxPlayers: 10,
  equipment: ["cones", "balls"],
  coachingPoints: ["Body open"],
  tags: ["passing"],
  ageGroups: ["U10"],
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studio");
});

describe("studio access", () => {
  it("coaches see their teams; console staff every team; families nothing", async () => {
    const head = await studio.studioTeams({ authData: w.headCoach });
    expect(head.teams.map((t) => t.id)).toEqual([w.u10.id]);
    expect(head.teams[0]!.canEdit).toBe(true);
    const owner = await studio.studioTeams({ authData: w.owner });
    expect(owner.teams.map((t) => t.id).sort()).toEqual([w.u10.id, w.u12.id].sort());
    expect(await code(studio.studioTeams({ authData: w.guardian }))).toBe("permission_denied");
    expect(await code(studio.studioSquad({ teamId: w.u12.id }, { authData: w.headCoach }))).toBe(
      "not_found",
    );
  });

  it("builds the squad with RSVP and coach-safe medical availability", async () => {
    await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      em.create(MedicalRow, {
        athleteId: w.u10.athletes[1]! as never,
        tenantId: w.tenantId as never,
        status: "injured",
        statusNote: "Ankle — not cleared to play",
        clearance: "valid",
        updatedAt: new Date(),
      });
      await em.flush();
    });
    const s = await studio.studioSquad({ teamId: w.u10.id }, { authData: w.headCoach });
    expect(s.players).toHaveLength(w.u10.athletes.length);
    const hurt = s.players.find((p) => p.athleteId === w.u10.athletes[1])!;
    expect(hurt).toMatchObject({
      availability: "unavailable",
      availabilityNote: "Ankle — not cleared to play",
      medicalStatus: "injured",
    });
  });
});

describe("boards", () => {
  let id: string;
  it("saves a validated board and keeps optimistic locking", async () => {
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Pressing shape",
        sportKey: "football",
        teamId: w.u10.id,
        content: board([{ id: "t1", athleteId: w.u10.athletes[0]!, role: "CB", note: "Step up" }]),
        sharedWithAthletes: true,
      },
      { authData: w.headCoach },
    );
    id = b.id;
    expect(b).toMatchObject({ version: 1, canEdit: true, teamId: w.u10.id });
    const v2 = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        id,
        version: 1,
        title: "Pressing shape v2",
        sportKey: "football",
        teamId: w.u10.id,
        content: b.content,
        sharedWithAthletes: true,
      },
      { authData: w.headCoach },
    );
    expect(v2.version).toBe(2);
    expect(
      await code(
        studio.saveStudioBoard(
          {
            idempotencyKey: idem(),
            id,
            version: 1,
            title: "Stale",
            sportKey: "football",
            teamId: w.u10.id,
            content: b.content,
            sharedWithAthletes: true,
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("aborted");
  });

  it("refuses an invalid board, an outsider token and another team's coach", async () => {
    const bad = { ...board(), layers: [] };
    expect(
      await code(
        studio.saveStudioBoard(
          {
            idempotencyKey: idem(),
            title: "Bad",
            sportKey: "football",
            teamId: w.u10.id,
            content: bad,
            sharedWithAthletes: false,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.saveStudioBoard(
          {
            idempotencyKey: idem(),
            title: "Outsider",
            sportKey: "football",
            teamId: w.u10.id,
            content: board([{ id: "x", athleteId: w.u12.athletes[0]! }]),
            sharedWithAthletes: false,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.saveStudioBoard(
          {
            idempotencyKey: idem(),
            title: "Not mine",
            sportKey: "football",
            teamId: w.u12.id,
            content: board(),
            sharedWithAthletes: false,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("not_found");
  });

  it("archives (never deletes) and hides it from lists", async () => {
    await studio.archiveStudioItem(
      { idempotencyKey: idem(), kind: "board", id },
      { authData: w.headCoach },
    );
    const list = await studio.studioBoards({ teamId: w.u10.id }, { authData: w.headCoach });
    expect(list.boards.map((b) => b.id)).not.toContain(id);
    expect(await code(studio.studioBoard({ id }, { authData: w.headCoach }))).toBe("not_found");
    const kept = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOne(BoardRow, { id: id as never }),
    );
    expect(kept?.archivedAt).not.toBeNull();
  });
});

describe("drills", () => {
  it("own drills are private; academy drills need studio.academy.edit; forks copy", async () => {
    const own = await studio.saveStudioDrill(
      { idempotencyKey: idem(), sportKey: "football", ...drillDraft },
      { authData: w.headCoach },
    );
    expect(own).toMatchObject({ source: "own", canEdit: true, ownerUserId: w.headCoach.userID });
    const other = await studio.studioDrills({}, { authData: w.coach });
    expect(other.drills.map((d) => d.id)).not.toContain(own.id);
    expect(
      await code(
        studio.saveStudioDrill(
          { idempotencyKey: idem(), sportKey: "football", source: "academy", ...drillDraft },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    const academy = await studio.saveStudioDrill(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        source: "academy",
        ...drillDraft,
        title: "Academy rondo",
      },
      { authData: w.owner },
    );
    const seen = await studio.studioDrills({ source: "academy" }, { authData: w.coach });
    expect(seen.drills.find((d) => d.id === academy.id)?.canEdit).toBe(false);
    const fork = await studio.forkStudioDrill(
      { idempotencyKey: idem(), id: academy.id },
      { authData: w.coach },
    );
    expect(fork).toMatchObject({
      source: "own",
      ownerUserId: w.coach.userID,
      title: "Academy rondo",
      canEdit: true,
    });
    expect(
      await code(
        studio.saveStudioDrill(
          { idempotencyKey: idem(), sportKey: "football", ...drillDraft, durationMin: 0 },
          { authData: w.coach },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("plans, lineups and sessions", () => {
  let event: string;
  beforeAll(async () => {
    event = await oneOff(w, 3, "17:00");
  });

  it("attaches a plan to a session and sets the link on the scheduling event", async () => {
    const p = await studio.saveStudioPlan(
      {
        idempotencyKey: idem(),
        title: "Tuesday training",
        sportKey: "football",
        teamId: w.u10.id,
        objectives: "Press high",
        blocks: [
          {
            id: "b1",
            phase: "warm_up",
            title: "Rondo",
            drillId: null,
            durationMin: 10,
            intensity: 2,
            notes: null,
          },
          {
            id: "b2",
            phase: "game",
            title: "7v7",
            drillId: null,
            durationMin: 30,
            intensity: 4,
            notes: null,
          },
        ],
      },
      { authData: w.headCoach },
    );
    expect(p.blocks).toHaveLength(2);
    const r = await studio.attachToSession(
      { idempotencyKey: idem(), kind: "plan", id: p.id, eventId: event },
      { authData: w.headCoach },
    );
    expect(r.session?.plan?.id).toBe(p.id);
    const info = await scheduling.sessionInfo({ eventId: event }, { authData: w.owner });
    expect(info.event.sessionPlanId).toBe(p.id);
    const view = await studio.studioPlan({ id: p.id }, { authData: w.headCoach });
    expect(view.session?.minutes).toBe(60);
    await studio.attachToSession(
      { idempotencyKey: idem(), kind: "plan", id: p.id, eventId: null },
      { authData: w.headCoach },
    );
    expect(
      (await scheduling.sessionInfo({ eventId: event }, { authData: w.owner })).event.sessionPlanId,
    ).toBeNull();
  });

  it("saves a lineup for the match, refusing outsiders and duplicates", async () => {
    const [a0, a1, a2] = w.u10.athletes;
    const l = await studio.saveStudioLineup(
      {
        idempotencyKey: idem(),
        title: "Saturday XI",
        teamId: w.u10.id,
        eventId: event,
        surfaceId: null,
        sharedWithAthletes: true,
        formationId: null,
        slots: [],
        bench: [a0!, a1!],
        captainId: a0!,
        setPieces: [],
        notes: null,
      },
      { authData: w.headCoach },
    );
    expect(l.bench).toEqual([a0, a1]);
    expect(
      (await scheduling.sessionInfo({ eventId: event }, { authData: w.owner })).event.lineupId,
    ).toBe(l.id);
    expect(
      await code(
        studio.saveStudioLineup(
          {
            idempotencyKey: idem(),
            title: "Bad",
            teamId: w.u10.id,
            eventId: null,
            surfaceId: null,
            sharedWithAthletes: false,
            formationId: null,
            slots: [],
            bench: [a2!, a2!],
            captainId: null,
            setPieces: [],
            notes: null,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.saveStudioLineup(
          {
            idempotencyKey: idem(),
            title: "Outsider",
            teamId: w.u10.id,
            eventId: null,
            surfaceId: null,
            sharedWithAthletes: false,
            formationId: null,
            slots: [],
            bench: [w.u12.athletes[0]!],
            captainId: null,
            setPieces: [],
            notes: null,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    const ss = await studio.sessionStudio({ eventId: event }, { authData: w.owner });
    expect(ss.lineup?.id).toBe(l.id);
  });
});

describe("my role (athletes and guardians)", () => {
  let P: TestWorld;
  let athleteId: string;
  let guardianId: string;
  let teamId: string;
  let coach: ReturnType<typeof authAs>;
  beforeAll(async () => {
    P = await buildWorld("studiop");
    // A team whose id is its scope node's (scheduling's convention), known to people and scheduling.
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: P.branch.id, name: "Studio U10" },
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
        name: "Studio U10",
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
    await scheduling.syncTeam(
      {
        teamId,
        name: "Studio U10",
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
    coach = authAs({
      tenantID: P.tenantId,
      grants: [grant("coach", node.path)],
      name: "Coach Studio",
    });
  });

  it("shows a guardian the shared board their child is on, and only that", async () => {
    const shared = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Corner routine",
        sportKey: "football",
        teamId,
        content: board([{ id: "t1", athleteId, role: "ST", note: "Near post" }]),
        sharedWithAthletes: true,
      },
      { authData: coach },
    );
    const hidden = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Coaches only",
        sportKey: "football",
        teamId,
        content: board([{ id: "t1", athleteId }]),
        sharedWithAthletes: false,
      },
      { authData: coach },
    );
    const g = P.guardianAuth(guardianId);
    const mine = await studio.myRoles({ authData: g });
    expect(mine.roles.map((r) => r.id)).toEqual([shared.id]);
    expect(mine.roles[0]).toMatchObject({
      kind: "board",
      athleteId,
      role: "ST",
      note: "Near post",
    });
    const view = await studio.myRole({ id: shared.id }, { authData: g });
    expect(view.role?.token.athleteId).toBe(athleteId);
    expect(await code(studio.myRole({ id: hidden.id }, { authData: g }))).toBe("not_found");
    expect(await code(studio.studioBoard({ id: shared.id }, { authData: g }))).toBe(
      "permission_denied",
    );
  });
});

describe("studio isolation", () => {
  let B: OpsWorld;
  let boardA: string;
  beforeAll(async () => {
    B = await opsWorld("studiob");
    boardA = (
      await studio.saveStudioBoard(
        {
          idempotencyKey: idem(),
          title: "A's board",
          sportKey: "football",
          teamId: w.u10.id,
          content: board(),
          sharedWithAthletes: false,
        },
        { authData: w.owner },
      )
    ).id;
  });

  it("list: B sees none of A's teams or boards", async () => {
    expect((await studio.studioTeams({ authData: B.owner })).teams.map((t) => t.id)).not.toContain(
      w.u10.id,
    );
    expect(
      (await studio.studioBoards({}, { authData: B.owner })).boards.map((b) => b.id),
    ).not.toContain(boardA);
  });

  it("get / update / archive: B on A's board is not_found", async () => {
    expect(await code(studio.studioBoard({ id: boardA }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        studio.saveStudioBoard(
          {
            idempotencyKey: idem(),
            id: boardA,
            version: 1,
            title: "Hijack",
            sportKey: "football",
            teamId: null,
            content: board(),
            sharedWithAthletes: false,
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        studio.archiveStudioItem(
          { idempotencyKey: idem(), kind: "board", id: boardA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "studio_boards",
      "drills",
      "session_plans",
      "lineups",
      "athlete_medical_status",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    await expect((await getOrm()).em.fork().find(BoardRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
