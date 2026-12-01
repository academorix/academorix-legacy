import { emptyBoardContent, type BoardContent } from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { files, studio } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";
import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, actions and
 * queries) must not change, pinned on the hand-written endpoints BEFORE the move and run again
 * after it. For the 11 declarable endpoints (studioBoards, studioCurricula, studioCurriculum,
 * studioDrills, studioFormations, studioLineups, studioPlans, studioProps, forkStudioDrill,
 * tagMapEvent, archiveStudioProp):
 *   - the staff-only rule stays in each body: a guardian is refused with the same code;
 *   - a read's answer shape (the top-level keys) and that a saved item shows;
 *   - a write's idempotent replay: the same key twice gives the same answer, the state moves
 *     once, the audit lines carry that key (action and target type checked).
 * Volatile fields (ids, times) are never compared across runs.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const spyAudit = () => vi.spyOn(auditRecorded, "publish");
let audit: ReturnType<typeof spyAudit>;
/** The audit lines recorded under one idempotency key: [action, target type]. */
const auditOf = (key: string) =>
  audit.mock.calls
    .map(([m]) => m)
    .filter((m) => m.idempotencyKey === key)
    .map((m) => [m.action, m.target.type]);

const keys = (o: object) => Object.keys(o).sort();

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studiodecl");
  audit = spyAudit();
});
afterAll(() => audit.mockRestore());

const board = (): BoardContent => emptyBoardContent("field", "football-11" as never);

const drillDraft = {
  title: "Order rondo",
  category: "technical",
  objective: "Quick passing under pressure",
  durationMin: 12,
  intensity: 3,
  minPlayers: 6,
  maxPlayers: 10,
  equipment: ["cones"],
  coachingPoints: ["Body open"],
  tags: ["passing"],
  ageGroups: ["U10"],
};

const slots = ["gk", "d1", "d2", "m1", "f1"].map((id, i) => ({
  id,
  role: i === 0 ? "GK" : "P",
  depth: i === 0 ? 0.02 : 0.3,
  lateral: i === 0 ? 0.5 : i / 5,
}));

