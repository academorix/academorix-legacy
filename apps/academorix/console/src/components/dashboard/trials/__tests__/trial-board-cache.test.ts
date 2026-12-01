import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { TrialBoard, TrialCandidateView } from "@academorix/api";

import { patchWithRollback } from "#components/platform/optimistic-model.ts";
import { applyTrialMove, TRIAL_BOARD_CARDS } from "../move-rules.ts";

const card = (id: string, status: string) =>
  ({ id, status, decision: null }) as unknown as TrialCandidateView;
const board = {
  slots: [],
  candidates: [card("tcd_a", "invited"), card("tcd_b", "attended")],
} as unknown as TrialBoard;

describe("trial board on the shared optimistic primitive (ACA-167)", () => {
  it("a drop patches only the dropped card in the cached board", () => {
    const { next } = patchWithRollback(
      TRIAL_BOARD_CARDS.items(board),
      TRIAL_BOARD_CARDS.idOf,
      "tcd_a",
      (c) => applyTrialMove(c, { kind: "attend" }),
    );
    const patched = TRIAL_BOARD_CARDS.withItems(board, next);
    assert.equal(patched.candidates[0]!.status, "attended");
    assert.equal(patched.candidates[1], board.candidates[1]);
    assert.equal(board.candidates[0]!.status, "invited", "the cached value is not mutated");
  });

  it("a refused write rolls the card back and keeps other changes that landed meanwhile", () => {
    const { next, rollback } = patchWithRollback(
      TRIAL_BOARD_CARDS.items(board),
      TRIAL_BOARD_CARDS.idOf,
      "tcd_b",
      (c) => applyTrialMove(c, { kind: "decide", decision: "offer" }),
    );
    // Another card changed (a refresh landed) while the write was in flight.
    const meanwhile = next.map((c) => (c.id === "tcd_a" ? { ...c, status: "attended" } : c));
    const after = TRIAL_BOARD_CARDS.withItems(
      board,
      rollback(meanwhile as readonly TrialCandidateView[]),
    );
    assert.equal(after.candidates.find((c) => c.id === "tcd_b")!.decision, null);
    assert.equal(after.candidates.find((c) => c.id === "tcd_a")!.status, "attended");
  });
});
