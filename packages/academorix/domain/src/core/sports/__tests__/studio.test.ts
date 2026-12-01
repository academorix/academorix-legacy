import { describe, expect, it } from "vitest";

import { sport, SPORTS, type SportKey } from "../sports";
import {
  applyCommand,
  applyFormation,
  assignSlot,
  boardFormations,
  canRedo,
  canUndo,
  captureKeyframe,
  changeFormation,
  checkLineup,
  checkPlan,
  createHistory,
  emptyBoardContent,
  execute,
  filterDrills,
  fitToSession,
  fitViewport,
  formatSwimSet,
  formation,
  formationTokenIds,
  formationsFor,
  FORMATIONS,
  lineupBoard,
  markingPath,
  moveBlock,
  moveToBench,
  myRole,
  parseBoardContent,
  parseSwimSet,
  placeAthlete,
  placeFormation,
  planTotals,
  positionsAt,
  redo,
  removeFromLineup,
  resolveKeyframes,
  safeParseBoardContent,
  screenToSurface,
  seal,
  selectInRect,
  sequenceSeconds,
  slotsFor,
  snapAngle,
  snapPoint,
  surface,
  SURFACE_IDS,
  SURFACES,
  surfaceToScreen,
  swimTotals,
  totalDuration,
  undo,
  ungroupFormation,
  validateDrillDraft,
  visibleArrows,
  zoomAt,
  type BoardContent,
  type Drill,
  type Lineup,
  type LineupContent,
  type PlanBlock,
} from "#core/studio/index";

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

describe("surfaces", () => {
  it("every surface has markings and a viewBox overlapping its field", () => {
    for (const id of SURFACE_IDS) {
      const s = SURFACES[id];
      expect(s.markings.length).toBeGreaterThan(0);
      expect(s.viewBox.x).toBeLessThan(s.field.x + s.field.w);
      expect(s.viewBox.x + s.viewBox.w).toBeGreaterThan(s.field.x);
      for (const m of s.markings) expect(markingPath(m)).toMatch(/^M-?\d/);
    }
  });

  it("draws rects, lines, circles and arcs as SVG paths", () => {
    expect(markingPath({ kind: "rect", x: 0, y: 0, w: 10, h: 5 })).toBe("M0 0h10v5h-10Z");
    expect(markingPath({ kind: "line", points: [0, 0, 5, 5, 10, 0] })).toBe("M0 0L5 5L10 0");
    expect(markingPath({ kind: "arc", x: 0, y: 0, r: 10, start: 0, end: 90 })).toBe(
      "M10 0A10 10 0 0 1 0 10",
    );
    expect(markingPath({ kind: "circle", x: 5, y: 5, r: 2 })).toContain("a2 2 0 1 0 4 0");
  });

  it("mirrors the far end of a full pitch (penalty spots at 11 m and 94 m)", () => {
    const spots = SURFACES["football-11"].markings.filter(
      (m) => m.kind === "circle" && m.fill && m.r < 1,
    );
    expect(spots.map((m) => (m.kind === "circle" ? m.x : 0)).sort((a, b) => a - b)).toEqual([
      11, 52.5, 94,
    ]);
  });

  it("a half pitch shares the full pitch's coordinates through a smaller viewBox", () => {
    expect(SURFACES["football-11-half"].field).toEqual(SURFACES["football-11"].field);
    expect(SURFACES["football-11-half"].viewBox.w).toBeLessThan(SURFACES["football-11"].viewBox.w);
  });

  it("unknown ids fall back to the open field", () => {
    expect(surface("moon-court").id).toBe("generic-field");
  });
});

describe("sport registry → studio", () => {
  it("every sport declares a studio mode; field sports list real surfaces", () => {
    const studios = (Object.keys(SPORTS) as SportKey[]).map((key) => sport(key).studio);
    for (const st of studios.filter((x) => x.mode === "field")) {
      expect(st.surfaces.length).toBeGreaterThan(0);
      for (const s of st.surfaces) expect(SURFACE_IDS).toContain(s);
    }
    for (const st of studios.filter((x) => x.mode !== "field")) expect(st.surfaces).toHaveLength(0);
    expect(sport("swimming").studio.mode).toBe("sets");
    expect(sport("karate").studio.mode).toBe("sequence");
    expect(sport("football").studio.surfaces).toContain("futsal");
  });
});

