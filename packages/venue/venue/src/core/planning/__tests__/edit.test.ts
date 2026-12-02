import { describe, expect, it } from "vitest";

import { checkVenue } from "../checks";
import { KINDS } from "../../model/kinds";
import { levelsOf, parseVenueModel, type VenueModel } from "../../model/model";
import { downtown, marina } from "../../samples/index";
import { parseDxf, underlayFromDxf } from "../../edit/dxf";
import { createHistory, MAX_HISTORY } from "../../edit/history";
import { calibratePlacement, fitWidthScale } from "../../edit/underlay";
import {
  addBuilding,
  addGate,
  addLevel,
  addPath,
  addSpace,
  emptyVenue,
  linkSpace,
  moveBuilding,
  moveSpace,
  nextSpaceId,
  removeBuilding,
  removeGate,
  removeLevel,
  removeSpace,
  renameSpace,
  resizeSpace,
  rotateSpace,
  setPlot,
  setRoomLevel,
  setSpaceKind,
  updatePath,
  VenueEditError,
} from "../../edit/ops";
import {
  nearestEdge,
  resizeRectByHandle,
  rotationFromPointer,
  snapPoint,
  snapRect,
} from "../../edit/snap";

const valid = (m: VenueModel) => {
  const r = parseVenueModel(JSON.parse(JSON.stringify(m)));
  expect(r.ok ? [] : r.problems).toEqual([]);
};
const plain = () => emptyVenue("Test venue", [100, 60]);

describe("an empty venue", () => {
  it("is a valid model: a plain rectangular plot and nothing on it", () => {
    const m = plain();
    valid(m);
    expect(m.plot.outline).toHaveLength(4);
    expect(m.spaces).toHaveLength(0);
  });
});

