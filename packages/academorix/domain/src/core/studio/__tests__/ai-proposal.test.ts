import { describe, expect, it } from "vitest";

import {
  applyAiOps,
  STUDIO_AI_REASON_MAX,
  StudioAiOpSchema,
  StudioAiProposalSchema,
  trimAiReasons,
} from "../ai-proposal";
import { applyFormation } from "../board-ops";
import { BoardContentSchema, emptyBoardContent, type BoardContent } from "../schema";
import { surface } from "../surfaces";

/*
 * Row 12.12 (plan §77): AI proposals are typed ops on the structured board. Invalid or
 * unknown targets are skipped, coordinates clamped, and the result always saves.
 */

const board = (): BoardContent => applyFormation(emptyBoardContent("field", "football-11"), "433");

describe("applyAiOps", () => {
  it("moves, relabels and instructs existing tokens", () => {
    const b = board();
    const lw = b.tokens.find((t) => t.slotId === "lw")!;
    const r = applyAiOps(b, [
      { op: "move", id: lw.id, x: 70, y: 3 },
      { op: "relabel", id: lw.id, label: "Winger" },
      { op: "instruct", id: lw.id, note: "Stay wide, attack the back post" },
    ]);
    const t = r.content.tokens.find((x) => x.id === lw.id)!;
    expect([t.x, t.y, t.label, t.note]).toEqual([
      70,
      3,
      "Winger",
      "Stay wide, attack the back post",
    ]);
    expect(r.applied).toHaveLength(3);
    expect(r.skipped).toBe(0);
  });

  it("keeps a reason on each applied change, for the coach to read beside it", () => {
    const b = board();
    const lw = b.tokens.find((t) => t.slotId === "lw")?.id ?? "";
    const r = applyAiOps(b, [
      { op: "move", id: lw, x: 60, y: 5, reason: "Closer to the second pressing player" },
      { op: "relabel", id: lw, label: "Winger" },
    ]);
    expect(r.applied.map((o) => o.reason)).toEqual([
      "Closer to the second pressing player",
      undefined,
    ]);
    for (const o of StudioAiOpSchema.def.options) expect(Object.keys(o.shape)).toContain("reason");
    // A reason past 120 characters doesn't fit the tool's schema (the service trims it first).
    expect(applyAiOps(b, [{ op: "remove", id: lw, reason: "x".repeat(121) }]).skipped).toBe(1);
    expect(trimAiReasons([{ op: "remove", id: lw, reason: ` ${"x".repeat(130)} ` }])).toEqual([
      { op: "remove", id: lw, reason: "x".repeat(STUDIO_AI_REASON_MAX) },
    ]);
    expect(trimAiReasons([{ op: "remove", id: lw, reason: 7 }, "junk"])).toEqual([
      { op: "remove", id: lw },
      "junk",
    ]);
  });

  it("skips malformed ops and unknown ids, and clamps to the surface", () => {
    const b = board();
    const box = surface("football-11").viewBox;
    const r = applyAiOps(b, [
      { op: "move", id: "nope", x: 1, y: 1 },
      { op: "teleport" },
      "garbage",
      { op: "add_token", kind: "opponent", label: "X", x: 9_999, y: -9_999 },
    ]);
    expect(r.skipped).toBe(3);
    const added = r.content.tokens.at(-1)!;
    expect(added.kind).toBe("opponent");
    expect(added.x).toBe(box.x + box.w);
    expect(added.y).toBe(box.y);
    expect(BoardContentSchema.safeParse(r.content).success).toBe(true);
  });

  it("adds arrows between tokens, removes elements and adds a step", () => {
    const b = board();
    const [a, c] = [b.tokens[1]!, b.tokens[2]!];
    const r = applyAiOps(b, [
      { op: "add_arrow", type: "pass", fromTokenId: a.id, toTokenId: c.id },
      {
        op: "add_step",
        label: "Overlap",
        moves: [
          { id: a.id, x: 40, y: 20 },
          { id: "ghost", x: 1, y: 1 },
        ],
      },
      { op: "remove", id: c.id },
    ]);
    expect(r.applied).toHaveLength(3);
    expect(r.content.arrows).toHaveLength(1);
    // Removing the target token detaches the arrow's end.
    expect(r.content.arrows[0]!.toTokenId).toBeNull();
    expect(r.content.frames.at(-1)!.positions).toEqual({ [a.id]: { x: 40, y: 20 } });
    expect(r.content.tokens.some((t) => t.id === c.id)).toBe(false);
  });

  it("builds a multi-step drill in one proposal: new tokens are named by ref in later ops", () => {
    const b = board();
    const lw = b.tokens.find((t) => t.slotId === "lw")!;
    const ops = [
      { op: "add_token", kind: "opponent", label: "D", x: 80, y: 30, ref: "def" },
      { op: "add_token", kind: "ball", label: "", x: 60, y: 10, ref: "ball" },
      { op: "add_arrow", type: "run", fromTokenId: lw.id, toTokenId: "def" },
      { op: "add_step", label: "1", moves: [{ id: "ball", x: 70, y: 5 }] },
      {
        op: "add_step",
        label: "2",
        moves: [
          { id: "def", x: 75, y: 20 },
          { id: lw.id, x: 85, y: 8 },
        ],
      },
      { op: "instruct", id: "def", note: "Press the winger" },
    ];
    const r = applyAiOps(b, ops);
    expect(r.skipped).toBe(0);
    const def = r.content.tokens.find((t) => t.kind === "opponent")!;
    const ball = r.content.tokens.find((t) => t.kind === "ball")!;
    expect(def.id).not.toBe("def");
    expect(def.note).toBe("Press the winger");
    expect(r.content.arrows.at(-1)!.toTokenId).toBe(def.id);
    expect(r.content.frames.slice(-2).map((f) => Object.keys(f.positions))).toEqual([
      [ball.id],
      [def.id, lw.id],
    ]);
    // Apply replays the proposal's ops (refs kept) and lands on the same board.
    expect(r.applied).toEqual(ops);
    expect(applyAiOps(b, r.applied).content).toEqual(r.content);
  });

  it("a ref never shadows an existing id, and an unknown ref is skipped", () => {
    const b = board();
    const first = b.tokens[0]!;
    const r = applyAiOps(b, [
      { op: "add_token", kind: "player", label: "N", x: 10, y: 10, ref: first.id },
      { op: "move", id: first.id, x: 5, y: 5 },
      { op: "move", id: "never_added", x: 5, y: 5 },
    ]);
    expect(r.skipped).toBe(1);
    expect(r.content.tokens.find((t) => t.id === first.id)!.x).toBe(5);
  });

  it("changes formation and skips an unknown one", () => {
    const r = applyAiOps(board(), [
      { op: "formation", formationId: "442", side: "home" },
      { op: "formation", formationId: "no-such", side: "home" },
    ]);
    expect(r.content.formationId).toBe("442");
    expect(r.skipped).toBe(1);
  });

  it("is a no-op on a non-field board", () => {
    const b = emptyBoardContent("sets", null);
    const r = applyAiOps(b, [{ op: "add_token", kind: "player", label: "A", x: 1, y: 1 }]);
    expect(r.content).toBe(b);
    expect(r.skipped).toBe(1);
  });

  it("the proposal schema caps the op count", () => {
    const ops = Array.from({ length: 41 }, () => ({ op: "remove", id: "p1" }));
    expect(StudioAiProposalSchema.safeParse({ summary: "x", ops }).success).toBe(false);
  });
});
