import { emptyBoardContent } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, type OpsWorld } from "../../../../academy/scheduling/test-world";
import {
  BoardDocumentRow,
  BoardRow,
  CurriculumRow,
  DrillRow,
  FormationRow,
  LineupRow,
  MapEventRow,
  PlanRow,
  StudioPropRow,
} from "../modules/boards/models/entities.model";
import { getOrm } from "../../orm";

/*
 * Tenant isolation: tenant B gets zero rows / not_found for tenant A's teams, boards, drills,
 * plans and lineups; RLS is fail-closed and the ORM refuses a tenant query outside withTenant.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const board = () => emptyBoardContent("field", "football-11" as never);

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studioa");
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

  it("live boards (spec 047): B cannot join, load or persist A's board", async () => {
    expect(
      await studio.studioRecordAccess({ type: "board", id: boardA }, { authData: B.owner }),
    ).toEqual({ readable: false, editable: false, version: null });
    expect(await code(studio.studioBoardDocument({ id: boardA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        studio.saveStudioBoardDocument({ id: boardA, update: "AAAA" }, { authData: B.owner }),
      ),
    ).toBe("not_found");
  });

  it("academy formations (row 2.67): B can't list, edit or pick A's formation", async () => {
    const slots = ["gk", "a", "b", "c", "d"].map((id, i) => ({
      id,
      role: "P",
      depth: i / 5,
      lateral: 0.5,
    }));
    const f = await studio.createStudioFormation(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        format: "football-5",
        name: "A's shape",
        area: "full",
        phase: "shape",
        slots,
      },
      { authData: w.owner },
    );
    expect(
      (await studio.studioFormations({}, { authData: B.owner })).formations.map((x) => x.id),
    ).not.toContain(f.id);
    expect(
      await code(
        studio.updateStudioFormation(
          {
            idempotencyKey: idem(),
            id: f.id,
            version: 1,
            name: "Hijack",
            area: "full",
            phase: "shape",
            slots,
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        studio.saveStudioLineup(
          {
            idempotencyKey: idem(),
            title: "Borrowed",
            teamId: B.u10.id,
            eventId: null,
            surfaceId: "football-5",
            sharedWithAthletes: false,
            formationId: f.id,
            slots: slots.map((s) => ({ slotId: s.id, role: s.role, athleteId: null })),
            bench: [],
            captainId: null,
            setPieces: [],
            notes: null,
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("batch audit: B can't record batches on A's board", async () => {
    expect(
      await code(
        studio.recordStudioBoardBatches(
          {
            idempotencyKey: idem(),
            id: boardA,
            batches: [
              {
                id: "x1",
                name: "move",
                source: "user",
                actorId: "",
                opCount: 1,
                byType: { translate: 1 },
                elementIds: [],
              },
            ],
          },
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
      "board_documents",
      "studio_formations",
      "map_events",
      "studio_props",
      "curricula",
    ])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const em = (await getOrm()).em.fork();
    await expect(em.find(BoardRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(DrillRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(PlanRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(LineupRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(BoardDocumentRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(FormationRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(MapEventRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(StudioPropRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(CurriculumRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});

describe("curriculum isolation (row 2.34)", () => {
  let B: OpsWorld;
  let curriculumA: string;
  beforeAll(async () => {
    B = await opsWorld("studiocb");
    curriculumA = (
      await studio.saveStudioCurriculum(
        {
          idempotencyKey: idem(),
          sportKey: "football",
          title: "A programme",
          level: "",
          ageGroup: "",
          status: "draft",
          summary: "",
          units: [{ id: "u1", title: "Week 1", focus: "", drills: [] }],
        },
        { authData: w.owner },
      )
    ).id;
  });

  it("B lists none of A's curricula and gets not_found on A's", async () => {
    expect(
      (await studio.studioCurricula({}, { authData: B.owner })).curricula.map((c) => c.id),
    ).not.toContain(curriculumA);
    expect(await code(studio.studioCurriculum({ id: curriculumA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        studio.archiveStudioCurriculum(
          { idempotencyKey: idem(), id: curriculumA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        studio.planFromCurriculumUnit(
          { idempotencyKey: idem(), id: curriculumA, unitId: "u1", teamId: null },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });
});
