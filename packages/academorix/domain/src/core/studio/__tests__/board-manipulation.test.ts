import { describe, expect, it } from "vitest";
import {
  bringToFront,
  curveArrow,
  dropAthlete,
  nearestToken,
  placeAthlete,
  removeFromBoard,
  replaceAthlete,
  reverseArrow,
  sendToBack,
  toggleLayerLock,
  unassignToken,
} from "../board-manipulation";
import { emptyBoardContent, parseBoardContent } from "../schema";
import type { BoardContent } from "../schema";
import { screenToSurface, surfaceToScreen, zoomAt, type Viewport } from "../snap";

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

describe("placeAthlete", () => {
  it("places on empty adds a token", () => {
    const b = board();
    const result = placeAthlete(
      b,
      { athleteId: "ath_1", label: "Player 1", number: 10 },
      { x: 5, y: 5 },
    );
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0]).toMatchObject({
      athleteId: "ath_1",
      label: "Player 1",
      number: 10,
      x: 5,
      y: 5,
    });
    expect(parseBoardContent(result)).toBeDefined();
  });

  it("places on a token replaces the occupant", () => {
    const b = board({
      tokens: [token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 })],
    });
    const result = placeAthlete(
      b,
      { athleteId: "ath_2", label: "P2", number: 2 },
      { tokenId: "t1" },
    );
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0]).toMatchObject({
      athleteId: "ath_2",
      label: "P2",
      number: 2,
    });
    expect(parseBoardContent(result)).toBeDefined();
  });
});

describe("replaceAthlete", () => {
  it("replaces on an occupied token keeps the displaced athlete on the board as generic", () => {
    const b = board({
      tokens: [
        token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 }),
        token("t2", 20, 20, { athleteId: null, label: "GK", number: null, role: "GK" }),
      ],
    });
    const result = replaceAthlete(b, "t1", { athleteId: "ath_2", label: "P2", number: 2 });

    // The displaced athlete should become generic
    const displaced = result.tokens.find((t) => t.id === "t1");
    expect(displaced).toBeDefined();
    expect(displaced!.athleteId).toBe("ath_2");
    expect(displaced!.label).toBe("P2");
    expect(displaced!.number).toBe(2);

    // Validate schema
    expect(parseBoardContent(result)).toBeDefined();
  });

  it("moving an athlete that is already on another token leaves exactly one token with them", () => {
    const b = board({
      tokens: [
        token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 }),
        token("t2", 20, 20, { athleteId: null, label: "CB", number: null }),
      ],
    });
    // Place athlete on t1
    let result = placeAthlete(b, { athleteId: "ath_1", label: "P1", number: 1 }, { tokenId: "t1" });
    // Now move them to t2
    result = placeAthlete(
      result,
      { athleteId: "ath_1", label: "P1", number: 1 },
      { tokenId: "t2" },
    );

    // Should have exactly one token with the athlete
    const tokensWithAthlete = result.tokens.filter((t) => t.athleteId === "ath_1");
    expect(tokensWithAthlete).toHaveLength(1);
    expect(tokensWithAthlete[0]!.id).toBe("t2");

    // Validate schema
    expect(parseBoardContent(result)).toBeDefined();
  });

  it("replacing removes the athlete from any other token", () => {
    const b = board({
      tokens: [
        token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 }),
        token("t2", 20, 20, { athleteId: null, label: "CB", number: null }),
      ],
    });
    const result = replaceAthlete(b, "t2", { athleteId: "ath_1", label: "P1", number: 1 });

    // t1 should now be generic
    const t1 = result.tokens.find((t) => t.id === "t1");
    expect(t1!.athleteId).toBeNull();

    // t2 should have the athlete
    const t2 = result.tokens.find((t) => t.id === "t2");
    expect(t2!.athleteId).toBe("ath_1");

    // Validate schema
    expect(parseBoardContent(result)).toBeDefined();
  });
});

