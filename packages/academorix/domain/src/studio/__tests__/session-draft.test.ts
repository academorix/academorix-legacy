import { describe, expect, it } from "vitest";

import { applyFormation } from "../board-ops";
import {
  contentOf,
  createStudioDocument,
  drainCommitted,
  summarizeBatches,
  undoBatch,
} from "../document";
import { emptyBoardContent, type BoardContent } from "../schema";
import {
  draftBlockInto,
  keepAiDraft,
  readSessionDraft,
  sessionDraftToolInputSchema,
} from "../session-draft";

/*
 * Studio session drafts (`ai.studio.sessionDraft`): the model's tool input is read block by
 * block, drill ops go through applyAiOps, and Keep commits through acceptProposal as one batch
 * with source `ai` whose audit summary carries ids and counts only.
 */

const board = (): BoardContent => applyFormation(emptyBoardContent("field", "football-11"), "433");
const actor = { userId: "usr_coach", name: "Coach Y" };

describe("readSessionDraft", () => {
  it("keeps good blocks, drops bad ones, and skips ops that don't fit", () => {
    const b = board();
    const lw = b.tokens.find((t) => t.slotId === "lw")!;
    const d = readSessionDraft(
      JSON.stringify({
        objectives: " Press high ",
        blocks: [
          {
            phase: "warm_up",
            title: "Rondo 4v1",
            durationMin: 10,
            intensity: 2,
            notes: "Two touch",
          },
          {
            phase: "drill",
            title: "Press the full-back",
            durationMin: 20,
            intensity: 4,
            ops: [
              { op: "move", id: lw.id, x: 80, y: 5 },
              { op: "move", id: "ghost", x: 1, y: 1 },
            ],
          },
          { phase: "nap", title: "x", durationMin: 5, intensity: 1 },
        ],
      }),
      b,
    );
    expect(d.objectives).toBe("Press high");
    expect(d.droppedBlocks).toBe(1);
    expect(d.blocks.map((x) => x.title)).toEqual(["Rondo 4v1", "Press the full-back"]);
    expect(d.blocks[0]).toMatchObject({ ops: [], preview: null, notes: "Two touch" });
    expect(d.blocks[1]!.ops).toEqual([{ op: "move", id: lw.id, x: 80, y: 5 }]);
    expect(d.blocks[1]!.skipped).toBe(1);
    expect(d.blocks[1]!.preview!.tokens.find((t) => t.id === lw.id)!.x).toBe(80);
  });

  it("set / sequence sports get blocks without board ops; junk input is empty", () => {
    const d = readSessionDraft(
      JSON.stringify({
        objectives: "",
        blocks: [
          {
            phase: "drill",
            title: "8 × 50 m",
            durationMin: 15,
            intensity: 3,
            ops: [{ op: "move", id: "a", x: 1, y: 1 }],
          },
        ],
      }),
      null,
    );
    expect(d.blocks[0]).toMatchObject({ ops: [], skipped: 1, preview: null });
    expect(readSessionDraft("nope", board())).toEqual({
      objectives: "",
      blocks: [],
      droppedBlocks: 0,
    });
    expect(sessionDraftToolInputSchema()).toHaveProperty("properties");
  });
});

describe("keepAiDraft", () => {
  it("commits one ai batch through acceptProposal; the audit summary is ids and counts only", () => {
    const b = board();
    const lw = b.tokens.find((t) => t.slotId === "lw")!;
    const doc0 = createStudioDocument(b);
    const kept = keepAiDraft(
      doc0,
      {
        id: "aic_1:1",
        ops: [
          { op: "move", id: lw.id, x: 80, y: 5 },
          { op: "add_token", kind: "ball", label: "Ball", x: 52, y: 34, ref: "ball_one" },
          { op: "add_arrow", type: "pass", fromTokenId: lw.id, toTokenId: null, x: 90, y: 30 },
        ],
      },
      actor,
      "2026-11-12T10:00:00.000Z",
    );
    expect(kept.ok).toBe(true);
    expect(kept.doc.proposals).toEqual([]);
    expect(contentOf(kept.doc).tokens.find((t) => t.id === lw.id)!.x).toBe(80);
    const { batches } = drainCommitted(kept.doc);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ id: "aic_1:1", name: "ai.proposal", source: "ai", actor });
    const [summary] = summarizeBatches(batches);
    expect(summary!.source).toBe("ai");
    expect(summary!.elementIds).toContain(lw.id);
    // Ids and counts only: no labels, notes, positions or names in what the audit gets.
    expect(Object.keys(summary!).sort()).toEqual(
      ["actorId", "byType", "elementIds", "id", "name", "opCount", "source"].sort(),
    );
    expect(JSON.stringify(summary)).not.toContain("Ball");
    // One undo step.
    expect(contentOf(undoBatch(kept.doc))).toEqual(b);
  });

  it("refuses ops that no longer fit and leaves the doc alone", () => {
    const doc0 = createStudioDocument(board());
    const r = keepAiDraft(
      doc0,
      { id: "x", ops: [{ op: "move", id: "ghost", x: 1, y: 1 }] },
      actor,
      "2026-11-12T10:00:00.000Z",
    );
    expect(r).toEqual({ ok: false, doc: doc0 });
  });
});

describe("draftBlockInto (set and sequence builders)", () => {
  it("adds a swim block with the sets its notes spell out", () => {
    const c = emptyBoardContent("sets", null);
    const next = draftBlockInto(c, {
      id: "blk_1",
      title: "Aerobic main set",
      durationMin: 20,
      notes: "8x50 free on 1:00 EN2\nkeep the turns tight\n4x100 IM @1:45",
    })!;
    const added = next.swim!.blocks.at(-1)!;
    expect(added.title).toBe("Aerobic main set");
    expect(added.sets.map((s) => [s.reps, s.distance, s.stroke])).toEqual([
      [8, 50, "free"],
      [4, 100, "im"],
    ]);
    expect(next.swim!.blocks.length).toBe(c.swim!.blocks.length + 1);
  });

  it("adds a timed technique step with the notes as its cue", () => {
    const c = emptyBoardContent("sequence", null);
    const next = draftBlockInto(c, {
      id: "blk_2",
      title: "Front kick drill",
      durationMin: 5,
      notes: "Chamber high",
    })!;
    expect(next.sequence!.steps.at(-1)).toMatchObject({
      technique: "Front kick drill",
      durationSec: 300,
      cue: "Chamber high",
    });
  });

  it("does nothing on a field board", () => {
    expect(
      draftBlockInto(board(), { id: "b", title: "x", durationMin: 5, notes: null }),
    ).toBeNull();
  });
});
