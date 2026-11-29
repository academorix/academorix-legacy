import { describe, expect, it } from "vitest";

import type { Id } from "../../core/ids";
import { applyFormation, boardFormations, lineupBoard, type Lineup } from "../board-ops";
import {
  checkFormationDraft,
  formationDraftFromBoard,
  formatsForSport,
  sidePlayers,
  type FormationDraft,
} from "../custom-formations";
import { formation, formationsFor, FORMATIONS, type Formation } from "../formations";
import { changeFormation, type LineupContent } from "../lineup";
import { emptyBoardContent } from "../schema";

const fiveSlots = (prefix = "p") =>
  Array.from({ length: 5 }, (_, i) => ({
    id: `${prefix}${i}`,
    role: "P",
    depth: i / 5,
    lateral: 0.5,
  }));

const draft = (over: Partial<FormationDraft> = {}): FormationDraft => ({
  sportKey: "football",
  format: "football-5",
  name: "Box + 1",
  area: "full",
  phase: "shape",
  slots: fiveSlots(),
  ...over,
});

const custom: Formation = {
  id: "fmn_custom",
  format: "football-5",
  name: "Box + 1",
  area: "full",
  phase: "shape",
  slots: fiveSlots(),
  version: 2,
};

describe("academy formations: merge", () => {
  it("formation() finds built-ins first, then the academy's own", () => {
    expect(formation("433", [custom])?.name).toBe("4-3-3");
    expect(formation("fmn_custom", [custom])).toBe(custom);
    expect(formation("fmn_custom")).toBeNull();
  });

  it("formationsFor() lists built-ins then custom for the format only", () => {
    const list = formationsFor("football-5", [custom]);
    expect(list.at(-1)).toBe(custom);
    expect(list.length).toBe(FORMATIONS.filter((f) => f.format === "football-5").length + 1);
    expect(formationsFor("football-11", [custom])).not.toContain(custom);
  });

  it("changeFormation pins the academy formation's version", () => {
    const l: LineupContent = {
      formationId: null,
      slots: [],
      bench: ["ath_1" as Id<"athlete">],
      captainId: null,
      setPieces: [],
      notes: null,
    };
    const next = changeFormation(l, "fmn_custom", [custom]);
    expect(next.formationId).toBe("fmn_custom");
    expect(next.formationVersion).toBe(2);
    expect(next.slots.map((s) => s.slotId)).toEqual(custom.slots.map((s) => s.id));
    expect(changeFormation(l, "433").formationVersion).toBeNull();
  });

  it("a lineup renders from its pinned snapshot", () => {
    const l = {
      formationId: "fmn_custom",
      surfaceId: "football-5",
      slots: custom.slots.map((s) => ({ slotId: s.id, role: s.role, athleteId: null })),
    } as unknown as Lineup;
    expect(lineupBoard(l, new Map(), [custom]).tokens).toHaveLength(5);
    expect(lineupBoard(l, new Map()).tokens).toHaveLength(0);
  });
});

describe("academy formations: validation", () => {
  it("accepts a well-formed draft", () => {
    expect(checkFormationDraft(draft())).toBeNull();
  });

  it("rejects a slot count that doesn't fill the format's side", () => {
    expect(sidePlayers("football-11")).toBe(11);
    expect(checkFormationDraft(draft({ slots: fiveSlots().slice(0, 4) }))).toMatch(/fields 5/);
    expect(checkFormationDraft(draft({ format: "football-11" }))).toMatch(/fields 11/);
  });

  it("rejects a format the sport doesn't play", () => {
    expect(formatsForSport("basketball")).toEqual(["basketball"]);
    expect(checkFormationDraft(draft({ sportKey: "basketball" }))).toMatch(/format/);
  });

  it("rejects duplicate ids, bad positions, bad names", () => {
    const dup = fiveSlots();
    dup[1] = { ...dup[1]!, id: "p0" };
    expect(checkFormationDraft(draft({ slots: dup }))).toMatch(/own id/);
    const off = fiveSlots();
    off[0] = { ...off[0]!, depth: 1.2 };
    expect(checkFormationDraft(draft({ slots: off }))).toMatch(/between 0 and 1/);
    expect(checkFormationDraft(draft({ name: "  " }))).toMatch(/name/);
  });
});

describe("academy formations: save as formation from a board", () => {
  it("round-trips: the saved shape re-places every player where it was", () => {
    const b = applyFormation(emptyBoardContent("field", "football-5"), "fmn_custom", "home", [
      custom,
    ]);
    const d = formationDraftFromBoard(b, {
      sportKey: "football",
      name: " Box ",
      custom: [custom],
    })!;
    expect(d.name).toBe("Box");
    expect(d.format).toBe("football-5");
    expect(checkFormationDraft(d)).toBeNull();
    expect(d.slots.map((s) => s.id)).toEqual(custom.slots.map((s) => s.id));
    const again = applyFormation(b, "fmn_new", "home", [{ ...d, id: "fmn_new" }]);
    const at = (x: typeof b) =>
      x.tokens.filter((t) => t.kind === "player").map((t) => [Math.round(t.x), Math.round(t.y)]);
    expect(at(again)).toEqual(at(b));
  });

  it("gives free tokens their own ids and is rejected when the count doesn't fit", () => {
    const b = applyFormation(emptyBoardContent("field", "football-5"), "fmn_custom", "home", [
      custom,
    ]);
    const loose = { ...b, tokens: b.tokens.slice(0, 4).map((t) => ({ ...t, slotId: null })) };
    const d = formationDraftFromBoard(loose, { sportKey: "football", name: "Four" })!;
    expect(new Set(d.slots.map((s) => s.id)).size).toBe(4);
    expect(checkFormationDraft(d)).toMatch(/fields 5/);
  });

  it("lists a placed academy formation on the board only when it is known", () => {
    const b = applyFormation(emptyBoardContent("field", "football-5"), "fmn_custom", "home", [
      custom,
    ]);
    expect(boardFormations(b, [custom])).toEqual([{ side: "home", formationId: "fmn_custom" }]);
    expect(boardFormations(b)).toEqual([]);
  });
});
