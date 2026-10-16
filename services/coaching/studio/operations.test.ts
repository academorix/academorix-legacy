import {
  applyFormation,
  emptyBoardContent,
  formation,
  type BoardContent,
} from "@academorix/domain";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../lib/testing";
import { auditRecorded } from "../../platform/audit/events";
import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";

/*
 * Row 12.11: the operation layer reaches the audit log (one `studio_board.batch_committed` per
 * committed batch — ids and counts only, deduplicated per board + batch), the formation object
 * round-trips on a board (schema v2), and the formation template library (own / academy).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const empty = (): BoardContent => emptyBoardContent("field", "football-11");

const summary = (id: string, name = "move", elementIds = ["p1"]) => ({
  id,
  name,
  source: "user",
  actorId: "usr_ignored",
  opCount: 2,
  byType: { translate: 2 },
  elementIds,
});

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studioops");
});

describe("batch audit", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  beforeEach(() => {
    spy = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
  });
  afterEach(() => spy.mockRestore());

  const batchEvents = () =>
    spy.mock.calls
      .map((c: [{ action: string }]) => c[0])
      .filter((m: { action: string }) => m.action === "studio_board.batch_committed");

  it("a save records one audit event per reported batch, ids and counts only", async () => {
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Pressing shape",
        sportKey: "football",
        teamId: w.u10.id,
        content: empty() as never,
        sharedWithAthletes: false,
      },
      { authData: w.headCoach },
    );
    spy.mockClear();
    await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        id: b.id,
        version: b.version,
        title: b.title,
        sportKey: "football",
        teamId: w.u10.id,
        content: applyFormation(empty(), "433") as never,
        sharedWithAthletes: false,
        batches: [summary("g1", "formation.apply", ["p1", "p2"]), summary("g2")],
      },
      { authData: w.headCoach },
    );
    const events = batchEvents();
    expect(events).toHaveLength(2);
    expect(events[0].dedupeKey).toBe(`studio_board.batch:${b.id}:g1`);
    expect(events[0].actor.userId).toBe(w.headCoach.userID);
    const fields = Object.fromEntries(
      events[0].changes.map((c: { field: string; after: unknown }) => [c.field, c.after]),
    );
    expect(fields).toMatchObject({
      batch: "formation.apply",
      source: "user",
      operations: 2,
      elementIds: ["p1", "p2"],
    });
    // The save itself still names what changed, derived server-side.
    const saved = spy.mock.calls
      .map((c: [{ action: string }]) => c[0])
      .find((m: { action: string }) => m.action === "studio_board.saved");
    expect(saved.changes.find((c: { field: string }) => c.field === "batches").after).toBe(2);
  });

  it("refuses free-text batch names and malformed ids", async () => {
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Names",
        sportKey: "football",
        teamId: w.u10.id,
        content: empty() as never,
        sharedWithAthletes: false,
      },
      { authData: w.headCoach },
    );
    const bad = async (batches: ReturnType<typeof summary>[]) =>
      code(
        studio.recordStudioBoardBatches(
          { idempotencyKey: idem(), id: b.id, batches },
          { authData: w.headCoach },
        ),
      );
    expect(await bad([summary("g1", "Moved Adam to the wing")])).toBe("invalid_argument");
    expect(await bad([summary("g 1")])).toBe("invalid_argument");
    expect(await bad([summary("g1"), summary("g1")])).toBe("invalid_argument");
    expect(await bad([{ ...summary("g1"), byType: { hack: 1 } as never }])).toBe("invalid_argument");
  });

  it("live batches: editors record them, readers and other tenants can't", async () => {
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Live",
        sportKey: "football",
        teamId: w.u10.id,
        content: empty() as never,
        sharedWithAthletes: false,
      },
      { authData: w.headCoach },
    );
    spy.mockClear();
    const r = await studio.recordStudioBoardBatches(
      { idempotencyKey: idem(), id: b.id, batches: [summary("l1"), summary("l2", "undo")] },
      { authData: w.headCoach },
    );
    expect(r.recorded).toBe(2);
    expect(batchEvents()).toHaveLength(2);
    expect(
      await code(
        studio.recordStudioBoardBatches(
          { idempotencyKey: idem(), id: b.id, batches: [summary("l3")] },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    const other = await opsWorld("studioops2");
    expect(
      await code(
        studio.recordStudioBoardBatches(
          { idempotencyKey: idem(), id: b.id, batches: [summary("l4")] },
          { authData: other.owner },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("the formation object on a board (schema v2)", () => {
  it("round-trips the formation object and refuses a slot it doesn't have", async () => {
    const content = applyFormation(empty(), "4231");
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "4-2-3-1",
        sportKey: "football",
        teamId: w.u10.id,
        content: content as never,
        sharedWithAthletes: false,
      },
      { authData: w.headCoach },
    );
    const view = await studio.studioBoard({ id: b.id }, { authData: w.headCoach });
    expect(view.content.schemaVersion).toBe(2);
    expect(view.content.formation).toMatchObject({ templateId: "4231", format: "football-11" });
    const broken = {
      ...content,
      tokens: content.tokens.map((t, i) => (i === 0 ? { ...t, slotId: "nope" } : t)),
    };
    expect(
      await code(
        studio.saveStudioBoard(
          {
            idempotencyKey: idem(),
            id: b.id,
            version: view.version,
            title: view.title,
            sportKey: "football",
            teamId: w.u10.id,
            content: broken as never,
            sharedWithAthletes: false,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("migrates a v1 board stored before the bump when it is read", async () => {
    const v1 = {
      ...empty(),
      schemaVersion: 1,
      formation: undefined,
      formationId: "433",
    };
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Old board",
        sportKey: "football",
        teamId: w.u10.id,
        content: v1 as never,
        sharedWithAthletes: false,
      },
      { authData: w.headCoach },
    );
    expect(b.content.schemaVersion).toBe(2);
    expect(b.content.formation?.templateId).toBe("433");
  });
});

describe("formation templates", () => {
  const slots = formation("433")!.slots.map((s) => ({ ...s }));

  it("a coach saves, edits and archives their own template; others don't see it", async () => {
    const t = await studio.saveStudioFormationTemplate(
      {
        idempotencyKey: idem(),
        format: "football-11",
        name: "4-3-3 high press",
        area: "full",
        slots,
      },
      { authData: w.headCoach },
    );
    expect(t).toMatchObject({ source: "own", canEdit: true, version: 1 });
    expect(t.id).toMatch(/^frm_/);

    const mine = await studio.studioFormationTemplates(
      { format: "football-11" },
      { authData: w.headCoach },
    );
    expect(mine.templates.map((x) => x.id)).toContain(t.id);
    const theirs = await studio.studioFormationTemplates({}, { authData: w.coach });
    expect(theirs.templates.map((x) => x.id)).not.toContain(t.id);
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
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");

    const edited = await studio.saveStudioFormationTemplate(
      {
        idempotencyKey: idem(),
        id: t.id,
        version: 1,
        format: "football-11",
        name: "4-3-3 mid block",
        area: "full",
        slots: slots.slice(0, 10),
      },
      { authData: w.headCoach },
    );
    expect(edited).toMatchObject({ name: "4-3-3 mid block", version: 2 });
    expect(
      await code(
        studio.saveStudioFormationTemplate(
          {
            idempotencyKey: idem(),
            id: t.id,
            version: 1,
            format: "football-11",
            name: "Stale",
            area: "full",
            slots,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("aborted");

    await studio.archiveStudioFormationTemplate(
      { idempotencyKey: idem(), id: t.id },
      { authData: w.headCoach },
    );
    const after = await studio.studioFormationTemplates({}, { authData: w.headCoach });
    expect(after.templates.map((x) => x.id)).not.toContain(t.id);
  });

  it("only academy editors add to the academy library, which every coach reads", async () => {
    expect(
      await code(
        studio.saveStudioFormationTemplate(
          {
            idempotencyKey: idem(),
            source: "academy",
            format: "football-11",
            name: "Club 4-3-3",
            area: "full",
            slots,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
    const t = await studio.saveStudioFormationTemplate(
      {
        idempotencyKey: idem(),
        source: "academy",
        format: "football-11",
        name: "Club 4-3-3",
        area: "full",
        slots,
      },
      { authData: w.owner },
    );
    const seen = await studio.studioFormationTemplates({}, { authData: w.coach });
    const row = seen.templates.find((x) => x.id === t.id)!;
    expect(row).toMatchObject({ source: "academy", canEdit: false });
    expect(await code(studio.studioFormationTemplates({}, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });

  it("validates the shape", async () => {
    const bad = (patch: Record<string, unknown>) =>
      code(
        studio.saveStudioFormationTemplate(
          {
            idempotencyKey: idem(),
            format: "football-11",
            name: "Bad",
            area: "full",
            slots,
            ...patch,
          } as never,
          { authData: w.headCoach },
        ),
      );
    expect(await bad({ format: "quidditch" })).toBe("invalid_argument");
    expect(await bad({ area: "everywhere" })).toBe("invalid_argument");
    expect(await bad({ slots: [] })).toBe("invalid_argument");
    expect(await bad({ name: "" })).toBe("invalid_argument");
    expect(await bad({ slots: [{ id: "a", role: "GK", depth: 2, lateral: 0.5 }] })).toBe(
      "invalid_argument",
    );
  });
});

describe("board readers (Activity mentions on a board)", () => {
  it("answers nothing for a caller who can't read the board", async () => {
    const b = await studio.saveStudioBoard(
      {
        idempotencyKey: idem(),
        title: "Private",
        sportKey: "football",
        teamId: null,
        content: empty() as never,
        sharedWithAthletes: false,
      },
      { authData: w.headCoach },
    );
    expect(
      await studio.studioRecordReaders(
        { type: "board", id: b.id, userIds: [w.coach.userID] },
        { authData: w.coach },
      ),
    ).toEqual({ userIds: [] });
    const other = await opsWorld("studioops3");
    expect(
      await studio.studioRecordReaders(
        { type: "board", id: b.id, userIds: [w.headCoach.userID] },
        { authData: other.owner },
      ),
    ).toEqual({ userIds: [] });
    expect(
      await studio.studioRecordReaders(
        { type: "lineup", id: b.id, userIds: [w.headCoach.userID] },
        { authData: w.headCoach },
      ),
    ).toEqual({ userIds: [] });
  });
});