describe("formations", () => {
  it("each formation fills its format's side (incl. GK where the format has one)", () => {
    const sideOf: Record<string, number> = {
      "football-11": 11,
      "football-9": 9,
      "football-7": 7,
      "football-5": 5,
      futsal: 5,
      basketball: 5,
      handball: 7,
      volleyball: 6,
      "tennis-doubles": 2,
    };
    for (const f of FORMATIONS) {
      expect(f.slots).toHaveLength(sideOf[f.format]!);
      expect(new Set(f.slots.map((s) => s.id)).size).toBe(f.slots.length);
    }
    expect(formationsFor("football-11").map((f) => f.name)).toEqual(
      expect.arrayContaining(["4-3-3", "4-4-2", "3-5-2", "4-2-3-1"]),
    );
    expect(formationsFor("basketball").map((f) => f.name)).toContain("1-3-1 zone");
  });

  it("places slots inside the visible field and mirrors the away side", () => {
    const fm = formation("433")!;
    const home = placeFormation(fm, "football-11");
    const away = placeFormation(fm, "football-11", "away");
    for (const p of home) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(105);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(68);
    }
    const gk = home.find((s) => s.id === "gk")!;
    const gkAway = away.find((s) => s.id === "gk")!;
    expect(gk.x).toBeLessThan(10);
    expect(gkAway.x).toBeCloseTo(105 - gk.x, 5);
  });

  it("own-half formations stay in the basket half", () => {
    for (const p of placeFormation(formation("bb-23")!, "basketball-full"))
      expect(p.x).toBeLessThanOrEqual(14);
  });
});

describe("board schema", () => {
  it("round-trips an empty board of each mode", () => {
    expect(parseBoardContent(emptyBoardContent("field", "tennis")).surfaceId).toBe("tennis");
    expect(parseBoardContent(emptyBoardContent("sets", null)).swim?.blocks).toHaveLength(3);
    expect(parseBoardContent(emptyBoardContent("sequence", null)).sequence?.steps).toEqual([]);
  });

  it("rejects duplicate ids, missing layers, dangling arrows and a player twice", () => {
    const dup = board({ tokens: [token("t1", 1, 1), token("t1", 2, 2)] });
    expect(safeParseBoardContent(dup).ok).toBe(false);
    const layer = board({ tokens: [token("t1", 1, 1, { layerId: "nope" })] });
    expect(safeParseBoardContent(layer).ok).toBe(false);
    const arrow = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass",
          points: [0, 0, 5, 5],
          fromTokenId: "ghost",
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
    });
    expect(safeParseBoardContent(arrow).ok).toBe(false);
    const twice = board({
      tokens: [
        token("t1", 1, 1, { athleteId: "ath_a" }),
        token("t2", 2, 2, { athleteId: "ath_a" }),
      ],
    });
    const res = safeParseBoardContent(twice);
    expect(res.ok).toBe(false);
    expect(res.ok ? "" : res.error.message).toMatch(/twice/);
  });

  it("rejects a malformed athlete id and odd arrow points", () => {
    expect(
      safeParseBoardContent(board({ tokens: [token("t1", 1, 1, { athleteId: "usr_x" as never })] }))
        .ok,
    ).toBe(false);
    const odd = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 5, 5, 6],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
    });
    expect(safeParseBoardContent(odd).ok).toBe(false);
  });

  it("migrates a v0 document onto the default layers", () => {
    const v0 = {
      surfaceId: "football-7",
      tokens: [{ id: "t1", kind: "player", label: "9", x: 10, y: 10 }],
      arrows: [{ id: "a1", type: "shot", points: [10, 10, 50, 18] }],
    };
    const b = parseBoardContent(v0);
    expect(b.schemaVersion).toBe(1);
    expect(b.tokens[0]!.layerId).toBe("players");
    expect(b.arrows[0]!.appearsAt).toBe(0);
  });
});

