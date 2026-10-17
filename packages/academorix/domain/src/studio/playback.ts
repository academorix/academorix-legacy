/**
 * Keyframes + interpolation for animated playback. Keyframe 0 is the board as drawn;
 * each `frame` adds a keyframe whose `positions` override where tokens / equipment end
 * up (missing = stays where it was). Arrows appear from their `appearsAt` keyframe.
 * Renderers call `positionsAt(content, t)` every animation tick.
 */
import type { BoardContent, BoardFrame, ElementPatch } from "./schema";
import type { Point } from "./surfaces";

export type ResolvedPatch = ElementPatch;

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

/** Patches of every patchable element at each keyframe (length = frames + 1). */
export function resolvePatches(b: BoardContent): Map<string, ElementPatch>[] {
  const out: Map<string, ElementPatch>[] = [new Map()];
  let prev = out[0]!;
  for (const f of b.frames) {
    const next = new Map<string, ElementPatch>();
    // Copy previous patches
    for (const [id, patch] of prev) {
      next.set(id, { ...patch });
    }
    // Merge this frame's patches (field by field)
    if (f.patches) {
      for (const [id, patch] of Object.entries(f.patches)) {
        const existing = next.get(id) ?? {};
        next.set(id, { ...existing, ...patch });
      }
    }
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

/**
 * Interpolated patches at `tMs`. Numeric fields (x, y, w, h) interpolate between keyframes
 * using the element's base value (zone x/y/w/h, note x/y) where a keyframe has no value.
 * Discrete fields (visible, text, label) take the state of keyframe i until the next.
 */
export function patchesAt(
  b: BoardContent,
  tMs: number,
  easing: Easing = EASINGS.easeInOut,
  keys: Map<string, ElementPatch>[] = resolvePatches(b),
): Map<string, ElementPatch> {
  const times = keyframeTimes(b.frames);
  const total = times[times.length - 1] ?? 0;
  const t = Math.min(total, Math.max(0, tMs));

  // Empty board with no patches
  if (b.frames.length === 0 || keys.every((k) => k.size === 0)) {
    return new Map();
  }

  // Find current keyframe
  let i = 0;
  if (b.frames.length > 0) {
    while (i < b.frames.length && times[i + 1]! <= t) i++;
  }

  // At or past the end: use the last keyframe
  if (t >= total && b.frames.length > 0) {
    return keys[keys.length - 1] ?? new Map();
  }

  const from = keys[i]!;
  const to = keys[i + 1] ?? from;

  // Find all element ids patched in any keyframe
  const allIds = new Set<string>();
  for (const k of keys) {
    for (const id of k.keys()) allIds.add(id);
  }

  const result = new Map<string, ElementPatch>();
  for (const id of allIds) {
    const fromPatch = from.get(id);
    const toPatch = to.get(id);

    // Get base element values for interpolation fallback
    const zone = b.zones.find((z) => z.id === id);
    const note = b.notes.find((n) => n.id === id);
    const token = b.tokens.find((tok) => tok.id === id);
    const equipment = b.equipment.find((eq) => eq.id === id);

    // Determine which fields are patched anywhere
    const hasField = (field: keyof ElementPatch): boolean => {
      for (const k of keys) {
        const p = k.get(id);
        if (p && field in p) return true;
      }
      return false;
    };

    const patch: ElementPatch = {};
    let hasAny = false;

    // Numeric fields: interpolate
    if (hasField("x")) {
      const fromX = fromPatch?.x ?? zone?.x ?? note?.x ?? token?.x ?? equipment?.x;
      const toX = toPatch?.x ?? fromX;
      if (fromX !== undefined && toX !== undefined) {
        const span = b.frames.length > 0 ? times[i + 1]! - times[i]! : 0;
        const progress = span > 0 ? easing((t - times[i]!) / span) : 1;
        if (b.frames.length === 0 || t >= total) {
          patch.x = toPatch?.x ?? fromX;
        } else {
          patch.x = lerp(fromX, toX, progress);
        }
        hasAny = true;
      }
    }

    if (hasField("y")) {
      const fromY = fromPatch?.y ?? zone?.y ?? note?.y ?? token?.y ?? equipment?.y;
      const toY = toPatch?.y ?? fromY;
      if (fromY !== undefined && toY !== undefined) {
        const span = b.frames.length > 0 ? times[i + 1]! - times[i]! : 0;
        const progress = span > 0 ? easing((t - times[i]!) / span) : 1;
        if (b.frames.length === 0 || t >= total) {
          patch.y = toPatch?.y ?? fromY;
        } else {
          patch.y = lerp(fromY, toY, progress);
        }
        hasAny = true;
      }
    }

    if (hasField("w")) {
      const fromW = fromPatch?.w ?? zone?.w;
      const toW = toPatch?.w ?? fromW;
      if (fromW !== undefined && toW !== undefined) {
        const span = b.frames.length > 0 ? times[i + 1]! - times[i]! : 0;
        const progress = span > 0 ? easing((t - times[i]!) / span) : 1;
        if (b.frames.length === 0 || t >= total) {
          patch.w = toPatch?.w ?? fromW;
        } else {
          patch.w = lerp(fromW, toW, progress);
        }
        hasAny = true;
      }
    }

    if (hasField("h")) {
      const fromH = fromPatch?.h ?? zone?.h;
      const toH = toPatch?.h ?? fromH;
      if (fromH !== undefined && toH !== undefined) {
        const span = b.frames.length > 0 ? times[i + 1]! - times[i]! : 0;
        const progress = span > 0 ? easing((t - times[i]!) / span) : 1;
        if (b.frames.length === 0 || t >= total) {
          patch.h = toPatch?.h ?? fromH;
        } else {
          patch.h = lerp(fromH, toH, progress);
        }
        hasAny = true;
      }
    }

    // Discrete fields: take current keyframe state
    if (hasField("visible")) {
      patch.visible = fromPatch?.visible;
      hasAny = true;
    }

    if (hasField("text")) {
      patch.text = fromPatch?.text;
      hasAny = true;
    }

    if (hasField("label")) {
      patch.label = fromPatch?.label;
      hasAny = true;
    }

    if (hasAny) result.set(id, patch);
  }

  return result;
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
