import { describe, expect, it } from "vitest";

import {
  applyFormation,
  captureFormation,
  detachFormation,
  formationTokenIds,
  layFormation,
  retargetSurface,
  snapToFormation,
} from "./board-ops";
import { formation, normaliseOnSurface, placeFormation, validateFormationSlots } from "./formations";
import {
  BOARD_SCHEMA_VERSION,
  emptyBoardContent,
  parseBoardContent,
  safeParseBoardContent,
  type BoardContent,
} from "./schema";

const board = (patch: Partial<BoardContent> = {}): BoardContent => ({
  ...emptyBoardContent("field", "football-11"),
  ...patch,
});

describe("formation as a first-class object (X.79)", () => {
  it("applying a built-in formation stores its object with a slot snapshot", () => {
    const b = applyFormation(board(), "433");
    expect(b.formation).toMatchObject({ templateId: "433", name: "4-3-3", format: "football-11" });
    expect(b.formation!.slots.map((s) => s.id)).toEqual(formation("433")!.slots.map((s) => s.id));
    expect(formationTokenIds(b)).toHaveLength(11);
    expect(safeParseBoardContent(b).ok).toBe(true);
  });

  it("the away side places opponents and leaves the board's formation alone", () => {
    const home = applyFormation(board(), "442");
    const both = applyFormation(home, "433", "away");
    expect(both.formation?.templateId).toBe("442");
    expect(both.tokens.filter((t) => t.kind === "opponent")).toHaveLength(11);
  });

  it("re-flows players by role when the formation changes", () => {
    let b = applyFormation(board(), "442");
    const st = b.tokens.find((t) => t.slotId === "lst")!;
    b = { ...b, tokens: b.tokens.map((t) => (t.id === st.id ? { ...t, athleteId: "ath_9" as never, label: "Nine" } : t)) };
    b = applyFormation(b, "4231");
    const nine = b.tokens.find((t) => t.athleteId === "ath_9")!;
    expect(nine.role).toBe("ST");
    expect(nine.slotId).toBe("st");
  });

  it("snaps dragged players back onto their slots", () => {
    const b = applyFormation(board(), "433");
    const moved = { ...b, tokens: b.tokens.map((t) => ({ ...t, x: t.x + 7 })) };
    const snapped = snapToFormation(moved);
    const placed = placeFormation(formation("433")!, "football-11");
    for (const t of snapped.tokens) {
      const slot = placed.find((p) => p.id === t.slotId)!;
      expect({ x: t.x, y: t.y }).toEqual({ x: slot.x, y: slot.y });
    }
  });

  it("detaching keeps everyone where they stand and clears their slots", () => {
    const b = applyFormation(board(), "433");
    const d = detachFormation(b);
    expect(d.formation).toBeNull();
    expect(d.tokens.every((t) => t.slotId === null)).toBe(true);
    expect(d.tokens.map((t) => [t.x, t.y])).toEqual(b.tokens.map((t) => [t.x, t.y]));
  });

  it("captures the current shape without moving anyone, and lays it back the same", () => {
    const b = applyFormation(board(), "352");
    const nudged = {
      ...b,
      tokens: b.tokens.map((t) => (t.slotId === "cdm" ? { ...t, x: t.x + 5 } : t)),
    };
    const cap = captureFormation(nudged, "3-5-2 low block")!;
    expect(cap.formation.templateId).toBeNull();
    expect(cap.formation.name).toBe("3-5-2 low block");
    expect(cap.formation.slots).toHaveLength(11);
    expect(cap.content.tokens.map((t) => [t.x, t.y])).toEqual(nudged.tokens.map((t) => [t.x, t.y]));
    const relaid = layFormation(cap.content, cap.formation);
    const cdm = relaid.tokens.find((t) => t.slotId === "cdm")!;
    const before = nudged.tokens.find((t) => t.slotId === "cdm")!;
    expect(cdm.x).toBeCloseTo(before.x, 0);
    expect(cdm.y).toBeCloseTo(before.y, 0);
    expect(safeParseBoardContent(cap.content).ok).toBe(true);
  });

  it("captures loose player tokens when the board has no formation", () => {
    const b = board({
      tokens: [
        { id: "p1", layerId: "players", kind: "player", athleteId: null, label: "", number: null, role: "GK", slotId: null, x: 3, y: 34, note: null },
        { id: "p2", layerId: "players", kind: "player", athleteId: null, label: "", number: null, role: null, slotId: null, x: 40, y: 20, note: null },
        { id: "o1", layerId: "players", kind: "opponent", athleteId: null, label: "", number: null, role: null, slotId: null, x: 60, y: 20, note: null },
      ],
    });
    const cap = captureFormation(b, "Two")!;
    expect(cap.formation.slots.map((s) => s.role)).toEqual(["GK", "P2"]);
    expect(cap.content.tokens.find((t) => t.id === "o1")!.slotId).toBeNull();
    expect(captureFormation(board(), "Nobody")).toBeNull();
  });

  it("moving to a surface of another format detaches; the same format re-lays the shape", () => {
    const b = applyFormation(board(), "433");
    expect(retargetSurface(b, "football-7").formation).toBeNull();
    // A half pitch still plays 11-a-side: the shape is laid again on the new field.
    const same = retargetSurface(b, "football-11-half");
    expect(same.surfaceId).toBe("football-11-half");
    expect(same.formation?.templateId).toBe("433");
    expect(formationTokenIds(same)).toHaveLength(11);
  });

  it("refuses a player slotted into a slot the formation lacks", () => {
    const b = applyFormation(board(), "433");
    const bad = { ...b, tokens: b.tokens.map((t, i) => (i === 0 ? { ...t, slotId: "zz" } : t)) };
    expect(safeParseBoardContent(bad).ok).toBe(false);
  });

  it("validates saved template slots", () => {
    expect(validateFormationSlots([{ id: "a", role: "GK", depth: 0, lateral: 0.5 }]).ok).toBe(true);
    expect(validateFormationSlots([]).ok).toBe(false);
    expect(
      validateFormationSlots([
        { id: "a", role: "GK", depth: 0, lateral: 0.5 },
        { id: "a", role: "CB", depth: 0.2, lateral: 0.5 },
      ]).ok,
    ).toBe(false);
    expect(validateFormationSlots([{ id: "a", role: "GK", depth: 1.4, lateral: 0.5 }]).ok).toBe(false);
  });

  it("normalising is the inverse of placing", () => {
    const placed = placeFormation(formation("433")!, "football-11");
    const st = placed.find((p) => p.id === "st")!;
    const n = normaliseOnSurface("football-11", "full", st);
    expect(n.depth).toBeCloseTo(0.72, 2);
    expect(n.lateral).toBeCloseTo(0.5, 2);
  });
});

describe("board schema v1 → v2", () => {
  const v1 = (formationId: string | null) => ({
    schemaVersion: 1,
    mode: "field",
    surfaceId: "football-7",
    formationId,
    layers: [{ id: "players", name: "Players", visible: true, locked: false }],
    tokens: [
      { id: "p1", layerId: "players", kind: "player", athleteId: null, label: "GK", number: null, role: "GK", slotId: "gk", x: 2, y: 20, note: null },
    ],
    arrows: [],
    zones: [],
    equipment: [],
    notes: [],
    frames: [],
    swim: null,
    sequence: null,
  });

  it("turns a known formationId into the formation object", () => {
    const b = parseBoardContent(v1("7-231"));
    expect(b.schemaVersion).toBe(BOARD_SCHEMA_VERSION);
    expect(b.formation).toMatchObject({ templateId: "7-231", format: "football-7" });
    expect(b.tokens[0]!.slotId).toBe("gk");
    expect("formationId" in b).toBe(false);
  });

  it("drops an unknown formationId and clears the players' slots", () => {
    const b = parseBoardContent(v1("nope"));
    expect(b.formation).toBeNull();
    expect(b.tokens[0]!.slotId).toBeNull();
  });
});