describe("unassignToken", () => {
  it("keeps the token, clears athleteId", () => {
    const b = board({
      tokens: [token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 })],
    });
    const result = unassignToken(b, "t1");

    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0]!.athleteId).toBeNull();
    expect(result.tokens[0]!.label).toBe("");
    expect(result.tokens[0]!.number).toBeNull();

    expect(parseBoardContent(result)).toBeDefined();
  });
});

describe("removeFromBoard", () => {
  it("unassign mode keeps the token", () => {
    const b = board({
      tokens: [token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 })],
    });
    const result = removeFromBoard(b, "t1", "unassign");

    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0]!.athleteId).toBeNull();
  });

  it("delete mode removes the token", () => {
    const b = board({
      tokens: [token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 })],
    });
    const result = removeFromBoard(b, "t1", "delete");

    expect(result.tokens).toHaveLength(0);
  });

  it("delete detaches an attached arrow", () => {
    const b = board({
      tokens: [
        token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 }),
        token("t2", 20, 20, { athleteId: null, label: "CB", number: null }),
      ],
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass",
          points: [10, 10, 20, 20],
          fromTokenId: "t1",
          toTokenId: "t2",
          appearsAt: 0,
          label: null,
        },
      ],
    });
    const result = removeFromBoard(b, "t1", "delete");

    // Arrow should still exist but fromTokenId should be null
    const arrow = result.arrows.find((a) => a.id === "a1");
    expect(arrow).toBeDefined();
    expect(arrow!.fromTokenId).toBeNull();
    expect(arrow!.toTokenId).toBe("t2");
  });

  it("delete detaches a keyframe position", () => {
    const b = board({
      tokens: [token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 })],
      frames: [
        {
          id: "f1",
          durationMs: 800,
          positions: { t1: { x: 15, y: 15 } },
          label: null,
        },
      ],
    });
    const result = removeFromBoard(b, "t1", "delete");

    // Keyframe should no longer reference t1
    expect(result.frames[0]!.positions["t1"]).toBeUndefined();
  });
});

describe("nearestToken", () => {
  it("respects radius", () => {
    const b = board({
      tokens: [token("t1", 10, 10)],
    });
    const positions = new Map([["t1", { x: 10, y: 10 }]]);

    expect(nearestToken(b, positions, { x: 15, y: 15 }, 0.5)).toBeNull();
    expect(nearestToken(b, positions, { x: 10, y: 10 }, 5)).toBeDefined();
  });

  it("picks the nearest", () => {
    const b = board({
      tokens: [token("t1", 10, 10), token("t2", 20, 20)],
    });
    const positions = new Map([
      ["t1", { x: 10, y: 10 }],
      ["t2", { x: 20, y: 20 }],
    ]);

    const nearest = nearestToken(b, positions, { x: 11, y: 11 }, 100);
    expect(nearest!.id).toBe("t1");
  });

  it("ignores hidden layers", () => {
    const b = board({
      layers: [
        { id: "players", name: "Players", visible: false, locked: false },
        { id: "drawing", name: "Arrows", visible: true, locked: false },
      ],
      tokens: [token("t1", 10, 10)],
    });
    const positions = new Map([["t1", { x: 10, y: 10 }]]);

    expect(nearestToken(b, positions, { x: 10, y: 10 }, 100)).toBeNull();
  });

  it("ignores non-player tokens", () => {
    const b = board({
      tokens: [{ ...token("t1", 10, 10), kind: "opponent" }],
    });
    const positions = new Map([["t1", { x: 10, y: 10 }]]);

    expect(nearestToken(b, positions, { x: 10, y: 10 }, 100)).toBeNull();
  });
});