describe("undo / redo", () => {
  it("add → undo → redo", () => {
    let h = createHistory(board());
    h = execute(h, { type: "add", elements: [{ el: "token", ...token("t1", 5, 5) }] });
    expect(h.present.tokens).toHaveLength(1);
    h = undo(h);
    expect(h.present.tokens).toHaveLength(0);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present.tokens[0]!.id).toBe("t1");
  });

  it("coalesces one drag into a single step; seal ends it", () => {
    let h = createHistory(board({ tokens: [token("t1", 0, 0), token("t2", 10, 0)] }));
    for (let i = 0; i < 5; i++)
      h = execute(
        h,
        { type: "translate", ids: ["t1", "t2"], dx: 1, dy: 2 },
        { coalesceKey: "drag" },
      );
    h = seal(h);
    h = execute(h, { type: "translate", ids: ["t1"], dx: 1, dy: 0 }, { coalesceKey: "drag" });
    expect(h.past).toHaveLength(2);
    expect(h.present.tokens[0]).toMatchObject({ x: 6, y: 10 });
    h = undo(h);
    h = undo(h);
    expect(h.present.tokens.map((t) => [t.x, t.y])).toEqual([
      [0, 0],
      [10, 0],
    ]);
    expect(canUndo(h)).toBe(false);
  });

  it("translate moves every arrow point", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 4, 4],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
    });
    expect(
      applyCommand(b, { type: "translate", ids: ["a1"], dx: 1, dy: -1 }).content.arrows[0]!.points,
    ).toEqual([1, -1, 5, 3]);
  });

  it("removing a token detaches its arrows and undo restores them exactly", () => {
    const start = board({
      tokens: [token("t1", 0, 0)],
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass",
          points: [0, 0, 4, 4],
          fromTokenId: "t1",
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
      frames: [{ id: "f1", durationMs: 1000, positions: { t1: { x: 3, y: 3 } }, label: null }],
    });
    let h = execute(createHistory(start), { type: "remove", ids: ["t1"] });
    expect(h.present.arrows[0]!.fromTokenId).toBeNull();
    expect(h.present.frames[0]!.positions).toEqual({});
    h = undo(h);
    expect(h.present).toEqual(start);
  });

  it("update patches and restores previous values", () => {
    let h = createHistory(board({ tokens: [token("t1", 0, 0)] }));
    h = execute(h, { type: "update", id: "t1", patch: { label: "Capt", note: "Hold the line" } });
    expect(h.present.tokens[0]).toMatchObject({ label: "Capt", note: "Hold the line" });
    h = undo(h);
    expect(h.present.tokens[0]).toMatchObject({ label: "t1", note: null });
  });

  it("frame_positions sets and clears keyframe positions, reversibly", () => {
    const start = board({
      tokens: [token("t1", 0, 0)],
      frames: [{ id: "f1", durationMs: 1000, positions: {}, label: null }],
    });
    let h = execute(createHistory(start), {
      type: "frame_positions",
      frameId: "f1",
      positions: { t1: { x: 9, y: 9 } },
    });
    expect(h.present.frames[0]!.positions.t1).toEqual({ x: 9, y: 9 });
    h = undo(h);
    expect(h.present.frames[0]!.positions).toEqual({});
  });
});

describe("snapping + viewport", () => {
  it("anchors win, then alignment, then the grid; bounds clamp", () => {
    expect(
      snapPoint({ x: 10.4, y: 10.3 }, { grid: 1, anchors: [{ x: 10, y: 10 }] }).anchorIndex,
    ).toBe(0);
    const aligned = snapPoint({ x: 20.3, y: 7.4 }, { grid: 1, align: [{ x: 20, y: 40 }] });
    expect(aligned.point).toEqual({ x: 20, y: 7 });
    expect(aligned.guides).toEqual([{ axis: "x", value: 20 }]);
    expect(snapPoint({ x: 3.4, y: 3.6 }, { grid: 1 }).point).toEqual({ x: 3, y: 4 });
    expect(
      snapPoint({ x: -5, y: 200 }, { grid: 0, bounds: { x: 0, y: 0, w: 105, h: 68 } }).point,
    ).toEqual({ x: 0, y: 68 });
  });

  it("snaps angles to 15° steps", () => {
    const p = snapAngle({ x: 0, y: 0 }, { x: 10, y: 0.5 });
    expect(p.y).toBeCloseTo(0, 5);
    expect(p.x).toBeCloseTo(Math.hypot(10, 0.5), 5);
  });

  it("fits, converts and zooms around a point", () => {
    const v = fitViewport({ x: -2, y: -2, w: 109, h: 72 }, 1090, 720, 0);
    expect(v.scale).toBeCloseTo(10);
    const s = surfaceToScreen(v, { x: 52.5, y: 34 });
    expect(screenToSurface(v, s)).toEqual({ x: 52.5, y: 34 });
    const z = zoomAt(v, s, 2);
    expect(z.scale).toBeCloseTo(20);
    const back = screenToSurface(z, s);
    expect(back.x).toBeCloseTo(52.5);
    expect(back.y).toBeCloseTo(34);
  });

  it("marquee selection works dragged in any direction", () => {
    const items = [
      { id: "a", x: 1, y: 1 },
      { id: "b", x: 5, y: 5 },
      { id: "c", x: 9, y: 9 },
    ];
    expect(selectInRect(items, { x: 6, y: 6 }, { x: 0, y: 0 })).toEqual(["a", "b"]);
  });
});

