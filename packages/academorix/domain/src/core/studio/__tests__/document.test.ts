import { describe, expect, it } from "vitest";

import {
  MAX_BATCH_SUMMARIES,
  acceptProposal,
  commitBatch,
  extendBatch,
  isBatchName,
  sealBatch,
  summarizeBatches,
  contentOf,
  createStudioDocument,
  diffContent,
  drainCommitted,
  dropCommitted,
  markSynced,
  opElementIds,
  previewProposal,
  proposeBatch,
  receiveRemote,
  redoBatch,
  rejectProposal,
  resolveConflict,
  summarizeBatch,
  undoBatch,
  type OperationBatch,
} from "../document";
import { emptyBoardContent, type BoardContent } from "../schema";

// ================================================================================
// Test helpers
// ================================================================================

const token = (
  id: string,
  x: number,
  y: number,
  extra: Partial<BoardContent["tokens"][number]> = {},
) => ({
  id,
  layerId: "players",
  kind: "player" as const,
  athleteId: null,
  label: id,
  number: null,
  role: null,
  slotId: null,
  x,
  y,
  note: null,
  ...extra,
});

const board = (patch: Partial<BoardContent> = {}): BoardContent => ({
  ...emptyBoardContent("field", "football-11"),
  ...patch,
});

const batch = (
  id: string,
  name: string,
  ops: OperationBatch["ops"],
  opts: Partial<OperationBatch> = {},
): OperationBatch => ({
  id,
  name,
  ops,
  actor: { userId: "usr_test", name: "Test Coach" },
  source: "user",
  reason: null,
  at: "2026-10-14T10:00:00Z",
  ...opts,
});

// ================================================================================
// Tests
// ================================================================================