describe("spaces (E1)", () => {
  it("a padel court dropped on the plot is exactly 20 x 10 m, without typing a number", () => {
    const m = addSpace(plain(), "padel", [50, 30]);
    valid(m);
    const s = m.spaces[0]!;
    expect(s.kind).toBe("padel");
    expect(s.rect[2]).toBe(20);
    expect(s.rect[3]).toBe(10);
    // centred where it was dropped
    expect(s.rect[0] + s.rect[2] / 2).toBe(50);
    expect(s.rect[1] + s.rect[3] / 2).toBe(30);
    expect(checkVenue(m).filter((c) => c.topic === "size" && c.level === "fail")).toEqual([]);
  });

  it("every kind of the library drops at its standard size", () => {
    for (const key of ["football", "futsal", "tennis", "basketball", "pool-hall", "reception"]) {
      const m = addSpace(plain(), key, [50, 30]);
      valid(m);
      expect(m.spaces[0]!.rect.slice(2)).toEqual(KINDS[key]!.standard);
    }
  });

  it("gives each one a name and an id of its own, and never changes the model it was given", () => {
    const base = plain();
    const a = addSpace(base, "padel", [20, 15]);
    const b = addSpace(a, "padel", [60, 15]);
    expect(base.spaces).toHaveLength(0);
    expect(a.spaces).toHaveLength(1);
    expect(b.spaces.map((s) => s.name)).toEqual(["Padel court 1", "Padel court 2"]);
    expect(b.spaces.map((s) => s.id)).toEqual(["padel-1", "padel-2"]);
    expect(nextSpaceId(b, "padel")).toBe("padel-3");
  });

  it("moves, turns, resizes and renames", () => {
    let m = addSpace(plain(), "padel", [50, 30], { id: "p" });
    m = moveSpace(m, "p", [5, -2.5]);
    expect(m.spaces[0]!.rect.slice(0, 2)).toEqual([45, 22.5]);
    m = rotateSpace(m, "p", 90);
    expect(m.spaces[0]!.rotation).toBe(90);
    m = rotateSpace(m, "p", 270);
    expect(m.spaces[0]!.rotation).toBe(-90);
    m = resizeSpace(m, "p", [24, 12]);
    expect(m.spaces[0]!.rect).toEqual([43, 21.5, 24, 12]);
    m = resizeSpace(m, "p", [10, 6], "start");
    expect(m.spaces[0]!.rect).toEqual([43, 21.5, 10, 6]);
    m = renameSpace(m, "p", "  Court A ");
    expect(m.spaces[0]!.name).toBe("Court A");
    expect(renameSpace(m, "p", "   ")).toBe(m);
    valid(m);
  });

  it("changes the kind and drops the numbers of the old one", () => {
    let m = addSpace(plain(), "football", [50, 30], { id: "f" });
    m = { ...m, spaces: [{ ...m.spaces[0]!, spec: { masts: 6 } }] };
    m = setSpaceKind(m, "f", "futsal");
    expect(m.spaces[0]!.kind).toBe("futsal");
    expect(m.spaces[0]!.spec).toBeUndefined();
    expect(setSpaceKind(m, "f", "no-such-kind")).toBe(m);
    valid(m);
  });

  it("links a schedule space to one shape only", () => {
    let m = addSpace(plain(), "padel", [20, 15], { id: "a" });
    m = addSpace(m, "padel", [60, 15], { id: "b" });
    m = linkSpace(m, "a", "res_one");
    m = linkSpace(m, "b", "res_one");
    expect(m.spaces.map((s) => s.resourceId)).toEqual([null, "res_one"]);
    m = linkSpace(m, "b", null);
    expect(m.spaces.every((s) => s.resourceId === null)).toBe(true);
    valid(linkSpace(m, "a", "res_two"));
  });

  it("removing a whole also removes its parts, and nothing else", () => {
    let m = addSpace(plain(), "football", [50, 30], { id: "pitch" });
    m = addSpace(m, "part", [0, 0], { id: "half-a", parentId: "pitch" });
    m = addSpace(m, "padel", [20, 10], { id: "other" });
    expect(m.spaces.find((s) => s.id === "half-a")!.rect[2]).toBe(30);
    valid(m);
    const after = removeSpace(m, "pitch");
    expect(after.spaces.map((s) => s.id)).toEqual(["other"]);
    valid(after);
    expect(removeSpace(m, "missing")).toBe(m);
  });

  it("a part needs its whole", () => {
    expect(() => addSpace(plain(), "part", [10, 10])).toThrow(VenueEditError);
  });

  it("moving and turning a whole takes its parts along", () => {
    let m = addSpace(plain(), "football", [50, 30], { id: "pitch" });
    m = addSpace(m, "part", [0, 0], { id: "half", parentId: "pitch" });
    const before = m.spaces.find((s) => s.id === "half")!.rect;
    m = moveSpace(m, "pitch", [3, 4]);
    const moved = m.spaces.find((s) => s.id === "half")!.rect;
    expect([moved[0] - before[0], moved[1] - before[1]]).toEqual([3, 4]);
    m = rotateSpace(m, "pitch", 90);
    expect(m.spaces.find((s) => s.id === "half")!.rotation).toBe(90);
    valid(m);
    // the part still sits inside its whole after the move and the turn
    expect(checkVenue(m).filter((c) => c.message.includes("is not inside"))).toEqual([]);
  });
});