describe("keyframes + playback", () => {
  const b = board({
    tokens: [token("t1", 0, 0), token("t2", 10, 10)],
    arrows: [
      {
        id: "a1",
        layerId: "drawing",
        type: "pass",
        points: [0, 0, 10, 0],
        fromTokenId: "t1",
        toTokenId: null,
        appearsAt: 0,
        label: null,
      },
      {
        id: "a2",
        layerId: "drawing",
        type: "run",
        points: [10, 0, 20, 0],
        fromTokenId: "t1",
        toTokenId: null,
        appearsAt: 1,
        label: null,
      },
    ],
    frames: [
      { id: "f1", durationMs: 1000, positions: { t1: { x: 10, y: 0 } }, label: null },
      {
        id: "f2",
        durationMs: 1000,
        positions: { t1: { x: 20, y: 0 }, t2: { x: 10, y: 0 } },
        label: null,
      },
    ],
  });

  it("carries unchanged positions forward", () => {
    const keys = resolveKeyframes(b);
    expect(keys).toHaveLength(3);
    expect(keys[1]!.get("t2")).toEqual({ x: 10, y: 10 });
    expect(keys[2]!.get("t2")).toEqual({ x: 10, y: 0 });
  });

  it("interpolates between keyframes and clamps", () => {
    expect(totalDuration(b)).toBe(2000);
    expect(positionsAt(b, 500, (t) => t).positions.get("t1")).toEqual({ x: 5, y: 0 });
    const mid2 = positionsAt(b, 1500, (t) => t);
    expect(mid2.keyframe).toBe(1);
    expect(mid2.positions.get("t2")).toEqual({ x: 10, y: 5 });
    expect(positionsAt(b, 99_999).positions.get("t1")).toEqual({ x: 20, y: 0 });
    expect(positionsAt(b, -5, (t) => t).positions.get("t1")).toEqual({ x: 0, y: 0 });
  });

  it("reveals arrows at their keyframe", () => {
    expect(visibleArrows(b, 0).map((a) => a.id)).toEqual(["a1"]);
    expect(visibleArrows(b, 2).map((a) => a.id)).toEqual(["a1", "a2"]);
  });

  it("captures only changed positions into a new keyframe", () => {
    const now = new Map([
      ["t1", { x: 20, y: 0 }],
      ["t2", { x: 12, y: 3 }],
    ]);
    expect(captureKeyframe(b, now, "f3").positions).toEqual({ t2: { x: 12, y: 3 } });
  });
});

