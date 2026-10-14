/**
 * Pure board manipulation functions for placing, replacing, removing and dropping athletes,
 * and small element edits for the context menu (front/back, reverse/curve arrows, lock layers).
 * All functions return a new BoardContent; nothing mutates.
 */
import { applyCommand } from "./commands";
import type { SquadRef } from "./board-ops";
import { nextElementId, type BoardContent, type BoardToken } from "./schema";
import { distance } from "./snap";

/** Puts a squad member on a token (or a new token at `at`). Removes them from any other token. */
export function placeAthlete(
  b: BoardContent,
  who: SquadRef,
  target: { tokenId: string } | { x: number; y: number },
): BoardContent {
  // If using a tokenId, delegate to replaceAthlete
  if ("tokenId" in target) {
    return replaceAthlete(b, target.tokenId, who);
  }

  // Otherwise, create a new token at the given position
  const tokens = b.tokens.map((t) =>
    t.athleteId === who.athleteId
      ? { ...t, athleteId: null, label: t.role ?? "", number: null }
      : t,
  );

  const id = nextElementId(b, "p");
  return {
    ...b,
    tokens: [
      ...tokens,
      {
        id,
        layerId: "players",
        kind: "player",
        athleteId: who.athleteId,
        label: who.label,
        number: who.number,
        role: null,
        slotId: null,
        x: target.x,
        y: target.y,
        note: null,
      },
    ],
  };
}

/**
 * Replaces an athlete on a token. The displaced previous holder becomes a generic token.
 * Any other token holding the athlete becomes generic.
 */
export function replaceAthlete(b: BoardContent, tokenId: string, who: SquadRef): BoardContent {
  const targetToken = b.tokens.find((t) => t.id === tokenId);
  if (!targetToken) return b;

  // First, remove the athlete from any token that currently has them
  const tokensWithoutAthlete = b.tokens.map((t) =>
    t.athleteId === who.athleteId
      ? { ...t, athleteId: null, label: t.role ?? "", number: null }
      : t,
  );

  // Then, if the target token had an athlete, make them generic too
  const tokensWithDisplaced = tokensWithoutAthlete.map((t) =>
    t.id === tokenId ? { ...t, athleteId: who.athleteId, label: who.label, number: who.number } : t,
  );

  return { ...b, tokens: tokensWithDisplaced };
}

/** Unassigns an athlete from a token; the token stays as generic. */
export function unassignToken(b: BoardContent, tokenId: string): BoardContent {
  const token = b.tokens.find((t) => t.id === tokenId);
  if (!token) return b;

  return {
    ...b,
    tokens: b.tokens.map((t) =>
      t.id === tokenId ? { ...t, athleteId: null, label: t.role ?? "", number: null } : t,
    ),
  };
}

/** Removes a token, either unassigning or deleting (which detaches arrows and keyframes). */
export function removeFromBoard(
  b: BoardContent,
  tokenId: string,
  mode: "unassign" | "delete",
): BoardContent {
  if (mode === "unassign") {
    return unassignToken(b, tokenId);
  }

  // Delete: use applyCommand to properly detach arrows and keyframes
  const result = applyCommand(b, { type: "remove", ids: [tokenId] });
  return result.content;
}

/** Finds the nearest player token within radius, ignoring hidden layers. */
export function nearestToken(
  b: BoardContent,
  positions: ReadonlyMap<string, { x: number; y: number }>,
  at: Point,
  radius: number,
): BoardToken | null {
  const hiddenLayers = new Set(b.layers.filter((l) => !l.visible).map((l) => l.id));

  let best: BoardToken | null = null;
  let bestD = radius;

  for (const token of b.tokens) {
    if (token.kind !== "player") continue;
    if (hiddenLayers.has(token.layerId)) continue;

    const pos = positions.get(token.id) ?? { x: token.x, y: token.y };
    const d = distance(at, pos);

    if (d <= bestD) {
      best = token;
      bestD = d;
    }
  }

  return best;
}

interface Point {
  x: number;
  y: number;
}

/** Drop result: the content, the token the athlete ended on, and whether they replaced someone. */
export interface DropAthleteResult {
  content: BoardContent;
  tokenId: string;
  replaced: boolean;
}

/**
 * Drops an athlete at a position. If near a token, replaces that athlete (replaced: true).
 * Otherwise, places at the position (replaced: false).
 */