describe("buildings and levels (E4)", () => {
  it("draws the three-level Marina building from nothing, step by step, and ends equal in shape to the sample", () => {
    const target = marina.buildings[0]!;
    // the plot
    let m = emptyVenue(marina.name, marina.plot.size);
    m = setPlot(m, { outline: marina.plot.outline, pin: marina.plot.pin, bearingDeg: 0 });
    expect(m.plot.size).toEqual(marina.plot.size);
    // the building and its levels
    m = addBuilding(m, target.rect, {
      id: target.id,
      name: target.name,
      level: {
        name: target.levels[0]!.name,
        short: target.levels[0]!.short,
        height: target.levels[0]!.height,
      },
    });
    for (const l of target.levels.slice(1)) m = addLevel(m, target.id, l.name, l.short, l.height);
    valid(m);
    // the rooms, each put on its level
    for (const s of marina.spaces) {
      m = addSpace(m, s.kind, [s.rect[0] + s.rect[2] / 2, s.rect[1] + s.rect[3] / 2], {
        id: s.id,
        size: [s.rect[2], s.rect[3]],
      });
      m = renameSpace(m, s.id, s.name);
      if (s.buildingId) m = setRoomLevel(m, s.id, s.buildingId, s.level);
    }
    valid(m);
    // buildings and levels equal in shape
    expect(m.buildings).toHaveLength(1);
    const b = m.buildings[0]!;
    expect(b.rect).toEqual(target.rect);
    expect(b.name).toBe(target.name);
    expect(b.levels.map((l) => [l.name, l.short, l.height])).toEqual(
      target.levels.map((l) => [l.name, l.short, l.height]),
    );
    // every room is on the same building and level as in the sample
    for (const s of marina.spaces) {
      const got = m.spaces.find((x) => x.id === s.id)!;
      expect(got.buildingId).toBe(s.buildingId);
      expect(got.level).toBe(s.level);
      expect(got.rect).toEqual(s.rect);
      expect(got.name).toBe(s.name);
    }
  });

  it("puts a room on a level, inside the building, and outdoors again", () => {
    let m = addBuilding(plain(), [10, 10, 40, 20], { id: "hall", name: "Hall" });
    m = addLevel(m, "hall", "Level 1", "1", 4);
    m = addSpace(m, "studio", [70, 40], { id: "room" });
    m = setRoomLevel(m, "room", "hall", 1);
    const s = m.spaces[0]!;
    expect([s.buildingId, s.level, s.rotation]).toEqual(["hall", 1, 0]);
    // it moved to stand inside the building
    expect(s.rect[0] + s.rect[2]).toBeLessThanOrEqual(50);
    expect(s.rect[1] + s.rect[3]).toBeLessThanOrEqual(30);
    valid(m);
    expect(setRoomLevel(m, "room", "hall", 9).spaces[0]!.level).toBe(1);
    const out = setRoomLevel(m, "room", null, null).spaces[0]!;
    expect([out.buildingId, out.level]).toEqual([null, null]);
    valid(setRoomLevel(m, "room", null, null));
  });

  it("removing a level steps its rooms down and shifts the ones above", () => {
    let m = addBuilding(plain(), [10, 10, 40, 20], { id: "hall" });
    m = addLevel(m, "hall", "Level 1", "1", 4);
    m = addLevel(m, "hall", "Level 2", "2", 4);
    m = addSpace(m, "studio", [20, 20], { id: "a", buildingId: "hall", level: 1 });
    m = addSpace(m, "studio", [40, 20], { id: "b", buildingId: "hall", level: 2 });
    const after = removeLevel(m, "hall", 1);
    valid(after);
    expect(after.buildings[0]!.levels.map((l) => l.short)).toEqual(["G", "2"]);
    expect(after.spaces.find((s) => s.id === "a")!.level).toBe(0);
    expect(after.spaces.find((s) => s.id === "b")!.level).toBe(1);
    // a building keeps one level
    const one = addBuilding(plain(), [10, 10, 20, 20], { id: "x" });
    expect(removeLevel(one, "x", 0)).toBe(one);
  });

  it("a double-height space keeps its levels in step when one goes", () => {
    const withPool = removeLevel(marina, "centre", 2);
    valid(withPool);
    const pool = withPool.spaces.find((s) => s.id === "pool")!;
    expect(levelsOf(pool)).toEqual([0, 1]);
    expect(withPool.spaces.some((s) => s.level === 2)).toBe(false);
  });

  it("moves a building with its rooms; removing it leaves the rooms outdoors", () => {
    const moved = moveBuilding(marina, "centre", [2, 3]);
    valid(moved);
    expect(moved.buildings[0]!.rect.slice(0, 2)).toEqual([22, 16]);
    expect(moved.spaces.find((s) => s.id === "pool")!.rect.slice(0, 2)).toEqual([22, 16]);
    expect(moved.buildings[0]!.levels[1]!.voids![0]!.slice(0, 2)).toEqual([22, 16]);
    const gone = removeBuilding(marina, "centre");
    expect(gone.buildings).toHaveLength(0);
    expect(gone.spaces).toHaveLength(marina.spaces.length);
    expect(gone.spaces.every((s) => s.buildingId === null && s.level === null)).toBe(true);
    expect(parseVenueModel(JSON.parse(JSON.stringify(gone))).ok).toBe(true);
  });
});