describe("formations on boards + my role", () => {
  it("applies a formation, keeping real players by slot then role", () => {
    let b = applyFormation(board(), "442");
    expect(b.tokens).toHaveLength(11);
    const lst = b.tokens.find((t) => t.slotId === "lst")!;
    b = placeAthlete(b, { athleteId: "ath_rayan", label: "Rayan", number: 9 }, { tokenId: lst.id });
    b = applyFormation(b, "433");
    const rayan = b.tokens.find((t) => t.athleteId === "ath_rayan")!;
    expect(rayan.role).toBe("ST");
    expect(b.formationId).toBe("433");
    expect(b.tokens.filter((t) => t.kind === "player")).toHaveLength(11);
    expect(safeParseBoardContent(b).ok).toBe(true);
  });

  it("keeps each side's formation as an object that groups, lists and ungroups", () => {
    let b = applyFormation(board(), "442");
    b = applyFormation(b, "433", "away");
    expect(boardFormations(b)).toEqual([
      { side: "home", formationId: "442" },
      { side: "away", formationId: "433" },
    ]);
    expect(formationTokenIds(b, "away")).toHaveLength(11);
    b = applyFormation(b, "433");
    expect(boardFormations(b).map((f) => `${f.side}:${f.formationId}`)).toEqual([
      "away:433",
      "home:433",
    ]);
    expect(safeParseBoardContent(b).ok).toBe(true);

    const before = b.tokens.find((t) => t.kind === "opponent")!;
    b = ungroupFormation(b, "away");
    expect(boardFormations(b).map((f) => f.side)).toEqual(["home"]);
    expect(formationTokenIds(b, "away")).toEqual([]);
    const after = b.tokens.find((t) => t.id === before.id)!;
    expect([after.x, after.y, after.slotId]).toEqual([before.x, before.y, null]);
    expect(b.formationId).toBe("433");
  });

  it("reads a board saved before formation objects from its formationId", () => {
    const legacy = { ...applyFormation(board(), "442"), formations: undefined };
    expect(boardFormations(legacy)).toEqual([{ side: "home", formationId: "442" }]);
    // A surface with another format drops it; so does losing every slotted token.
    expect(boardFormations({ ...legacy, surfaceId: "basketball-full" })).toEqual([]);
    expect(boardFormations({ ...legacy, tokens: [] })).toEqual([]);
  });

  it("rejects two formations on one side", () => {
    const b = board({
      formations: [
        { side: "home", formationId: "442" },
        { side: "home", formationId: "433" },
      ],
    });
    expect(safeParseBoardContent(b).ok).toBe(false);
  });

  it("placing an athlete again moves them, never duplicates", () => {
    let b = placeAthlete(board(), { athleteId: "ath_a", label: "A", number: 4 }, { x: 5, y: 5 });
    b = placeAthlete(b, { athleteId: "ath_a", label: "A", number: 4 }, { x: 50, y: 30 });
    expect(b.tokens.filter((t) => t.athleteId === "ath_a")).toHaveLength(1);
  });

  it("my role returns the athlete's token, arrows and moves", () => {
    const b = board({
      tokens: [token("t1", 0, 0, { athleteId: "ath_me", note: "Press the 6" })],
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 4, 4],
          fromTokenId: "t1",
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
      frames: [{ id: "f1", durationMs: 800, positions: { t1: { x: 4, y: 4 } }, label: null }],
    });
    const r = myRole(b, "ath_me")!;
    expect(r.token.note).toBe("Press the 6");
    expect(r.arrows).toHaveLength(1);
    expect(r.movesInFrames).toBe(1);
    expect(myRole(b, "ath_other")).toBeNull();
  });
});

