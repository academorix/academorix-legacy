/** "Find your moment": the steps of a set at which a given player acts. */
import type { BoardArrow } from "@academorix/domain";

import type { ZonePoint } from "./zone-model";

export type MomentReason = "starts" | "moves" | "arrow";

export interface Moment {
  /** Keyframe index (0 = the board as drawn). */
  frame: number;
  reason: MomentReason;
}

const MOVE_EPSILON = 0.5;

/**
 * Steps where `tokenId` acts: it starts the ball (step 0), it moves compared with the step before,
 * or an arrow from it appears. `keyframes` is `resolveKeyframes(content)`.
 */
export function playerMoments(input: {
  tokenId: string;
  keyframes: readonly ReadonlyMap<string, ZonePoint>[];
  arrows: readonly Pick<BoardArrow, "fromTokenId" | "appearsAt">[];
  startsBall: boolean;
}): Moment[] {
  const found = new Map<number, MomentReason>();
  if (input.startsBall) found.set(0, "starts");
  for (let k = 1; k < input.keyframes.length; k++) {
    const a = input.keyframes[k - 1]!.get(input.tokenId);
    const b = input.keyframes[k]!.get(input.tokenId);
    if (a && b && Math.hypot(b.x - a.x, b.y - a.y) > MOVE_EPSILON) found.set(k, "moves");
  }
  for (const ar of input.arrows) {
    if (
      ar.fromTokenId === input.tokenId &&
      ar.appearsAt > 0 &&
      ar.appearsAt < input.keyframes.length
    )
      if (!found.has(ar.appearsAt)) found.set(ar.appearsAt, "arrow");
  }
  return [...found.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([frame, reason]) => ({ frame, reason }));
}

/** The next moment after (dir 1) or before (dir -1) the active step; wraps round. Null when none. */
export function stepMoment(moments: readonly Moment[], active: number, dir: 1 | -1): Moment | null {
  if (!moments.length) return null;
  const pick =
    dir === 1
      ? moments.find((m) => m.frame > active)
      : [...moments].reverse().find((m) => m.frame < active);
  return pick ?? (dir === 1 ? moments[0]! : moments[moments.length - 1]!);
}