describe("gates, paths and the plot", () => {
  it("adds a gate on an edge, keeps it on the edge, and removes it", () => {
    let m = addGate(plain(), 0, 1, 4);
    expect(m.gates[0]!.at).toBe(2); // clamped so the gate stays on its edge
    m = addGate(m, 1, 30, 6, { name: "Main gate" });
    expect(m.gates.map((g) => g.name)).toEqual(["Gate 1", "Main gate"]);
    valid(m);
    expect(removeGate(m, "gate-1").gates).toHaveLength(1);
    expect(addGate(m, 9, 1)).toBe(m);
  });

  it("changes a path's width within 0.5 m to 30 m", () => {
    const m = addPath(
      plain(),
      [
        [10, 10],
        [10, 40],
      ],
      3,
      { id: "p" },
    );
    expect(updatePath(m, "p", { width: 6 }).paths[0]!.width).toBe(6);
    expect(updatePath(m, "p", { width: 99 }).paths[0]!.width).toBe(30);
    expect(updatePath(m, "q", { width: 6 })).toBe(m);
  });

  it("adds a path", () => {
    const m = addPath(plain(), [
      [10, 10],
      [10, 40],
      [50, 40],
    ]);
    valid(m);
    expect(m.paths[0]!.width).toBe(3);
    expect(addPath(m, [[1, 1]])).toBe(m);
  });

  it("sets the plot: the extent follows the outline and gates on lost edges go", () => {
    let m = addGate(plain(), 3, 10, 4);
    m = setPlot(m, {
      outline: [
        [0, 0],
        [80, 0],
        [80, 50],
      ],
      pin: { lat: 25.2, lng: 55.3 },
      bearingDeg: 12,
    });
    valid(m);
    expect(m.plot.size).toEqual([81, 51]);
    expect(m.plot.pin).toEqual({ lat: 25.2, lng: 55.3 });
    expect(m.plot.bearingDeg).toBe(12);
    expect(m.gates).toHaveLength(0);
  });

  it("works on a sample too, and leaves it alone", () => {
    const before = JSON.stringify(downtown);
    const m = addSpace(downtown, "padel", [30, 60]);
    valid(m);
    expect(JSON.stringify(downtown)).toBe(before);
    expect(m.spaces).toHaveLength(downtown.spaces.length + 1);
  });
});