describe("lineup", () => {
  const base = (): LineupContent => ({
    formationId: "7-231",
    slots: slotsFor(formation("7-231")),
    bench: [],
    captainId: null,
    setPieces: [],
    notes: null,
  });

  it("assigns, swaps slot ↔ slot and slot ↔ bench", () => {
    let l = assignSlot(base(), "gk", "ath_1");
    l = assignSlot(l, "st", "ath_2");
    l = assignSlot(l, "gk", "ath_2");
    expect(l.slots.find((s) => s.slotId === "gk")!.athleteId).toBe("ath_2");
    expect(l.slots.find((s) => s.slotId === "st")!.athleteId).toBe("ath_1");
    l = moveToBench(l, "ath_3");
    l = assignSlot(l, "st", "ath_3");
    expect(l.bench).toEqual(["ath_1"]);
  });

  it("changing formation keeps starters and benches the overflow", () => {
    let l = base();
    ["gk", "lcb", "rcb", "lm", "cm", "rm", "st"].forEach(
      (s, i) => (l = assignSlot(l, s, `ath_${i}` as const)),
    );
    const five = changeFormation(l, "5-22");
    expect(five.slots.every((s) => s.athleteId)).toBe(true);
    expect(five.bench).toHaveLength(2);
    expect(five.slots.find((s) => s.slotId === "gk")!.athleteId).toBe("ath_0");
  });

  it("flags unavailable, ineligible, doubles and too many starters", () => {
    let l = assignSlot(base(), "gk", "ath_1");
    l = assignSlot(l, "st", "ath_2");
    l = moveToBench(l, "ath_3");
    l = { ...l, captainId: "ath_9" };
    const issues = checkLineup(
      l,
      [
        { athleteId: "ath_1", availability: "available", eligible: true },
        { athleteId: "ath_2", availability: "unavailable", eligible: true },
        { athleteId: "ath_3", availability: "doubtful", eligible: false },
      ],
      { playersPerSide: 7, maxBench: 5 },
    );
    const msgs = issues.map((i) => `${i.level}:${i.message}`);
    expect(msgs).toContain("error:A picked player is unavailable");
    expect(msgs).toContain("error:A picked player isn't eligible");
    expect(msgs).toContain("error:The captain isn't in the lineup");
    expect(msgs).toContain("warning:5 starting slots empty");
    const removed = removeFromLineup({ ...l, captainId: "ath_1" }, "ath_1");
    expect(removed.captainId).toBeNull();
  });

  it("draws a lineup as a board with names on tokens", () => {
    const l: Lineup = {
      ...assignSlot(base(), "gk", "ath_1"),
      id: "lnp_1",
      title: "Cup",
      sportKey: "football",
      teamId: "tea_u10",
      eventId: null,
      surfaceId: "football-7",
      ownerUserId: "usr_omar",
      sharedWithAthletes: true,
      version: 1,
      updatedAt: "2026-09-28T00:00:00Z",
      archivedAt: null,
    };
    const b = lineupBoard(
      l,
      new Map([["ath_1", { athleteId: "ath_1", label: "Adam", number: 1 }]]),
    );
    expect(b.tokens.find((t) => t.slotId === "gk")).toMatchObject({
      athleteId: "ath_1",
      label: "Adam",
    });
    expect(safeParseBoardContent(b).ok).toBe(true);
  });
});

describe("drills", () => {
  const drill = (patch: Partial<Drill>): Drill => ({
    id: "drl_x",
    title: "Rondo 4v1",
    category: "technical",
    objective: "Quick passing",
    durationMin: 12,
    intensity: 3,
    minPlayers: 5,
    maxPlayers: 10,
    equipment: ["cones", "bibs"],
    coachingPoints: ["Open body shape"],
    tags: ["passing"],
    ageGroups: [],
    sportKey: "football",
    source: "template",
    ownerUserId: null,
    boardId: null,
    version: 1,
    updatedAt: "2026-09-28T00:00:00Z",
    archivedAt: null,
    ...patch,
  });

  it("filters by text, category, players, duration; own first", () => {
    const lib = [
      drill({ id: "drl_1", title: "Zebra passing" }),
      drill({
        id: "drl_2",
        title: "Finishing",
        category: "tactical",
        source: "own",
        durationMin: 25,
      }),
      drill({ id: "drl_3", title: "Swim kick", sportKey: "swimming" }),
      drill({ id: "drl_4", title: "Old", archivedAt: "2026-01-01T00:00:00Z" }),
    ];
    expect(filterDrills(lib, { sportKey: "football" }).map((d) => d.id)).toEqual([
      "drl_2",
      "drl_1",
    ]);
    expect(filterDrills(lib, { q: "OPEN body" }).map((d) => d.id)).toEqual([
      "drl_2",
      "drl_3",
      "drl_1",
    ]);
    expect(filterDrills(lib, { maxDurationMin: 15, players: 6 }).map((d) => d.id)).toEqual([
      "drl_3",
      "drl_1",
    ]);
    expect(filterDrills(lib, { players: 20 })).toHaveLength(0);
  });

  it("validates a draft with field errors", () => {
    const bad = validateDrillDraft({
      title: "x",
      category: "technical",
      objective: "",
      durationMin: 0,
      intensity: 3,
      minPlayers: 6,
      maxPlayers: 4,
      equipment: [],
      coachingPoints: [],
      tags: [],
      ageGroups: [],
    });
    expect(bad.ok).toBe(false);
    expect(bad.ok ? [] : Object.keys(bad.errors)).toEqual(
      expect.arrayContaining(["title", "durationMin"]),
    );
  });
});

