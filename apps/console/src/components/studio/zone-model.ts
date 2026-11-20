/**
 * Zone instructions and the ball starter, derived from what a board already stores:
 * a zone is a `BoardZone` (its `label` is the instruction), who stands in it is read from
 * where the tokens are at a step, and the ball starter lives in the ball token's `note`
 * as `starter:<tokenId>|<cue>` (a note field the ball never shows anywhere else).
 */
import type { BoardZone } from "@academorix/domain";

export interface ZonePoint {
  x: number;
  y: number;
}

type ZoneBox = Pick<BoardZone, "shape" | "x" | "y" | "w" | "h">;

export function zoneContains(z: ZoneBox, p: ZonePoint): boolean {
  if (z.shape === "rect") return p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
  return (
    ((p.x - (z.x + z.w / 2)) / (z.w / 2)) ** 2 + ((p.y - (z.y + z.h / 2)) / (z.h / 2)) ** 2 <= 1
  );
}

/** Token ids standing in each zone at the given positions (a token is in the first zone that holds it). */
export function zoneOccupants(
  zones: readonly (ZoneBox & { id: string })[],
  tokenIds: readonly string[],
  positions: ReadonlyMap<string, ZonePoint>,
): Record<string, string[]> {
  const out: Record<string, string[]> = Object.fromEntries(zones.map((z) => [z.id, []]));
  for (const id of tokenIds) {
    const p = positions.get(id);
    if (!p) continue;
    const z = zones.find((zz) => zoneContains(zz, p));
    if (z) out[z.id]!.push(id);
  }
  return out;
}

/** Where to put the n-th of `count` players inside a zone: a loose grid around its centre. */
export function slotInZone(z: ZoneBox, index: number, count: number): ZonePoint {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: Math.round(z.x + (z.w * (col + 0.5)) / cols),
    y: Math.round(z.y + (z.h * (row + 0.5)) / rows),
  };
}

const STARTER_PREFIX = "starter:";

export interface BallStarter {
  tokenId: string;
  cue: string;
}

export function parseBallStarter(note: string | null | undefined): BallStarter | null {
  if (!note || !note.startsWith(STARTER_PREFIX)) return null;
  const rest = note.slice(STARTER_PREFIX.length);
  const bar = rest.indexOf("|");
  const tokenId = (bar < 0 ? rest : rest.slice(0, bar)).trim();
  if (!tokenId) return null;
  return { tokenId, cue: bar < 0 ? "" : rest.slice(bar + 1).trim() };
}

/** The ball token's note for a starter; null clears it. The note holds 500 characters. */
export function formatBallStarter(starter: BallStarter | null): string | null {
  if (!starter) return null;
  return `${STARTER_PREFIX}${starter.tokenId}|${starter.cue.trim()}`.slice(0, 500);
}