/** A clean prop image upload by `who` (the local scan runs inline). */
async function image(who: AuthData): Promise<string> {
  const bytes = Buffer.from("png-bytes");
  const mime = "image/png";
  const purpose = "studio_prop_image";
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "prop.png", mime, sizeBytes: bytes.length },
    { authData: who },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, bytes, { contentType: mime });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: who });
  await onFileUploaded({
    version: 1,
    dedupeKey: `x-${up.file.id}`,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime,
    sizeBytes: bytes.length,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

describe("the eight reads: staff only, answer shape, a saved item shows", () => {
  let boardId = "";
  let curriculumId = "";
  let drillId = "";
  let formationId = "";
  let lineupId = "";
  let planId = "";
  let propId = "";

  beforeAll(async () => {
    boardId = (
      await studio.saveStudioBoard(
        {
          idempotencyKey: idem(),
          title: "Order board",
          sportKey: "football",
          teamId: w.u10.id,
          content: board(),
          sharedWithAthletes: false,
        },
        { authData: w.headCoach },
      )
    ).id;
    curriculumId = (
      await studio.saveStudioCurriculum(
        {
          idempotencyKey: idem(),
          sportKey: "football",
          title: "Order programme",
          level: "",
          ageGroup: "",
          status: "draft",
          summary: "",
          units: [{ id: "u1", title: "Week 1", focus: "", drills: [] }],
        },
        { authData: w.owner },
      )
    ).id;
    drillId = (
      await studio.saveStudioDrill(
        { idempotencyKey: idem(), sportKey: "football", ...drillDraft },
        { authData: w.headCoach },
      )
    ).id;
    formationId = (
      await studio.createStudioFormation(
        {
          idempotencyKey: idem(),
          sportKey: "football",
          format: "football-5",
          name: "Order diamond",
          area: "full",
          phase: "shape",
          slots,
        },
        { authData: w.headCoach },
      )
    ).id;
    lineupId = (
      await studio.saveStudioLineup(
        {
          idempotencyKey: idem(),
          title: "Order XI",
          teamId: w.u10.id,
          eventId: null,
          surfaceId: null,
          sharedWithAthletes: false,
          formationId: null,
          slots: [],
          bench: [w.u10.athletes[0]!],
          captainId: null,
          setPieces: [],
          notes: null,
        },
        { authData: w.headCoach },
      )
    ).id;
    planId = (
      await studio.saveStudioPlan(
        {
          idempotencyKey: idem(),
          title: "Order plan",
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
          ],
        },
        { authData: w.headCoach },
      )
    ).id;
    propId = (
      await studio.createStudioProp(
        {
          idempotencyKey: idem(),
          kind: "ball",
          name: "Order ball",
          imageFileId: await image(w.coach),
        },
        { authData: w.coach },
      )
    ).id;
  });

  it("a guardian is refused every read with permission_denied", async () => {
    const as = { authData: w.guardian };
    expect(await code(studio.studioBoards({}, as))).toBe("permission_denied");
    expect(await code(studio.studioCurricula({}, as))).toBe("permission_denied");
    expect(await code(studio.studioCurriculum({ id: curriculumId }, as))).toBe("permission_denied");
    expect(await code(studio.studioDrills({}, as))).toBe("permission_denied");
    expect(await code(studio.studioFormations({}, as))).toBe("permission_denied");
    expect(await code(studio.studioLineups({}, as))).toBe("permission_denied");
    expect(await code(studio.studioPlans({}, as))).toBe("permission_denied");
    expect(await code(studio.studioProps(as))).toBe("permission_denied");
  });

  it("studioBoards, studioDrills, studioFormations, studioLineups, studioPlans, studioProps: top-level key and the saved item", async () => {
    const as = { authData: w.headCoach };
    const boards = await studio.studioBoards({ teamId: w.u10.id }, as);
    expect(keys(boards)).toEqual(["boards"]);
    expect(boards.boards.map((b) => b.id)).toContain(boardId);
    const drills = await studio.studioDrills({}, as);
    expect(keys(drills)).toEqual(["drills"]);
    expect(drills.drills.find((d) => d.id === drillId)).toMatchObject({
      source: "own",
      canEdit: true,
    });
    const formations = await studio.studioFormations({ sportKey: "football" }, as);
    expect(keys(formations)).toEqual(["formations"]);
    expect(formations.formations.map((f) => f.id)).toContain(formationId);
    const lineups = await studio.studioLineups({ teamId: w.u10.id }, as);
    expect(keys(lineups)).toEqual(["lineups"]);
    expect(lineups.lineups.map((l) => l.id)).toContain(lineupId);
    const plans = await studio.studioPlans({ teamId: w.u10.id }, as);
    expect(keys(plans)).toEqual(["plans"]);
    expect(plans.plans.map((p) => p.id)).toContain(planId);
    const props = await studio.studioProps(as);
    expect(keys(props)).toEqual(["props"]);
    expect(props.props.map((p) => p.id)).toContain(propId);
  });

  it("studioCurricula and studioCurriculum: the list, the view and an unknown id", async () => {
    const as = { authData: w.owner };
    const list = await studio.studioCurricula({}, as);
    expect(keys(list)).toEqual(["curricula"]);
    expect(list.curricula.map((c) => c.id)).toContain(curriculumId);
    const one = await studio.studioCurriculum({ id: curriculumId }, as);
    expect(one).toMatchObject({ id: curriculumId, title: "Order programme" });
    expect(one.content.units).toHaveLength(1);
    expect(await code(studio.studioCurriculum({ id: newPublicId("curriculum") }, as))).toBe(
      "not_found",
    );
  });
});

describe("forkStudioDrill", () => {
  it("staff only; the replay returns the same copy and copies once", async () => {
    const academy = await studio.saveStudioDrill(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        source: "academy",
        ...drillDraft,
        title: "Order academy drill",
      },
      { authData: w.owner },
    );
    const key = idem();
    expect(
      await code(
        studio.forkStudioDrill({ idempotencyKey: key, id: academy.id }, { authData: w.guardian }),
      ),
    ).toBe("permission_denied");
    expect(auditOf(key)).toEqual([]);
    const first = await studio.forkStudioDrill(
      { idempotencyKey: key, id: academy.id },
      { authData: w.coach },
    );
    const again = await studio.forkStudioDrill(
      { idempotencyKey: key, id: academy.id },
      { authData: w.coach },
    );
    expect(again).toEqual(first);
    expect(first).toMatchObject({
      source: "own",
      ownerUserId: w.coach.userID,
      title: "Order academy drill",
      canEdit: true,
    });
    const mine = (await studio.studioDrills({}, { authData: w.coach })).drills.filter(
      (d) => d.title === "Order academy drill" && d.source === "own",
    );
    expect(mine).toHaveLength(1);
    expect(auditOf(key)).toEqual([["drill.saved", "drill"]]);
    expect(
      await code(
        studio.forkStudioDrill(
          { idempotencyKey: idem(), id: newPublicId("drill") },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("tagMapEvent", () => {
  it("staff only; the replay returns the same event and tags once", async () => {
    const session = newPublicId("event");
    const body = {
      idempotencyKey: idem(),
      teamId: w.u10.id,
      sessionId: session,
      athleteId: w.u10.athletes[0]!,
      kind: "shot",
      from: { x: 0.5, y: 0.05 },
      target: "on_target",
      result: "success" as const,
      t: 60_000,
      period: 1,
    };
    expect(await code(studio.tagMapEvent(body, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    expect(auditOf(body.idempotencyKey)).toEqual([]);
    const first = await studio.tagMapEvent(body, { authData: w.owner });
    const again = await studio.tagMapEvent(body, { authData: w.owner });
    expect(again).toEqual(first);
    expect(first).toMatchObject({ kind: "shot", result: "success", voided: false });
    const { maps } = await studio.teamEventMap({ teamId: w.u10.id }, { authData: w.owner });
    expect(maps[0]!.events.filter((e) => e.sessionId === session)).toHaveLength(1);
    // today's hand code records no audit line for a tag; a conversion must not add or drop one
    expect(auditOf(body.idempotencyKey)).toEqual([]);
  });
});

describe("archiveStudioProp", () => {
  it("staff only; the replay answers the same and archives once", async () => {
    const prop = await studio.createStudioProp(
      {
        idempotencyKey: idem(),
        kind: "cones",
        name: "Order cones",
        imageFileId: await image(w.coach),
      },
      { authData: w.coach },
    );
    const key = idem();
    expect(
      await code(
        studio.archiveStudioProp({ idempotencyKey: key, id: prop.id }, { authData: w.guardian }),
      ),
    ).toBe("permission_denied");
    expect(auditOf(key)).toEqual([]);
    const first = await studio.archiveStudioProp(
      { idempotencyKey: key, id: prop.id },
      { authData: w.coach },
    );
    const again = await studio.archiveStudioProp(
      { idempotencyKey: key, id: prop.id },
      { authData: w.coach },
    );
    expect(first).toEqual({ archived: true });
    expect(again).toEqual(first);
    expect((await studio.studioProps({ authData: w.owner })).props.map((p) => p.id)).not.toContain(
      prop.id,
    );
    expect(auditOf(key)).toEqual([["studio_prop.archived", "studio_prop"]]);
    // a second call under a new key finds nothing to archive
    expect(
      await code(
        studio.archiveStudioProp({ idempotencyKey: idem(), id: prop.id }, { authData: w.coach }),
      ),
    ).toBe("not_found");
  });
});