describe("snapping (E1)", () => {
  it("snaps a dropped rectangle's edges to the 0.5 m grid", () => {
    const r = snapRect(plain(), [10.2, 7.3, 20, 10]);
    expect(r.rect.slice(0, 2)).toEqual([10, 7.5]);
    expect(r.guides).toEqual([]);
  });

  it("snaps to a neighbour's edge within 0.6 m and returns the guide to draw", () => {
    const m = addSpace(plain(), "padel", [30, 15], { id: "a" }); // x 20..40, y 10..20
    const r = snapRect(m, [40.4, 31, 20, 10]); // its left edge is 0.4 m from a's right edge
    expect(r.rect[0]).toBe(40);
    const g = r.guides.find((x) => x.axis === "x")!;
    expect(g.at).toBe(40);
    expect(g.with).toBe("space");
  });

  it("does not snap to a neighbour farther than 0.6 m (the grid takes it)", () => {
    const m = addSpace(plain(), "padel", [30, 15], { id: "a" });
    const r = snapRect(m, [41, 31, 20, 10]);
    expect(r.rect[0]).toBe(41);
    expect(r.guides).toEqual([]);
  });

  it("snaps to the plot outline", () => {
    const r = snapRect(plain(), [0.4, 20, 20, 10], 0, { grid: 0 });
    expect(r.rect[0]).toBe(0);
    expect(r.guides[0]!.with).toBe("plot");
  });

  it("ignores the spaces that are being moved, and spaces of other levels", () => {
    const m = addSpace(plain(), "padel", [30, 15], { id: "a" });
    const own = snapRect(m, [40.4, 31, 20, 10], 0, { ignore: ["a"], grid: 0 });
    expect(own.rect[0]).toBe(40.4);
    const up = snapRect(m, [40.4, 31, 20, 10], 0, { level: 1, grid: 0 });
    expect(up.rect[0]).toBe(40.4);
  });

  // E-fix 5: the grid takes the LEFT and TOP edge (the docstring's rule); before, whichever of the left edge, the
  // centre or the right edge was nearest a grid line moved there, so a 5.3 m wide space could start off the grid.
  it("puts the left and top edges on the grid, not the centre or the right edge", () => {
    const r = snapRect(plain(), [10.2, 7.3, 5.3, 4.1]);
    expect(r.rect[0]).toBe(10); // the right edge (15.5) is already on the grid and used to win
    expect(r.rect[1]).toBe(7.5);
    expect(r.guides).toEqual([]);
    const p = snapRect(plain(), [20.3, 20.3, 7.2, 3.9]);
    expect(p.rect.slice(0, 2)).toEqual([20.5, 20.5]);
  });

  it("a neighbour still wins over the grid for any of the three edges of the box", () => {
    const m = addSpace(plain(), "padel", [30, 15], { id: "a" }); // x 20..40
    // the dropped box spans 19.6..39.6: its edges are 0.4 m from a's edges (20 and 40), none on the grid
    const r = snapRect(m, [19.6, 31, 20, 10]);
    expect(r.rect[0]).toBe(20);
    expect(r.guides.find((g) => g.axis === "x")!.with).toBe("space");
  });

  // E-fix 6: an outdoor space snaps against outdoor neighbours whatever floor the editor shows.
  it("an outdoor drop snaps to outdoor neighbours while an upper level is edited", () => {
    const m = addSpace(plain(), "padel", [30, 15], { id: "a" }); // outdoors, x 20..40
    const asRoomUpstairs = snapRect(m, [40.4, 31, 20, 10], 0, { level: 1, grid: 0 });
    expect(asRoomUpstairs.rect[0]).toBe(40.4); // a room on level 1 does not follow an outdoor neighbour
    const outdoor = snapRect(m, [40.4, 31, 20, 10], 0, { level: 1, outdoor: true, grid: 0 });
    expect(outdoor.rect[0]).toBe(40);
    expect(outdoor.guides.find((g) => g.axis === "x")!.with).toBe("space");
  });

  it("moving an outdoor space snaps to outdoor neighbours on an upper level without asking", () => {
    let m = addSpace(plain(), "padel", [30, 15], { id: "a" });
    m = addSpace(m, "padel", [70, 45], { id: "b" });
    const r = snapRect(m, [40.4, 31, 20, 10], 0, { ignore: ["b"], level: 1, grid: 0 });
    expect(r.rect[0]).toBe(40);
  });

  it("snaps a point and finds the nearest plot edge for a gate", () => {
    const p = snapPoint(plain(), [0.3, 12.1]);
    expect(p.point).toEqual([0, 12]);
    const e = nearestEdge(plain(), [50, 1.5])!;
    expect(e.edge).toBe(0);
    expect(e.at).toBe(50);
    expect(e.distance).toBeCloseTo(1.5);
  });
});

describe("handles", () => {
  it("resizes from a side and keeps the opposite side where it is", () => {
    expect(resizeRectByHandle([10, 10, 20, 10], 0, "e", [35, 15])).toEqual([10, 10, 25, 10]);
    expect(resizeRectByHandle([10, 10, 20, 10], 0, "w", [5, 15])).toEqual([5, 10, 25, 10]);
    expect(resizeRectByHandle([10, 10, 20, 10], 0, "se", [32, 24])).toEqual([10, 10, 22, 14]);
    expect(resizeRectByHandle([10, 10, 20, 10], 0, "n", [20, 100])[3]).toBe(0.5);
  });

  it("keeps the opposite side fixed on a turned space", () => {
    const rect: [number, number, number, number] = [10, 10, 20, 10];
    const turned = resizeRectByHandle(rect, 90, "e", [20, 40], 0.5);
    // turned 90 degrees clockwise, its east side faces down; dragging it to y = 40 stretches the width
    expect(turned[2]).toBeGreaterThan(20);
    const corners = (r: number[], rot: number) => {
      const cx = r[0]! + r[2]! / 2;
      const cy = r[1]! + r[3]! / 2;
      const a = (rot * Math.PI) / 180;
      return [-1, 1].map((sx) => [
        cx + ((sx * r[2]!) / 2) * Math.cos(a),
        cy + ((sx * r[2]!) / 2) * Math.sin(a),
      ]);
    };
    // the west side's middle (the fixed one) did not move
    expect(corners(turned, 90)[0]![0]).toBeCloseTo(corners(rect, 90)[0]![0]!, 1);
    expect(corners(turned, 90)[0]![1]).toBeCloseTo(corners(rect, 90)[0]![1]!, 1);
  });

  it("turns by steps of 5 degrees", () => {
    expect(rotationFromPointer([0, 0], [0, -10])).toBe(0);
    expect(rotationFromPointer([0, 0], [10, 0])).toBe(90);
    expect(rotationFromPointer([0, 0], [10, -10.7], 0)).toBeCloseTo(43.2, 0);
  });
});