describe("dropAthlete", () => {
  it("drop onto a token replaces the athlete", () => {
    const b = board({
      tokens: [token("t1", 10, 10, { athleteId: "ath_1", label: "P1", number: 1 })],
    });
    const positions = new Map([["t1", { x: 10, y: 10 }]]);

    const result = dropAthlete(
      b,
      { athleteId: "ath_2", label: "P2", number: 2 },
      { x: 10, y: 10 },
      { positions, radius: 5 },
    );

    expect(result.replaced).toBe(true);
    expect(result.tokenId).toBe("t1");
    expect(result.content.tokens[0]!.athleteId).toBe("ath_2");
    expect(parseBoardContent(result.content)).toBeDefined();
  });

  it("drop on empty pitch creates a new token", () => {
    const b = board();
    const positions = new Map();

    const result = dropAthlete(
      b,
      { athleteId: "ath_1", label: "P1", number: 1 },
      { x: 50, y: 30 },
      { positions, radius: 5 },
    );

    expect(result.replaced).toBe(false);
    expect(result.content.tokens).toHaveLength(1);
    expect(result.content.tokens[0]!.x).toBe(50);
    expect(result.content.tokens[0]!.y).toBe(30);
    expect(parseBoardContent(result.content)).toBeDefined();
  });
});

describe("bringToFront / sendToBack", () => {
  it("bringToFront moves elements to the end, preserving relative order", () => {
    const b = board({
      tokens: [token("t1", 0, 0), token("t2", 1, 1), token("t3", 2, 2)],
    });
    const result = bringToFront(b, ["t1", "t3"]);

    expect(result.tokens.map((t) => t.id)).toEqual(["t2", "t1", "t3"]);
  });

  it("sendToBack moves elements to the start, preserving relative order", () => {
    const b = board({
      tokens: [token("t1", 0, 0), token("t2", 1, 1), token("t3", 2, 2)],
    });
    const result = sendToBack(b, ["t1", "t3"]);

    expect(result.tokens.map((t) => t.id)).toEqual(["t1", "t3", "t2"]);
  });
});

describe("reverseArrow", () => {
  it("reverses arrow points and swaps tokens", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass",
          points: [0, 0, 10, 10],
          fromTokenId: "t1",
          toTokenId: "t2",
          appearsAt: 0,
          label: null,
        },
      ],
    });
    const result = reverseArrow(b, "a1");

    expect(result.arrows[0]!.points).toEqual([10, 10, 0, 0]);
    expect(result.arrows[0]!.fromTokenId).toBe("t2");
    expect(result.arrows[0]!.toTokenId).toBe("t1");
  });

  it("reverseArrow twice is the identity", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass",
          points: [0, 0, 10, 10],
          fromTokenId: "t1",
          toTokenId: "t2",
          appearsAt: 0,
          label: null,
        },
      ],
    });
    const once = reverseArrow(b, "a1");
    const twice = reverseArrow(once, "a1");

    expect(twice.arrows[0]!.points).toEqual([0, 0, 10, 10]);
    expect(twice.arrows[0]!.fromTokenId).toBe("t1");
    expect(twice.arrows[0]!.toTokenId).toBe("t2");
  });
});

describe("curveArrow", () => {
  it("adds a control point to a 2-point arrow", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 10, 0],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
    });
    const result = curveArrow(b, "a1");

    expect(result.arrows[0]!.points).toHaveLength(6);
    // Control point should be at midpoint with perpendicular offset
    const px = result.arrows[0]!.points[2];
    const py = result.arrows[0]!.points[3];
    expect(px).toBeCloseTo(5, 5); // midpoint
    expect(py).toBeCloseTo(1.5, 5); // 10 * 0.15 = 1.5

    expect(parseBoardContent(result)).toBeDefined();
  });

  it("removes the middle point from a 3-point arrow", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 5, 5, 10, 0],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
    });
    const result = curveArrow(b, "a1");

    expect(result.arrows[0]!.points).toEqual([0, 0, 10, 0]);
  });

  it("curveArrow twice is the identity for a 2-point arrow", () => {
    const b = board({
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "run",
          points: [0, 0, 10, 0],
          fromTokenId: null,
          toTokenId: null,
          appearsAt: 0,
          label: null,
        },
      ],
    });
    const once = curveArrow(b, "a1");
    const twice = curveArrow(once, "a1");

    expect(twice.arrows[0]!.points).toEqual([0, 0, 10, 0]);
  });
});

