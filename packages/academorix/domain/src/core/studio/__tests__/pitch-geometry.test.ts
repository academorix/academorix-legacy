import { describe, expect, it } from "vitest";

import { STUDIO_CONFIG } from "../config";
import { curvedArrowPath, pitchGeometry, pitchSize } from "../pitch-geometry";
import { SURFACE_IDS, type Marking } from "../surfaces";

/*
 * Realistic pitch geometry (Studio v2, plan §13): regulation markings in metres for every
 * surface a sport's Studio offers, goals with depth for nets, courts with nets / walls / zones.
 */

const rects = (ms: readonly Marking[]) =>
  ms.filter((m): m is Extract<Marking, { kind: "rect" }> => m.kind === "rect");
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

describe("pitchGeometry", () => {
  it("football 11-a-side: 105 × 68 m with regulation markings", () => {
    const g = pitchGeometry("football-11");
    expect([g.length, g.width]).toEqual([105, 68]);
    expect(pitchSize("football-11")).toEqual({ length: 105, width: 68 });
    const rs = rects(g.lines);
    // Boundary, two penalty areas (16.5 × 40.32), two goal areas (5.5 × 18.32).
    expect(rs.filter((r) => r.w === 105 && r.h === 68)).toHaveLength(1);
    const boxes = rs.filter((r) => near(r.w, 16.5) && near(r.h, 40.32));
    expect(boxes.map((r) => r.x).sort((a, b) => a - b)).toEqual([0, 105 - 16.5]);
    expect(boxes.every((r) => near(r.y, 34 - 20.16))).toBe(true);
    expect(rs.filter((r) => near(r.w, 5.5) && near(r.h, 18.32))).toHaveLength(2);
    // Halfway line, centre circle 9.15 m, centre and penalty spots 11 m from each goal line.
    expect(g.lines).toContainEqual({ kind: "line", points: [52.5, 0, 52.5, 68] });
    expect(g.lines).toContainEqual({ kind: "circle", x: 52.5, y: 34, r: 9.15 });
    expect(g.spots).toEqual(
      expect.arrayContaining([
        { x: 52.5, y: 34 },
        { x: 11, y: 34 },
        { x: 94, y: 34 },
      ]),
    );
    // Penalty arcs outside each box, corner arcs (r 1 m) in the four corners.
    expect(g.lines.filter((m) => m.kind === "arc" && m.r === 9.15)).toHaveLength(2);
    expect(g.lines.filter((m) => m.kind === "arc" && m.r === 1)).toHaveLength(4);
    // Goals 7.32 m wide on both goal lines with a 2 m net; goal frames are not lines.
    expect(g.goals).toEqual([
      { side: "home", kind: "goal", x: 0, y: 34, width: 7.32, depth: 2 },
      { side: "away", kind: "goal", x: 105, y: 34, width: 7.32, depth: 2 },
    ]);
    expect(rs.some((r) => r.x < 0 || r.x + r.w > 105)).toBe(false);
    // Grass: 20 mowing stripes of 5.25 m, 12 cm lines.
    expect(g.stripes).toEqual({ count: 20, width: 5.25 });
    expect(g.lineWidth).toBe(0.12);
    expect(g.finish).toBe("grass");
  });

  it("half and third pitches keep the full pitch's coordinates through a smaller window", () => {
    const full = pitchGeometry("football-11");
    for (const id of ["football-11-half", "football-11-third"] as const) {
      const g = pitchGeometry(id);
      expect(g.lines).toEqual(full.lines);
      expect(g.viewBox.w).toBeLessThan(full.viewBox.w);
    }
  });

  it("courts: hoops, nets, padel glass, volleyball rotations", () => {
    const b = pitchGeometry("basketball-full");
    expect([b.length, b.width]).toEqual([28, 15]);
    expect(b.goals.map((h) => [h.kind, h.x])).toEqual([
      ["hoop", 1.575],
      ["hoop", 28 - 1.575],
    ]);
    expect(b.stripes).toBeNull();
    expect(pitchGeometry("basketball-half").goals).toHaveLength(2);

    const t = pitchGeometry("tennis");
    expect([t.length, t.width]).toEqual([23.77, 10.97]);
    expect(t.net?.points[0]).toBe(11.885);

    const p = pitchGeometry("padel");
    expect([p.length, p.width]).toEqual([20, 10]);
    const glass = p.walls.filter((w) => w.kind === "glass");
    expect(glass).toContainEqual({ kind: "glass", points: [0, 0, 0, 10] });
    expect(glass).toContainEqual({ kind: "glass", points: [20, 0, 20, 10] });
    expect(p.walls.filter((w) => w.kind === "mesh")).toHaveLength(2);

    const v = pitchGeometry("volleyball");
    expect(v.net?.points[0]).toBe(9);
    expect(
      v.zones
        .filter((z) => z.side === "home")
        .map((z) => z.label)
        .sort(),
    ).toEqual(["1", "2", "3", "4", "5", "6"]);
    // Front row (2, 3, 4) sits in the 3 m attack zone next to the net, on both sides.
    for (const front of v.zones.filter((z) => ["2", "3", "4"].includes(z.label))) {
      const nearNet = front.side === "home" ? front.rect.x + front.rect.w : front.rect.x;
      expect(nearNet).toBe(9);
      expect(front.rect.w).toBe(3);
    }
    // Position 1 (server) is the right back: opposite corners for the two sides.
    const h1 = v.zones.find((z) => z.id === "h1")!;
    const a1 = v.zones.find((z) => z.id === "a1")!;
    expect([h1.rect.x, h1.rect.y]).toEqual([0, 6]);
    expect([a1.rect.x + a1.rect.w, a1.rect.y]).toEqual([18, 0]);

    for (const id of ["futsal", "handball"] as const) {
      const g = pitchGeometry(id);
      expect(g.goals.map((x) => x.width)).toEqual([3, 3]);
      expect(g.finish).toBe("sport");
    }
  });

  it("every surface of every sport's Studio has geometry inside its window", () => {
    const offered = new Set<string>();
    for (const cfg of Object.values(STUDIO_CONFIG)) for (const s of cfg.surfaces) offered.add(s);
    expect([...offered].sort()).toEqual([...SURFACE_IDS].sort());
    for (const id of SURFACE_IDS) {
      const g = pitchGeometry(id);
      expect(g.surfaceId).toBe(id);
      expect(g.length).toBeGreaterThan(0);
      expect(g.width).toBeGreaterThan(0);
      expect(g.lines.length).toBeGreaterThan(0);
      expect(g.lineWidth).toBeGreaterThan(0);
      expect(g.stripes ? g.stripes.count % 2 : 0).toBe(0);
      for (const goal of g.goals) {
        expect(goal.y).toBeGreaterThan(g.field.y);
        expect(goal.y).toBeLessThan(g.field.y + g.field.h);
      }
    }
  });

  it("an unknown id falls back to the open field", () => {
    expect(pitchGeometry("moon").surfaceId).toBe("generic-field");
  });
});

describe("curvedArrowPath", () => {
  it("bends to the left of travel and is a quadratic curve", () => {
    const a = curvedArrowPath(0, 0, 10, 0);
    expect(a.d).toBe("M0 0Q5 -1.5 10 0");
    expect(curvedArrowPath(0, 0, 10, 0, 0).d).toBe("M0 0Q5 0 10 0");
  });
});