describe("history (E7)", () => {
  it("undoes and redoes, and a step after an undo clears the redo", () => {
    const a = plain();
    const b = addSpace(a, "padel", [20, 15]);
    const c = addSpace(b, "padel", [60, 15]);
    let h = createHistory(a).push(b).push(c);
    expect(h.present).toBe(c);
    expect([h.canUndo, h.canRedo]).toEqual([true, false]);
    h = h.undo();
    expect(h.present).toBe(b);
    h = h.undo();
    expect([h.present, h.canUndo, h.canRedo]).toEqual([a, false, true]);
    expect(h.undo()).toBe(h);
    h = h.redo().redo();
    expect(h.present).toBe(c);
    expect(h.redo()).toBe(h);
    h = h.undo().push(addSpace(b, "tennis", [30, 40]));
    expect(h.canRedo).toBe(false);
    expect(h.present.spaces.map((s) => s.kind)).toEqual(["padel", "tennis"]);
  });

  it("replace changes the present model without a step of its own", () => {
    const a = plain();
    const b = addSpace(a, "padel", [20, 15]);
    const c = addSpace(a, "padel", [25, 15]);
    const h = createHistory(a).push(b).replace(c);
    expect(h.present).toBe(c);
    expect(h.past).toEqual([a]);
    expect(h.undo().present).toBe(a);
  });

  it("the same model again is not a step; the oldest steps fall away past 200", () => {
    const a = plain();
    expect(createHistory(a).push(a).canUndo).toBe(false);
    let h = createHistory(a);
    let m = a;
    for (let i = 0; i < MAX_HISTORY + 20; i++) {
      m = { ...m, name: `v${i}` };
      h = h.push(m);
    }
    expect(h.past).toHaveLength(MAX_HISTORY);
    let back = h;
    for (let i = 0; i < MAX_HISTORY; i++) back = back.undo();
    expect(back.canUndo).toBe(false);
    expect(back.present.name).toBe("v19");
  });
});