describe("StudioDocument", () => {
  describe("commitBatch", () => {
    it("a batch of 3 ops is one undo step", () => {
      let doc = createStudioDocument(board());
      const b = batch("b1", "add tokens", [
        { type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] },
        { type: "add", elements: [{ el: "token", ...token("t2", 5, 0) }] },
        { type: "add", elements: [{ el: "token", ...token("t3", 10, 0) }] },
      ]);

      doc = commitBatch(doc, b);
      expect(contentOf(doc).tokens).toHaveLength(3);
      expect(doc.committed).toHaveLength(1);
      expect(doc.committed[0]).toBe(b);

      // Undo restores the board exactly
      doc = undoBatch(doc);
      expect(contentOf(doc).tokens).toHaveLength(0);

      // Redo re-applies it
      doc = redoBatch(doc);
      expect(contentOf(doc).tokens).toHaveLength(3);
      expect(contentOf(doc).tokens.map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
    });

    it("an empty batch changes nothing and is not in committed", () => {
      let doc = createStudioDocument(board());
      const b = batch("b1", "empty", []);

      doc = commitBatch(doc, b);
      expect(contentOf(doc).tokens).toHaveLength(0);
      expect(doc.committed).toHaveLength(0);
      expect(doc.history.revision).toBe(0);
    });

    it("records edited elements for each op", () => {
      let doc = createStudioDocument(board());
      const b = batch("b1", "move players", [
        { type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] },
        { type: "translate", ids: ["t1"], dx: 5, dy: 5 },
      ]);

      doc = commitBatch(doc, b);
      expect(doc.edited["t1"]).toBe("b1");
    });
  });

  describe("undo/redo across remote updates", () => {
    it("undo restores local edit, preserves remote changes", () => {
      // Local: move p1
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0)] }));
      const b = batch("b1", "move p1", [{ type: "translate", ids: ["p1"], dx: 10, dy: 0 }]);
      doc = commitBatch(doc, b);
      expect(contentOf(doc).tokens[0]).toMatchObject({ x: 10, y: 0 });

      // Remote: add p2, move p3
      const remote = board({
        tokens: [token("p1", 10, 0), token("p2", 5, 5), token("p3", 20, 20)],
      });
      const result = receiveRemote(doc, remote);
      doc = result.doc;
      expect(
        contentOf(doc)
          .tokens.map((t) => t.id)
          .sort(),
      ).toEqual(["p1", "p2", "p3"]);

      // Undo: p1 goes back, p2/p3 stay
      doc = undoBatch(doc);
      expect(contentOf(doc).tokens.find((t) => t.id === "p1")).toMatchObject({ x: 0, y: 0 });
      expect(contentOf(doc).tokens.find((t) => t.id === "p2")).toMatchObject({ x: 5, y: 5 });
      expect(contentOf(doc).tokens.find((t) => t.id === "p3")).toMatchObject({ x: 20, y: 20 });
    });
  });

  describe("conflicts", () => {
    it("local update vs remote delete yields conflict", () => {
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0, { label: "Player 1" })] }));
      const b = batch("b1", "edit label", [
        { type: "update", id: "p1", patch: { label: "Striker" } },
      ]);
      doc = commitBatch(doc, b);

      // Remote deletes p1
      const remote = board({ tokens: [] });
      const result = receiveRemote(doc, remote);

      expect(result.conflicts).toHaveLength(1);
      const c = result.conflicts[0]!;
      expect(c.kind).toBe("deleted_remotely");
      expect(c.elementId).toBe("p1");
      expect(c.batchId).toBe("b1");
      expect(c.element).toMatchObject({ el: "token", id: "p1", label: "Striker" });
    });

    it("resolveConflict restore adds element back", () => {
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0, { label: "Player 1" })] }));
      const b = batch("b1", "edit", [{ type: "update", id: "p1", patch: { label: "Striker" } }]);
      doc = commitBatch(doc, b);

      const remote = board({ tokens: [] });
      const result = receiveRemote(doc, remote);
      doc = result.doc;
      const conflict = result.conflicts[0]!;

      const restoreBatch = batch("b2", "restore p1", [], { source: "user" });
      doc = resolveConflict(doc, conflict, "restore", restoreBatch);
      expect(contentOf(doc).tokens).toHaveLength(1);
      expect(contentOf(doc).tokens[0]).toMatchObject({ id: "p1", label: "Striker" });
      expect(doc.committed).toHaveLength(2);
    });

    it("resolveConflict accept leaves deleted and clears edited", () => {
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0)] }));
      const b = batch("b1", "edit", [{ type: "update", id: "p1", patch: { label: "Striker" } }]);
      doc = commitBatch(doc, b);

      const remote = board({ tokens: [] });
      const result = receiveRemote(doc, remote);
      doc = result.doc;

      const conflict = result.conflicts[0]!;
      doc = resolveConflict(doc, conflict, "accept", batch("b2", "accept", []));
      expect(contentOf(doc).tokens).toHaveLength(0);
      expect(doc.edited["p1"]).toBeUndefined();
    });

    it("a local deletion that the remote also made is NOT a conflict", () => {
      // Local: delete p1
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0), token("p2", 5, 5)] }));
      const b = batch("b1", "delete", [{ type: "remove", ids: ["p1"] }]);
      doc = commitBatch(doc, b);

      // Remote also deleted p1
      const remote = board({ tokens: [token("p2", 5, 5)] });
      const result = receiveRemote(doc, remote);
      expect(result.conflicts).toHaveLength(0);
    });

    it("an element only the remote touched is not a conflict", () => {
      // Local: edit p1
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0), token("p2", 5, 5)] }));
      const b = batch("b1", "edit", [{ type: "update", id: "p1", patch: { label: "Striker" } }]);
      doc = commitBatch(doc, b);

      // Remote edits p2 (not in local edited)
      const remote = board({
        tokens: [token("p1", 0, 0), token("p2", 5, 5, { label: "Midfielder" })],
      });
      const result = receiveRemote(doc, remote);
      expect(result.conflicts).toHaveLength(0);
    });

    it("markSynced clears edited, then same remote yields no conflict", () => {
      let doc = createStudioDocument(board({ tokens: [token("p1", 0, 0)] }));
      const b = batch("b1", "edit", [{ type: "update", id: "p1", patch: { label: "Striker" } }]);
      doc = commitBatch(doc, b);
      expect(doc.edited["p1"]).toBe("b1");

      doc = markSynced(doc);
      expect(doc.edited).toEqual({});

      // Remote deletes p1 (would have been a conflict before markSynced)
      const remote = board({ tokens: [] });
      const result = receiveRemote(doc, remote);
      expect(result.conflicts).toHaveLength(0);
    });
  });

  describe("drainCommitted and summarizeBatch", () => {
    it("drainCommitted returns batches in order and empties the list", () => {
      let doc = createStudioDocument(board());
      const b1 = batch("b1", "add t1", [
        { type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] },
      ]);
      const b2 = batch("b2", "add t2", [
        { type: "add", elements: [{ el: "token", ...token("t2", 5, 5) }] },
      ]);

      doc = commitBatch(doc, b1);
      doc = commitBatch(doc, b2);
      expect(doc.committed).toHaveLength(2);

      const { doc: newDoc, batches } = drainCommitted(doc);
      expect(batches).toHaveLength(2);
      expect(batches[0]).toBe(b1);
      expect(batches[1]).toBe(b2);
      expect(newDoc.committed).toHaveLength(0);
    });

    it("summarizeBatch has opCount, byType, and sorted unique elementIds", () => {
      const b = batch("b1", "multi", [
        { type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] },
        { type: "add", elements: [{ el: "token", ...token("t2", 5, 5) }] },
        { type: "translate", ids: ["t1", "t2"], dx: 1, dy: 0 },
        { type: "update", id: "t1", patch: { label: "Striker" } },
      ]);

      const summary = summarizeBatch(b);
      expect(summary.id).toBe("b1");
      expect(summary.name).toBe("multi");
      expect(summary.opCount).toBe(4);
      expect(summary.byType).toEqual({ add: 2, translate: 1, update: 1 });
      expect(summary.elementIds).toEqual(["t1", "t2"]);
    });

    it("summary contains no label/note/athlete id (audit-safe)", () => {
      const b = batch("b1", "edit", [
        {
          type: "add",
          elements: [
            {
              el: "token",
              ...token("t1", 0, 0, { label: "Sensitive Label", athleteId: "ath_123" }),
            },
          ],
        },
      ]);

      const summary = summarizeBatch(b);
      const json = JSON.stringify(summary);

      // Summary only has ids and counts, never labels or athlete ids
      expect(json).not.toContain("Sensitive Label");
      expect(json).not.toContain("ath_123");
      expect(summary.elementIds).toContain("t1");
    });
  });

  describe("AI proposals", () => {
    it("proposeBatch with source 'user' throws", () => {
      const doc = createStudioDocument(board());
      const b = batch("p1", "proposal", [], { source: "user" });
      expect(() => proposeBatch(doc, b)).toThrow("proposals must have source ai");
    });

    it("valid ai proposal does not change contentOf until acceptProposal", () => {
      let doc = createStudioDocument(board());
      const b = batch(
        "p1",
        "add token",
        [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }],
        {
          source: "ai",
        },
      );

      doc = proposeBatch(doc, b);
      expect(doc.proposals).toHaveLength(1);
      expect(contentOf(doc).tokens).toHaveLength(0); // Not applied yet

      const actor = { userId: "usr_human", name: "Human Coach" };
      const result = acceptProposal(doc, "p1", actor, "2026-10-14T11:00:00Z");
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("acceptProposal should succeed");

      doc = result.doc;
      expect(contentOf(doc).tokens).toHaveLength(1);
      expect(doc.committed[0]!.source).toBe("ai");
      expect(doc.committed[0]!.actor.userId).toBe("usr_human");
      expect(doc.proposals).toHaveLength(0);
    });

    it("acceptProposal commits with source 'ai' and the human actor, and is one undo step", () => {
      let doc = createStudioDocument(board());
      const b = batch(
        "p1",
        "add",
        [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }],
        {
          source: "ai",
        },
      );
      doc = proposeBatch(doc, b);

      const result = acceptProposal(
        doc,
        "p1",
        { userId: "usr_human", name: "Human" },
        "2026-10-14T11:00:00Z",
      );
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("Should be ok");

      doc = result.doc;
      expect(contentOf(doc).tokens).toHaveLength(1);

      // Undo removes it
      doc = undoBatch(doc);
      expect(contentOf(doc).tokens).toHaveLength(0);

      // Redo adds it back
      doc = redoBatch(doc);
      expect(contentOf(doc).tokens).toHaveLength(1);
    });

    it("acceptProposal on invalid proposal returns error and board unchanged", () => {
      let doc = createStudioDocument(board());
      // Token on a missing layer
      const b = batch(
        "p1",
        "bad add",
        [
          {
            type: "add",
            elements: [{ el: "token", ...token("t1", 0, 0), layerId: "missing_layer" }],
          },
        ],
        { source: "ai" },
      );
      doc = proposeBatch(doc, b);

      const before = contentOf(doc);
      const result = acceptProposal(
        doc,
        "p1",
        { userId: "usr_human", name: "Human" },
        "2026-10-14T11:00:00Z",
      );

      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("acceptProposal should fail");
      expect(result.error).toContain("missing layer");
      expect(contentOf(doc)).toEqual(before);
    });

    it("rejectProposal removes the proposal", () => {
      let doc = createStudioDocument(board());
      const b = batch(
        "p1",
        "add",
        [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }],
        {
          source: "ai",
        },
      );
      doc = proposeBatch(doc, b);
      expect(doc.proposals).toHaveLength(1);

      doc = rejectProposal(doc, "p1");
      expect(doc.proposals).toHaveLength(0);
    });

    it("previewProposal fails for invalid ops", () => {
      const doc = createStudioDocument(board());
      const b = batch(
        "p1",
        "bad",
        [
          {
            type: "add",
            elements: [{ el: "token", ...token("t1", 0, 0), layerId: "missing" }],
          },
        ],
        { source: "ai" },
      );

      const docWithProposal = proposeBatch(doc, b);
      const preview = previewProposal(docWithProposal, "p1");

      expect(preview.ok).toBe(false);
      if (preview.ok) throw new Error("previewProposal should fail");
      expect(preview.error).toContain("missing layer");
    });
  });

  describe("diffContent", () => {
    it("lists added, removed, and changed ids", () => {
      const before = board({
        tokens: [token("t1", 0, 0), token("t2", 5, 5, { label: "Old" })],
      });
      const after = board({
        tokens: [token("t2", 5, 5, { label: "New" }), token("t3", 10, 10)],
      });

      const diff = diffContent(before, after);
      expect(diff.added.sort()).toEqual(["t3"]);
      expect(diff.removed.sort()).toEqual(["t1"]);
      expect(diff.changed.sort()).toEqual(["t2"]);
    });
  });

  describe("opElementIds", () => {
    it("add -> element ids", () => {
      const ids = opElementIds({ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] });
      expect(ids).toEqual(["t1"]);
    });

    it("remove -> ids", () => {
      const ids = opElementIds({ type: "remove", ids: ["t1", "t2"] });
      expect(ids).toEqual(["t1", "t2"]);
    });

    it("translate -> ids", () => {
      const ids = opElementIds({ type: "translate", ids: ["t1"], dx: 1, dy: 0 });
      expect(ids).toEqual(["t1"]);
    });

    it("update -> [id]", () => {
      const ids = opElementIds({ type: "update", id: "t1", patch: {} });
      expect(ids).toEqual(["t1"]);
    });

    it("frame_positions -> keys of positions", () => {
      const ids = opElementIds({
        type: "frame_positions",
        frameId: "f1",
        positions: { t1: { x: 1, y: 1 }, t2: null },
      });
      expect(ids.sort()).toEqual(["t1", "t2"]);
    });

    it("replace -> []", () => {
      const ids = opElementIds({ type: "replace", content: board() });
      expect(ids).toEqual([]);
    });
  });

  describe("gesture batches (extendBatch / sealBatch)", () => {
    const move = (id: string, dx: number) =>
      batch(id, "move", [{ type: "translate", ids: ["t1"], dx, dy: 0 }]);

    it("a drag is one batch and one undo step, however many moves it has", () => {
      let doc = commitBatch(
        createStudioDocument(board()),
        batch("b0", "add", [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }]),
      );
      doc = extendBatch(doc, move("g1", 1));
      doc = extendBatch(doc, move("g1", 1));
      doc = extendBatch(doc, move("g1", 1));
      doc = sealBatch(doc);
      expect(doc.committed.map((b) => b.id)).toEqual(["b0", "g1"]);
      expect(doc.committed[1]!.ops).toHaveLength(3);
      expect(contentOf(doc).tokens[0]!.x).toBe(3);
      doc = undoBatch(doc);
      expect(contentOf(doc).tokens[0]!.x).toBe(0);
    });

    it("a new gesture id seals the previous one", () => {
      let doc = commitBatch(
        createStudioDocument(board()),
        batch("b0", "add", [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }]),
      );
      doc = extendBatch(doc, move("g1", 2));
      doc = extendBatch(doc, move("g2", 5));
      doc = undoBatch(doc);
      expect(contentOf(doc).tokens[0]!.x).toBe(2);
    });

    it("drain keeps a gesture that is still open", () => {
      let doc = commitBatch(
        createStudioDocument(board()),
        batch("b0", "add", [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }]),
      );
      doc = extendBatch(doc, move("g1", 1));
      const r = drainCommitted(doc);
      expect(r.batches.map((b) => b.id)).toEqual(["b0"]);
      expect(r.doc.committed.map((b) => b.id)).toEqual(["g1"]);
      const after = drainCommitted(sealBatch(extendBatch(r.doc, move("g1", 1))));
      expect(after.batches.map((b) => b.id)).toEqual(["g1"]);
      expect(after.batches[0]!.ops).toHaveLength(2);
    });
  });

  describe("undo / redo as audited batches", () => {
    const meta = (id: string) => ({
      id,
      actor: { userId: "usr_test", name: "Test Coach" },
      source: "user" as const,
      reason: null,
      at: "2026-10-14T10:00:00Z",
    });

    it("records the inverse ops of an undo, and the forward ops of a redo", () => {
      let doc = commitBatch(
        createStudioDocument(board()),
        batch("b1", "add", [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }]),
      );
      doc = undoBatch(doc, meta("u1"));
      expect(contentOf(doc).tokens).toHaveLength(0);
      expect(doc.committed.at(-1)).toMatchObject({ id: "u1", name: "undo" });
      expect(summarizeBatch(doc.committed.at(-1)!).elementIds).toEqual(["t1"]);
      doc = redoBatch(doc, meta("r1"));
      expect(contentOf(doc).tokens).toHaveLength(1);
      expect(doc.committed.at(-1)).toMatchObject({ id: "r1", name: "redo" });
    });

    it("records nothing when there is nothing to undo", () => {
      const doc = undoBatch(createStudioDocument(board()), meta("u1"));
      expect(doc.committed).toHaveLength(0);
    });
  });

  describe("summarizeBatches", () => {
    it("folds the oldest batches so a save reports at most the cap", () => {
      const many = Array.from({ length: MAX_BATCH_SUMMARIES + 5 }, (_, i) =>
        batch(`b${i}`, "move", [{ type: "translate", ids: [`t${i}`], dx: 1, dy: 0 }]),
      );
      const out = summarizeBatches(many);
      expect(out).toHaveLength(MAX_BATCH_SUMMARIES);
      expect(out[0]!.opCount).toBe(6);
      expect(out[0]!.elementIds).toHaveLength(6);
      expect(out.at(-1)!.id).toBe(`b${MAX_BATCH_SUMMARIES + 4}`);
    });

    it("merges two batches that share an id into one summary", () => {
      const out = summarizeBatches([
        batch("g1", "move", [{ type: "translate", ids: ["t1"], dx: 1, dy: 0 }]),
        batch("g1", "move", [{ type: "translate", ids: ["t2"], dx: 1, dy: 0 }]),
      ]);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ opCount: 2, elementIds: ["t1", "t2"] });
    });

    it("dropCommitted forgets reported batches but keeps the open gesture", () => {
      let doc = commitBatch(
        createStudioDocument(board()),
        batch("b0", "add", [{ type: "add", elements: [{ el: "token", ...token("t1", 0, 0) }] }]),
      );
      doc = extendBatch(
        doc,
        batch("g1", "move", [{ type: "translate", ids: ["t1"], dx: 1, dy: 0 }]),
      );
      doc = dropCommitted(doc, new Set(["b0", "g1"]));
      expect(doc.committed.map((b) => b.id)).toEqual(["g1"]);
    });

    it("knows the fixed batch names", () => {
      expect(isBatchName("formation.apply")).toBe(true);
      expect(isBatchName("Moved Adam to the left")).toBe(false);
    });
  });
});
