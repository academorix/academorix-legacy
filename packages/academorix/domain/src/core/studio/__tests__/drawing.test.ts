import { describe, expect, it } from "vitest";

import {
  simplifyStroke,
  strokeToArrowPoints,
  measureMetres,
  formatMetres,
  nextMarkerLabel,
} from "../drawing";
import {
  emptyBoardContent,
  parseBoardContent,
  safeParseBoardContent,
  ArrowSchema,
} from "../schema";
import { surface } from "../surfaces";
import type { BoardContent } from "../schema";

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

describe("stroke simplification", () => {
  it("keeps start and end points", () => {
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < 200; i++) {
      points.push({ x: i * 0.5, y: i * 0.25 });
    }
    const simplified = simplifyStroke(points, 20);
    expect(simplified.length).toBeLessThanOrEqual(20);
    expect(simplified[0]).toEqual(points[0]);
    expect(simplified[simplified.length - 1]).toEqual(points[points.length - 1]);
  });

  it("simplifies a noisy straight line to 2 points", () => {
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < 200; i++) {
      // Mostly straight with tiny noise
      points.push({ x: i * 0.5, y: Math.sin(i * 0.01) * 0.05 });
    }
    const simplified = simplifyStroke(points, 20);
    expect(simplified.length).toBe(2);
  });

  it("keeps endpoints of a circle", () => {
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < 100; i++) {
      const angle = (i / 100) * 2 * Math.PI;
      points.push({ x: 5 + Math.cos(angle), y: 5 + Math.sin(angle) });
    }
    const simplified = simplifyStroke(points, 20);
    expect(simplified.length).toBeLessThanOrEqual(20);
    expect(simplified.length).toBeGreaterThan(2);
    // First point should be preserved
    expect(simplified[0]!.x).toBeCloseTo(points[0]!.x, 5);
    expect(simplified[0]!.y).toBeCloseTo(points[0]!.y, 5);
  });

  it("returns fewer than 2 points unchanged", () => {
    expect(simplifyStroke([])).toEqual([]);
    expect(simplifyStroke([{ x: 1, y: 1 }])).toEqual([{ x: 1, y: 1 }]);
    expect(
      simplifyStroke([
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ]),
    ).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ]);
  });
});

describe("strokeToArrowPoints", () => {
  it("produces valid arrow points", () => {
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < 100; i++) {
      points.push({ x: i * 0.5, y: Math.sin(i * 0.1) * 2 });
    }
    const flat = strokeToArrowPoints(points);
    expect(flat.length).toBeGreaterThanOrEqual(4);
    expect(flat.length % 2).toBe(0);
    // Should pass ArrowSchema points validation
    const parsed = ArrowSchema.shape.points.safeParse(flat);
    expect(parsed.success).toBe(true);
  });

  it("handles an empty stroke", () => {
    const flat = strokeToArrowPoints([]);
    expect(flat).toEqual([0, 0, 0.1, 0]);
  });

  it("handles a single-point stroke", () => {
    const flat = strokeToArrowPoints([{ x: 5, y: 3 }]);
    expect(flat).toEqual([5, 3, 5.1, 3]);
  });
});

