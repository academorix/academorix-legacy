import { describe, expect, it } from "vitest";

import { ARROW_TYPES } from "../schema";
import {
  AI_CURSOR_PAINT,
  ARROW_PAINT,
  EQUIPMENT_PAINT,
  EVENT_PAINT,
  GROUND_PAINT,
  REALISTIC_FINISH,
  REALISTIC_FIXTURE,
  RUNOFF,
  STATUS_PAINT,
  TOKEN_PAINT,
  ZONE_PAINT,
  arrowHead,
  tokenRadius,
  wavyPoints,
} from "../board-palette";

const HEX = /^#[0-9a-f]{6}$/;
const GROUNDS = ["grass", "court", "hard", "indoor"] as const;

describe("board paint", () => {
  it("paints every ground, with a run-off, in hex (the board keeps its colours in both themes)", () => {
    for (const g of GROUNDS) {
      expect(GROUND_PAINT[g].fill).toMatch(HEX);
      expect(GROUND_PAINT[g].stripe).toMatch(HEX);
      expect(GROUND_PAINT[g].line).toMatch(/^rgba\(255,255,255,0\.\d+\)$/);
      expect(RUNOFF[g]).toMatch(HEX);
    }
    expect(Object.keys(GROUND_PAINT).sort()).toEqual([...GROUNDS].sort());
    expect(Object.keys(RUNOFF).sort()).toEqual([...GROUNDS].sort());
  });

  it("the console and mobile copies agreed on these hexes (spot check of the values both held)", () => {
    expect(GROUND_PAINT.grass.fill).toBe("#2f7a4b");
    expect(RUNOFF.indoor).toBe("#a9763f");
    expect(TOKEN_PAINT.player.fill).toBe("#c6f432");
    expect(TOKEN_PAINT.opponent).toEqual({ fill: "#e5484d", text: "#ffffff", stroke: "#4a0d10" });
    expect(ZONE_PAINT.info).toBe("#5ab0ff");
    expect(EQUIPMENT_PAINT.cone).toBe("#ff8a1f");
    expect(STATUS_PAINT.rsvpConfirmed).toBe("#3ddc84");
  });

  it("every token kind and arrow type has paint", () => {
    expect(Object.keys(TOKEN_PAINT).sort()).toEqual(["ball", "coach", "opponent", "player"]);
    for (const t of ARROW_TYPES) {
      expect(ARROW_PAINT[t].color).toMatch(HEX);
      expect(ARROW_PAINT[t].width).toBeGreaterThan(0);
    }
    // Only a run is dashed: shape, not colour alone.
    expect(ARROW_PAINT.run.dash).toEqual([0.8, 0.6]);
    expect(ARROW_PAINT.pass.dash).toBeNull();
  });

  it("event marks include the heat colour (the mobile copy lacked it)", () => {
    expect(EVENT_PAINT.heat).toBe("#ff8a1f");
    expect(Object.keys(EVENT_PAINT).sort()).toEqual([
      "fail",
      "heat",
      "marker",
      "outline",
      "success",
    ]);
  });

  it("keeps the mobile-only realistic pitch and AI cursor paint", () => {
    expect(Object.keys(REALISTIC_FINISH).sort()).toEqual(["grass", "hard", "sport", "wood"]);
    expect(REALISTIC_FINISH.grass.base).toBe("#2e7d47");
    expect(REALISTIC_FINISH.hard.stripe).toBeNull();
    expect(REALISTIC_FIXTURE.hoop).toBe("#ff7a1a");
    expect(AI_CURSOR_PAINT.fill).toBe("#b5ff56");
  });
});

describe("tokenRadius", () => {
  it("scales with the surface and stays between 0.5 and 2.2 metres", () => {
    expect(tokenRadius(10)).toBe(0.5);
    expect(tokenRadius(40)).toBe(1);
    expect(tokenRadius(68)).toBeCloseTo(1.7);
    expect(tokenRadius(500)).toBe(2.2);
  });
});

describe("wavyPoints", () => {
  it("zig-zags a segment with straight ends, in flat x,y pairs", () => {
    const out = wavyPoints([0, 0, 10, 0], 0.5, 2);
    // len 10, wavelength 2 -> 10 steps -> 11 points.
    expect(out).toHaveLength(22);
    expect(out.slice(0, 2)).toEqual([0, 0]);
    expect(out.slice(-2)).toEqual([10, 0]);
    // The second-last point is straight too; an inner point is offset sideways (y), not along x.
    expect(out[19]).toBeCloseTo(0);
    expect(Math.abs(out[3]!)).toBeCloseTo(0.5);
    expect(out[3]).toBeCloseTo(-out[5]!);
  });

  it("skips zero-length segments and needs at least two points", () => {
    expect(wavyPoints([1, 1, 1, 1], 0.5, 2)).toEqual([]);
    expect(wavyPoints([1, 1], 0.5, 2)).toEqual([]);
    expect(wavyPoints([], 0.5, 2)).toEqual([]);
  });
});

describe("arrowHead", () => {
  it("is a base, tip, base triangle with the tip on the path's last point", () => {
    const head = arrowHead([0, 0, 5, 0], 1);
    expect(head).toHaveLength(6);
    expect(head[2]).toBe(5);
    expect(head[3]).toBe(0);
    // Symmetric about the path: the two base points mirror in y and share x.
    expect(head[0]).toBeCloseTo(head[4]!);
    expect(head[1]).toBeCloseTo(-head[5]!);
    expect(head[0]).toBeLessThan(5);
  });
});

describe("wavyPoints and arrowHead on bad input (lead F67)", () => {
  it("a zero, negative or non-finite wavelength draws the path straight, and returns", () => {
    for (const wavelength of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(wavyPoints([0, 0, 10, 0], 1, wavelength)).toEqual([0, 0, 10, 0]);
    }
    expect(wavyPoints([0, 0, 10, 0], Number.NaN, 2)).toEqual([0, 0, 10, 0]);
  });

  it("never returns a NaN, skips a segment with a non-finite end, and caps the steps", () => {
    const out = wavyPoints([0, 0, Number.NaN, 5, 10, 0, 20, 0], 1, 2);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
    const huge = wavyPoints([0, 0, 1e9, 0], 1, 1e-9);
    expect(huge.length).toBeLessThanOrEqual(2 * 2001 + 2);
  });

  it("keeps the normal zig-zag for good input", () => {
    const out = wavyPoints([0, 0, 10, 0], 1, 2);
    expect(out.length).toBeGreaterThan(4);
    expect(out[0]).toBe(0);
    expect(out[out.length - 2]).toBeCloseTo(10);
  });

  it("arrowHead gives an empty list, not NaN, for too few points or a bad number", () => {
    expect(arrowHead([], 2)).toEqual([]);
    expect(arrowHead([1, 2], 2)).toEqual([]);
    expect(arrowHead([0, 0, 5, 0], Number.NaN)).toEqual([]);
    expect(arrowHead([0, 0, Number.NaN, 0], 2)).toEqual([]);
    expect(arrowHead([0, 0, 5, 0], 2)).toHaveLength(6);
  });
});