describe("DXF reader (E3)", () => {
  const dxf = (units: number | null) =>
    [
      "0",
      "SECTION",
      "2",
      "HEADER",
      ...(units === null ? [] : ["9", "$INSUNITS", "70", String(units)]),
      "0",
      "ENDSEC",
      "0",
      "SECTION",
      "2",
      "BLOCKS",
      "0",
      "BLOCK",
      "0",
      "LINE",
      "10",
      "900",
      "20",
      "900",
      "11",
      "999",
      "21",
      "999",
      "0",
      "ENDBLK",
      "0",
      "ENDSEC",
      "0",
      "SECTION",
      "2",
      "ENTITIES",
      // a line from (0,0) to (40000,0)
      "0",
      "LINE",
      "8",
      "walls",
      "10",
      "0",
      "20",
      "0",
      "11",
      "40000",
      "21",
      "0",
      // a closed lwpolyline 0,0 - 40000,0 - 40000,20000 - 0,20000
      "0",
      "LWPOLYLINE",
      "90",
      "4",
      "70",
      "1",
      "10",
      "0",
      "20",
      "0",
      "10",
      "40000",
      "20",
      "0",
      "10",
      "40000",
      "20",
      "20000",
      "10",
      "0",
      "20",
      "20000",
      // an old-style polyline, open, two vertices
      "0",
      "POLYLINE",
      "70",
      "0",
      "0",
      "VERTEX",
      "10",
      "1000",
      "20",
      "1000",
      "0",
      "VERTEX",
      "10",
      "2000",
      "20",
      "1000",
      "0",
      "SEQEND",
      // a circle and a quarter arc
      "0",
      "CIRCLE",
      "10",
      "10000",
      "20",
      "10000",
      "40",
      "500",
      "0",
      "ARC",
      "10",
      "0",
      "20",
      "0",
      "40",
      "1000",
      "50",
      "0",
      "51",
      "90",
      // ignored
      "0",
      "INSERT",
      "2",
      "TREE",
      "10",
      "5",
      "20",
      "5",
      "0",
      "TEXT",
      "10",
      "5",
      "20",
      "5",
      "1",
      "hello",
      "0",
      "ENDSEC",
      "0",
      "EOF",
    ].join("\r\n");

  it("reads lines, polylines (closed and old style), circles and arcs, and ignores INSERT", () => {
    const d = parseDxf(dxf(4));
    expect(d.counts).toEqual({ line: 1, polyline: 2, circle: 1, arc: 1, ignored: 2 });
    // 1 line + 4 (closed rectangle) + 1 (open polyline) + 48 (circle) + arc segments
    expect(d.segments.length).toBe(1 + 4 + 1 + 48 + 12);
    expect(d.extent).toEqual({ min: [0, 0], max: [40000, 20000] });
    // the BLOCKS section is not read
    expect(d.segments.some((s) => s[0] === 900)).toBe(false);
  });

  it("takes the unit from $INSUNITS: millimetres, centimetres, metres, inches, feet", () => {
    expect(parseDxf(dxf(4)).metresPerUnit).toBe(0.001);
    expect(parseDxf(dxf(5)).metresPerUnit).toBe(0.01);
    expect(parseDxf(dxf(6)).metresPerUnit).toBe(1);
    expect(parseDxf(dxf(1)).metresPerUnit).toBe(0.0254);
    expect(parseDxf(dxf(2)).metresPerUnit).toBe(0.3048);
    expect(parseDxf(dxf(0)).metresPerUnit).toBeNull();
    expect(parseDxf(dxf(null)).insUnits).toBeNull();
  });

  it("gives an underlay in metres with y down and the origin at the top-left", () => {
    const u = underlayFromDxf(dxf(4));
    expect(u.extentMetres).toEqual([40, 20]);
    // the line along y = 0 (the bottom of the drawing) is at the bottom of the plan frame
    expect(u.segments[0]).toEqual([0, 20, 40, 20]);
    // the top edge of the rectangle (y = 20000) is at plan y = 0
    expect(u.segments[3]).toEqual([40, 0, 0, 0]);
  });

  it("without a unit it asks for a scale: extent unknown, segments in drawing units", () => {
    const u = underlayFromDxf(dxf(null));
    expect(u.extentMetres).toBeNull();
    expect(u.sizeUnits).toEqual([40000, 20000]);
    expect(u.segments[0]).toEqual([0, 20000, 40000, 20000]);
  });

  it("answers an empty drawing and nonsense without throwing", () => {
    expect(underlayFromDxf("").segments).toEqual([]);
    expect(underlayFromDxf("not a dxf at all\nreally").extentMetres).toBeNull();
  });
});

describe("underlay scale (E3)", () => {
  it("a plan with a marked 40 m line places shapes to that scale", () => {
    // a picture 1000 px wide shown at 0.05 m per pixel; two points 800 px apart show as 40 m, typed as 32 m
    const pl = { at: [10, 5] as [number, number], scale: 0.05 };
    const a: [number, number] = [20, 15];
    const b: [number, number] = [60, 15];
    const next = calibratePlacement(pl, a, b, 32);
    expect(next.scale).toBeCloseTo(0.04, 6);
    // the point that was marked first stays where it was on the plan
    const before = [pl.at[0] + ((a[0] - pl.at[0]) / pl.scale) * pl.scale, 0];
    const px = (a[0] - pl.at[0]) / pl.scale;
    expect(next.at[0] + px * next.scale).toBeCloseTo(a[0], 2);
    expect(before[0]).toBeCloseTo(a[0], 6);
    // and the marked length now measures what was typed
    const pxB = (b[0] - pl.at[0]) / pl.scale;
    expect((pxB - px) * next.scale).toBeCloseTo(32, 2);
  });

  it("ignores nonsense and gives a first guess that fits the plot's width", () => {
    const pl = { at: [0, 0] as [number, number], scale: 1 };
    expect(calibratePlacement(pl, [1, 1], [1, 1], 5)).toBe(pl);
    expect(calibratePlacement(pl, [1, 1], [4, 5], -2)).toBe(pl);
    expect(fitWidthScale(100, 2000)).toBe(0.05);
    expect(fitWidthScale(100, 0)).toBe(1);
  });
});
