import { applyFormation, emptyBoardContent, type BoardContent } from "@academorix/domain";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../../../../../../lib/testing";
import { auditRecorded } from "../../../../../../../platform/audit/events";
import { opsWorld, type OpsWorld } from "../../../../../../../academy/scheduling/test-world";

/*
 * Row 12.11: the operation layer reaches the audit log (one `studio_board.batch_committed` per
 * committed batch — ids and counts only, deduplicated per board + batch), from a save or, on a
 * Live Board, from `recordStudioBoardBatches`.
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
    expect(await bad([{ ...summary("g1"), byType: { hack: 1 } as never }])).toBe(
      "invalid_argument",
    );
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