describe("session plan", () => {
  const block = (
    id: string,
    phase: PlanBlock["phase"],
    durationMin: number,
    intensity: number,
  ): PlanBlock => ({
    id,
    phase,
    title: id,
    drillId: null,
    durationMin,
    intensity,
    notes: null,
  });

  it("totals minutes, phases, load and average intensity", () => {
    const t = planTotals({
      blocks: [
        block("w", "warm_up", 15, 2),
        block("d", "drill", 30, 4),
        block("g", "game", 20, 5),
        block("c", "cool_down", 10, 1),
      ],
    });
    expect(t).toMatchObject({
      minutes: 75,
      load: 260,
      peakIntensity: 5,
      byPhase: { warm_up: 15, drill: 30, game: 20, cool_down: 10 },
    });
    expect(t.avgIntensity).toBe(3.5);
  });

  it("advises on order, intensity and fit", () => {
    const advice = checkPlan(
      { objectives: "", blocks: [block("d", "drill", 30, 4), block("w", "warm_up", 15, 5)] },
      40,
    ).map((a) => a.message);
    expect(advice).toEqual(
      expect.arrayContaining([
        "Start with a warm-up",
        "Finish with a cool-down",
        "Warm-up after the main work",
        "Warm-up intensity is high",
        "Plan runs 5 min over the session",
      ]),
    );
    expect(
      checkPlan({ objectives: "", blocks: [block("w", "warm_up", 0, 2)] }).some(
        (a) => a.level === "error",
      ),
    ).toBe(true);
  });

  it("moves blocks and fits them to a session length", () => {
    expect(moveBlock(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    const fitted = fitToSession(
      [block("a", "warm_up", 10, 2), block("b", "drill", 30, 3), block("c", "cool_down", 10, 1)],
      60,
    );
    expect(fitted.reduce((s, b) => s + b.durationMin, 0)).toBe(60);
    expect(fitted[1]!.durationMin).toBe(36);
  });
});

describe("swim set builder", () => {
  it("parses whiteboard notation", () => {
    expect(parseSwimSet("8x50 free on 1:00 EN2")).toMatchObject({
      reps: 8,
      distance: 50,
      stroke: "free",
      intervalSec: 60,
      zone: "EN2",
    });
    expect(parseSwimSet("4 × 100 IM @1:45")).toMatchObject({
      reps: 4,
      distance: 100,
      stroke: "im",
      intervalSec: 105,
    });
    expect(parseSwimSet("6x25 fly r15 SP3")).toMatchObject({
      restSec: 15,
      zone: "SP3",
      intervalSec: null,
    });
    expect(parseSwimSet("swim a bit")).toBeNull();
  });

  it("formats with a lane offset and totals by zone", () => {
    const s = parseSwimSet("8x50 free on 1:00 EN2")!;
    expect(formatSwimSet(s, 10)).toBe("8×50 free on 1:10 · EN2");
    const t = swimTotals({
      blocks: [
        { id: "w", title: "Warm-up", rounds: 1, sets: [parseSwimSet("1x400 choice on 7:00 REC")!] },
        { id: "m", title: "Main", rounds: 2, sets: [s] },
      ],
    });
    expect(t.distance).toBe(1200);
    expect(t.byZone.EN2).toBe(800);
    expect(t.seconds).toBe(420 + 2 * 480);
  });
});

describe("technique sequences", () => {
  it("times a sequence (both sides count twice)", () => {
    expect(
      sequenceSeconds({
        title: "Combo",
        beltLevel: null,
        tempoSec: 2,
        steps: [
          {
            id: "s1",
            technique: "kizami-zuki",
            stance: null,
            side: "left",
            reps: 5,
            durationSec: null,
            cue: null,
          },
          {
            id: "s2",
            technique: "mae-geri",
            stance: null,
            side: "both",
            reps: 5,
            durationSec: null,
            cue: null,
          },
          {
            id: "s3",
            technique: "kiba-dachi",
            stance: null,
            side: null,
            reps: 1,
            durationSec: 30,
            cue: "Hold",
          },
        ],
      }),
    ).toBe(10 + 20 + 30);
  });
});