describe("toggleLayerLock", () => {
  it("toggles the locked state", () => {
    const b = board({
      layers: [{ id: "players", name: "Players", visible: true, locked: false }],
    });
    const locked = toggleLayerLock(b, "players");
    expect(locked.layers[0]!.locked).toBe(true);

    const unlocked = toggleLayerLock(locked, "players");
    expect(unlocked.layers[0]!.locked).toBe(false);
  });

  it("toggleLayerLock twice is the identity", () => {
    const b = board({
      layers: [{ id: "players", name: "Players", visible: true, locked: false }],
    });
    const once = toggleLayerLock(b, "players");
    const twice = toggleLayerLock(once, "players");

    expect(twice.layers[0]!.locked).toBe(false);
  });
});

describe("viewport maths at two zoom levels", () => {
  it("surfaceToScreen then screenToSurface returns the original point (scale: 0.5)", () => {
    const v: Viewport = { scale: 0.5, x: 40, y: -12 };
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: -5, y: -5 },
      { x: 52.5, y: 34 },
      { x: -100, y: 50 },
    ];

    for (const p of points) {
      const screen = surfaceToScreen(v, p);
      const back = screenToSurface(v, screen);
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  it("surfaceToScreen then screenToSurface returns the original point (scale: 2)", () => {
    const v: Viewport = { scale: 2, x: -310, y: 75 };
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: -5, y: -5 },
      { x: 52.5, y: 34 },
      { x: -100, y: 50 },
    ];

    for (const p of points) {
      const screen = surfaceToScreen(v, p);
      const back = screenToSurface(v, screen);
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  it("zoomAt keeps the surface point under the anchor fixed (scale: 0.5)", () => {
    const v: Viewport = { scale: 0.5, x: 40, y: -12 };
    const surfacePoint = { x: 52.5, y: 34 };
    const screenPoint = surfaceToScreen(v, surfacePoint);

    // Zoom in by 1.2
    const zoomedIn = zoomAt(v, screenPoint, 1.2);
    const stillAtSurface = screenToSurface(zoomedIn, screenPoint);
    expect(stillAtSurface.x).toBeCloseTo(surfacePoint.x, 9);
    expect(stillAtSurface.y).toBeCloseTo(surfacePoint.y, 9);
    expect(zoomedIn.scale).toBeCloseTo(0.6, 9);

    // Zoom out by 1/1.2
    const zoomedOut = zoomAt(zoomedIn, screenPoint, 1 / 1.2);
    const backAtSurface = screenToSurface(zoomedOut, screenPoint);
    expect(backAtSurface.x).toBeCloseTo(surfacePoint.x, 9);
    expect(backAtSurface.y).toBeCloseTo(surfacePoint.y, 9);
    expect(zoomedOut.scale).toBeCloseTo(0.5, 9);
  });

  it("zoomAt keeps the surface point under the anchor fixed (scale: 2)", () => {
    const v: Viewport = { scale: 2, x: -310, y: 75 };
    const surfacePoint = { x: 52.5, y: 34 };
    const screenPoint = surfaceToScreen(v, surfacePoint);

    // Zoom in by 1.2
    const zoomedIn = zoomAt(v, screenPoint, 1.2);
    const stillAtSurface = screenToSurface(zoomedIn, screenPoint);
    expect(stillAtSurface.x).toBeCloseTo(surfacePoint.x, 9);
    expect(stillAtSurface.y).toBeCloseTo(surfacePoint.y, 9);
    expect(zoomedIn.scale).toBeCloseTo(2.4, 9);

    // Zoom out by 1/1.2
    const zoomedOut = zoomAt(zoomedIn, screenPoint, 1 / 1.2);
    const backAtSurface = screenToSurface(zoomedOut, screenPoint);
    expect(backAtSurface.x).toBeCloseTo(surfacePoint.x, 9);
    expect(backAtSurface.y).toBeCloseTo(surfacePoint.y, 9);
    expect(zoomedOut.scale).toBeCloseTo(2, 9);
  });
});