describe("distance measurement", () => {
  it("measures 3-4-5 triangle", () => {
    expect(measureMetres({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5.0);
    expect(measureMetres({ x: 0, y: 0 }, { x: 4, y: 3 })).toBe(5.0);
  });

  it("measures pitch length on football-11 surface", () => {
    const s = surface("football-11");
    // Distance between goal-line centres (both ends)
    const d = measureMetres({ x: 0, y: s.field.h / 2 }, { x: s.field.w, y: s.field.h / 2 });
    expect(d).toBe(s.field.w);
  });

  it("rounds to 2 decimal places", () => {
    expect(measureMetres({ x: 0, y: 0 }, { x: 1.111, y: 0 })).toBe(1.11);
    expect(measureMetres({ x: 0, y: 0 }, { x: 0, y: 2.555 })).toBe(2.56);
  });
});

describe("formatMetres", () => {
  it("formats with one decimal", () => {
    expect(formatMetres(5)).toBe("5.0 m");
    expect(formatMetres(12.3)).toBe("12.3 m");
    expect(formatMetres(0)).toBe("0.0 m");
  });
});

describe("next marker label", () => {
  it("finds smallest unused number", () => {
    const b = board({
      notes: [
        { id: "n1", layerId: "notes", x: 0, y: 0, text: "1", style: "marker" },
        { id: "n2", layerId: "notes", x: 1, y: 1, text: "2", style: "marker" },
        { id: "n3", layerId: "notes", x: 2, y: 2, text: "5", style: "marker" },
      ],
    });
    expect(nextMarkerLabel(b, "number")).toBe("3");
  });

  it("wraps after 99 to the smallest unused", () => {
    const notes = [];
    for (let i = 1; i <= 99; i++) {
      if (i !== 7)
        notes.push({
          id: `n${i}`,
          layerId: "notes",
          x: i,
          y: i,
          text: String(i),
          style: "marker" as const,
        });
    }
    const b = board({ notes });
    expect(nextMarkerLabel(b, "number")).toBe("7");
  });

  it("finds smallest unused letter", () => {
    const b = board({
      notes: [
        { id: "n1", layerId: "notes", x: 0, y: 0, text: "A", style: "marker" },
        { id: "n2", layerId: "notes", x: 1, y: 1, text: "B", style: "marker" },
        { id: "n3", layerId: "notes", x: 2, y: 2, text: "D", style: "marker" },
      ],
    });
    expect(nextMarkerLabel(b, "letter")).toBe("C");
  });

  it("moves to AA after Z for letters", () => {
    const notes = [];
    for (let i = 0; i < 26; i++) {
      notes.push({
        id: `n${i}`,
        layerId: "notes",
        x: i,
        y: i,
        text: String.fromCharCode(65 + i),
        style: "marker" as const,
      });
    }
    const b = board({ notes });
    expect(nextMarkerLabel(b, "letter")).toBe("AA");
  });

  it("ignores non-marker notes", () => {
    const b = board({
      notes: [
        { id: "n1", layerId: "notes", x: 0, y: 0, text: "1" },
        { id: "n2", layerId: "notes", x: 1, y: 1, text: "A", style: "marker" },
      ],
    });
    expect(nextMarkerLabel(b, "number")).toBe("1");
  });
});

describe("schema validation for drawing styles", () => {
  it("rejects a line arrow with 6 coords", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 5, 5, 10, 10],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
          style: "line",
        },
      ],
    });
    const res = safeParseBoardContent(b);
    expect(res.ok).toBe(false);
  });

  it("accepts a line arrow with exactly 4 coords", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 5, 5],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
          style: "line",
        },
      ],
    });
    const res = safeParseBoardContent(b);
    expect(res.ok).toBe(true);
  });

  it("rejects a marker with 4-char text", () => {
    const b = board({
      notes: [{ id: "n1", layerId: "notes", x: 0, y: 0, text: "ABCD", style: "marker" }],
    });
    const res = safeParseBoardContent(b);
    expect(res.ok).toBe(false);
  });

  it("accepts a marker with 1-3 char text", () => {
    const b = board({
      notes: [
        { id: "n1", layerId: "notes", x: 0, y: 0, text: "A", style: "marker" },
        { id: "n2", layerId: "notes", x: 1, y: 1, text: "99", style: "marker" },
        { id: "n3", layerId: "notes", x: 2, y: 2, text: "W1", style: "marker" },
      ],
    });
    const res = safeParseBoardContent(b);
    expect(res.ok).toBe(true);
  });

  it("accepts boards without style fields (backwards compat)", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass",
          points: [0, 0, 5, 5],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
      notes: [{ id: "n1", layerId: "notes", x: 0, y: 0, text: "Hello" }],
    });
    const res = safeParseBoardContent(b);
    expect(res.ok).toBe(true);
  });

  it("round-trips a stored board unchanged", () => {
    const original = board({
      tokens: [token("t1", 10, 20)],
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 5, 5, 10, 2, 15, 8],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
          style: "freehand",
        },
      ],
      notes: [
        { id: "n1", layerId: "notes", x: 5, y: 5, text: "Note", style: "text" },
        { id: "n2", layerId: "notes", x: 10, y: 10, text: "1", style: "marker" },
      ],
    });
    const parsed = parseBoardContent(original);
    expect(parsed).toEqual(original);
  });
});
