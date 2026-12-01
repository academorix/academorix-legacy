import { describe, expect, it } from "vitest";

import { applyFormation } from "../board-ops";
import {
  changedByName,
  conflictMark,
  createDraft,
  draftingIds,
  keepable,
  markRemoteChanges,
  setDraftStatus,
  touchedIds,
} from "../draft-layer";
import { emptyBoardContent, type BoardContent } from "../schema";

/*
 * The AI draft layer (ADR 0039 §6): a person's change marks a draft, never the other way round.
 */

const board = (): BoardContent => applyFormation(emptyBoardContent("field", "football-11"), "433");
const move = (b: BoardContent, id: string, x: number): BoardContent => ({
  ...b,
  tokens: b.tokens.map((t) => (t.id === id ? { ...t, x } : t)),
});

describe("draft layer", () => {
  it("records the base of every element the ops touch", () => {
    const b = board();
    const [a, c] = b.tokens;
    const d = createDraft(b, {
      id: "aic_1",
      title: "Wide",
      summary: "Winger wider",
      ops: [
        { op: "move", id: a!.id, x: 1, y: 1 },
        { op: "add_arrow", type: "pass", fromTokenId: c!.id, toTokenId: a!.id },
        { op: "add_token", kind: "player", label: "New", x: 3, y: 3, ref: "new_one" },
        { op: "move", id: "ghost", x: 1, y: 1 },
      ],
    });
    expect(Object.keys(d.bases).sort()).toEqual([a!.id, c!.id].sort());
    expect(d.status).toBe("ready");
    expect(keepable(d)).toBe(true);
    expect(draftingIds([d]).sort()).toEqual([a!.id, c!.id].sort());
    expect(touchedIds(b, [{ op: "formation", formationId: "442", side: "home" }])).toHaveLength(11);
  });

  it("a remote change to a touched element marks the draft and disables Keep", () => {
    const b = board();
    const a = b.tokens[0]!;
    const other = b.tokens[5]!;
    const drafts = [
      createDraft(b, {
        id: "d1",
        title: "1",
        summary: "",
        ops: [{ op: "move", id: a.id, x: 9, y: 9 }],
      }),
      createDraft(b, {
        id: "d2",
        title: "2",
        summary: "",
        ops: [{ op: "move", id: other.id, x: 9, y: 9 }],
      }),
    ];
    // An unrelated element changing leaves every draft alone (same array back).
    const untouched = markRemoteChanges(drafts, move(b, b.tokens[9]!.id, 40), "Omar");
    expect(untouched).toBe(drafts);

    const after = markRemoteChanges(drafts, move(b, a.id, 40), "Omar");
    expect(after[0]).toMatchObject({ status: "changed", changedBy: "Omar" });
    expect(keepable(after[0]!)).toBe(false);
    expect(conflictMark(after[0]!)).toBe("Changed by Omar, check again");
    expect(after[1]!.status).toBe("ready");
    expect(draftingIds(after)).toEqual([other.id]);

    // Keep refuses a changed draft; Discard always works.
    const kept = setDraftStatus(after, ["d1", "d2"], "kept");
    expect(kept.map((d) => d.status)).toEqual(["changed", "kept"]);
    expect(setDraftStatus(after, ["d1"], "discarded")[0]!.status).toBe("discarded");

    // A second change keeps the first name.
    const again = markRemoteChanges(after, move(move(b, a.id, 40), a.id, 41), "Sara");
    expect(again[0]!.changedBy).toBe("Omar");
  });

  it("a remote delete marks the draft; an unknown peer is 'someone else'", () => {
    const b = board();
    const a = b.tokens[0]!;
    const d = createDraft(b, {
      id: "d1",
      title: "1",
      summary: "",
      ops: [{ op: "remove", id: a.id }],
    });
    const gone = { ...b, tokens: b.tokens.filter((t) => t.id !== a.id) };
    const [m] = markRemoteChanges([d], gone, null);
    expect(m!.status).toBe("changed");
    expect(changedByName(m!)).toBe("someone else");
    expect(changedByName(m!, "quelqu'un")).toBe("quelqu'un");
    expect(conflictMark(m!)).toBe("Changed by someone else, check again");
  });
});
