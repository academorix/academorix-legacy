import { emptyBoardContent } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import {
  BoardDocumentRow,
  BoardRow,
  DrillRow,
  FormationTemplateRow,
  LineupRow,
  PlanRow,
} from "./entities";
import { getOrm } from "./orm";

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

  it("formation templates: B can't list, edit or archive A's", async () => {
    const slots = [{ id: "gk", role: "GK", depth: 0.02, lateral: 0.5 }];
    const t = await studio.saveStudioFormationTemplate(
      {
        idempotencyKey: idem(),
        source: "academy",
        format: "football-11",
        name: "A's shape",
        area: "full",
        slots,
      },
      { authData: w.owner },
    );
    expect(
      (await studio.studioFormationTemplates({}, { authData: B.owner })).templates.map((x) => x.id),
    ).not.toContain(t.id);
    expect(
      await code(
        studio.saveStudioFormationTemplate(
          {
            idempotencyKey: idem(),
            id: t.id,
            version: 1,
            format: "football-11",
            name: "Hijack",
            area: "full",
            slots,
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        studio.archiveStudioFormationTemplate(
          { idempotencyKey: idem(), id: t.id },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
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
      "formation_templates",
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
    await expect(em.find(FormationTemplateRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