export function dropAthlete(
  b: BoardContent,
  who: SquadRef,
  at: Point,
  opts: { positions: ReadonlyMap<string, Point>; radius: number },
): DropAthleteResult {
  const nearest = nearestToken(b, opts.positions, at, opts.radius);

  if (nearest) {
    const content = replaceAthlete(b, nearest.id, who);
    return { content, tokenId: nearest.id, replaced: true };
  }

  const id = nextElementId(b, "p");
  const content = placeAthlete(b, who, { x: at.x, y: at.y });
  return { content, tokenId: id, replaced: false };
}

/** Moves elements to the front of their layer (end of array = top in paint order). */
export function bringToFront(b: BoardContent, ids: readonly string[]): BoardContent {
  const idSet = new Set(ids);

  // For each collection, move matching elements to the end, preserving relative order
  const moveToFront = <T extends { id: string }>(items: T[]): T[] => {
    const stay = items.filter((item) => !idSet.has(item.id));
    const move = items.filter((item) => idSet.has(item.id));
    return [...stay, ...move];
  };

  return {
    ...b,
    tokens: moveToFront(b.tokens),
    arrows: moveToFront(b.arrows),
    zones: moveToFront(b.zones),
    equipment: moveToFront(b.equipment),
    notes: moveToFront(b.notes),
  };
}

/** Moves elements to the back of their layer (start of array = bottom in paint order). */
export function sendToBack(b: BoardContent, ids: readonly string[]): BoardContent {
  const idSet = new Set(ids);

  // For each collection, move matching elements to the start, preserving relative order
  const moveToBack = <T extends { id: string }>(items: T[]): T[] => {
    const move = items.filter((item) => idSet.has(item.id));
    const stay = items.filter((item) => !idSet.has(item.id));
    return [...move, ...stay];
  };

  return {
    ...b,
    tokens: moveToBack(b.tokens),
    arrows: moveToBack(b.arrows),
    zones: moveToBack(b.zones),
    equipment: moveToBack(b.equipment),
    notes: moveToBack(b.notes),
  };
}

/** Reverses an arrow's points and swaps from/to token ids. */
export function reverseArrow(b: BoardContent, arrowId: string): BoardContent {
  const arrow = b.arrows.find((a) => a.id === arrowId);
  if (!arrow) return b;

  const reversedPoints = [...arrow.points].reverse();
  return {
    ...b,
    arrows: b.arrows.map((a) =>
      a.id === arrowId
        ? {
            ...a,
            points: reversedPoints,
            fromTokenId: a.toTokenId,
            toTokenId: a.fromTokenId,
          }
        : a,
    ),
  };
}

/**
 * Toggles arrow curve. A 2-point arrow gets a control point at 15% perpendicular.
 * A 3-point arrow loses its middle point. Other lengths unchanged.
 */
export function curveArrow(b: BoardContent, arrowId: string): BoardContent {
  const arrow = b.arrows.find((a) => a.id === arrowId);
  if (!arrow) return b;

  const points = arrow.points;

  // 2 points: add a control point
  if (points.length === 4) {
    const x0 = points[0]!;
    const y0 = points[1]!;
    const x1 = points[2]!;
    const y1 = points[3]!;
    const midX = (x0 + x1) / 2;
    const midY = (y0 + y1) / 2;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const perpX = -(y1 - y0) / length;
    const perpY = (x1 - x0) / length;
    const controlX = midX + perpX * length * 0.15;
    const controlY = midY + perpY * length * 0.15;
    const newPoints: number[] = [x0, y0, controlX, controlY, x1, y1];
    return {
      ...b,
      arrows: b.arrows.map((a) => (a.id === arrowId ? { ...a, points: newPoints } : a)),
    };
  }

  // 3 points: remove middle point
  if (points.length === 6) {
    const x0 = points[0]!;
    const y0 = points[1]!;
    const x2 = points[4]!;
    const y2 = points[5]!;
    const newPoints: number[] = [x0, y0, x2, y2];
    return {
      ...b,
      arrows: b.arrows.map((a) => (a.id === arrowId ? { ...a, points: newPoints } : a)),
    };
  }

  // Other lengths: unchanged
  return b;
}

/** Toggles a layer's locked state. */
export function toggleLayerLock(b: BoardContent, layerId: string): BoardContent {
  return {
    ...b,
    layers: b.layers.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l)),
  };
}
