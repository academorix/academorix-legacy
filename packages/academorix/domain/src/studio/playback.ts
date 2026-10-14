/**
 * Keyframes + interpolation for animated playback. Keyframe 0 is the board as drawn;
 * each `frame` adds a keyframe whose `positions` override where tokens / equipment end
 * up (missing = stays where it was). Arrows appear from their `appearsAt` keyframe.
 * Renderers call `positionsAt(content, t)` every animation tick.
 */
import type { BoardContent, BoardFrame } from "./schema";
import type { Point } from "./surfaces";

export type Easing = (t: number) => number;

export const EASINGS = {
  linear: (t: number) => t,
  easeInOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
} as const satisfies Record<string, Easing>;

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpPoint = (a: Point, b: Point, t: number): Point => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
});

/** Positions of every movable element at each keyframe (length = frames + 1). */
export function resolveKeyframes(b: BoardContent): Map<string, Point>[] {
  const base = new Map<string, Point>();
  for (const e of [...b.tokens, ...b.equipment]) base.set(e.id, { x: e.x, y: e.y });
  const out = [base];
  let prev = base;
  for (const f of b.frames) {
    const next = new Map(prev);
    for (const [id, p] of Object.entries(f.positions))
      if (next.has(id)) next.set(id, { x: p.x, y: p.y });
    out.push(next);
    prev = next;
  }
  return out;
}

export const totalDuration = (b: Pick<BoardContent, "frames">) =>
  b.frames.reduce((s, f) => s + f.durationMs, 0);

/** Start time (ms) of each keyframe; keyframe 0 starts at 0. */
export function keyframeTimes(frames: readonly BoardFrame[]): number[] {
  const out = [0];
  let t = 0;
  for (const f of frames) out.push((t += f.durationMs));
  return out;
}

export interface PlaybackState {
  /** Positions at time t. */
  positions: Map<string, Point>;
  /** The keyframe we're moving away from (the last one reached). */
  keyframe: number;
  /** 0..1 progress towards the next keyframe. */
  progress: number;
}

/** Interpolated positions at `tMs` (clamped to [0, total]). */
export function positionsAt(
  b: BoardContent,
  tMs: number,
  easing: Easing = EASINGS.easeInOut,
  keys: Map<string, Point>[] = resolveKeyframes(b),
): PlaybackState {
  const times = keyframeTimes(b.frames);
  const total = times[times.length - 1] ?? 0;
  const t = Math.min(total, Math.max(0, tMs));
  if (b.frames.length === 0 || t >= total) {
    return { positions: keys[keys.length - 1]!, keyframe: keys.length - 1, progress: 0 };
  }
  let i = 0;
  while (i < b.frames.length && times[i + 1]! <= t) i++;
  const span = times[i + 1]! - times[i]!;
  const progress = span > 0 ? (t - times[i]!) / span : 1;
  const e = easing(progress);
  const from = keys[i]!;
  const to = keys[i + 1]!;
  const positions = new Map<string, Point>();
  for (const [id, p] of from) positions.set(id, lerpPoint(p, to.get(id) ?? p, e));
  return { positions, keyframe: i, progress };
}

/** Arrows visible once playback has reached `keyframe` (static view: pass the last one). */
export const visibleArrows = (b: BoardContent, keyframe: number) =>
  b.arrows.filter((a) => a.appearsAt <= keyframe);

/**
 * Captures the current element positions into a new keyframe at the end — "the players
 * move here next". Only elements that differ from the last keyframe are stored.
 */
export function captureKeyframe(
  b: BoardContent,
  positions: ReadonlyMap<string, Point>,
  id: string,
  durationMs = 1500,
): BoardFrame {
  const keys = resolveKeyframes(b);
  const last = keys[keys.length - 1]!;
  const changed: Record<string, Point> = {};
  for (const [eid, p] of positions) {
    const q = last.get(eid);
    if (q && (Math.abs(q.x - p.x) > 1e-6 || Math.abs(q.y - p.y) > 1e-6))
      changed[eid] = { x: p.x, y: p.y };
  }
  return { id, durationMs, positions: changed, label: null };
}
