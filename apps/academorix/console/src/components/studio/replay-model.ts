import { surface as surfaceOf, type EventMapConfig, type EventResult } from "@academorix/domain";

import { EVENT_PAINT, GROUND_PAINT, RUNOFF } from "./palette";

/*
 * Studio Replay (row 12.24): the tagged events replayed on a 2.5D court — the map's area tilted
 * by a camera, each event drawn as a progressive arc from where it happened to the target end,
 * one after another. A stylised view: the arc's height and a miss's landing point are drawn,
 * not measured. Pure: events in, SVG markup out — the same frames feed the screen and the
 * video export, and every colour is a hex so the exported frames match the screen.
 */

export type ReplayCamera = "corner" | "behind" | "side";
export const REPLAY_CAMERAS: readonly ReplayCamera[] = ["corner", "behind", "side"];

/** A new event starts every STEP; each arc takes ARC to land; the last one holds for HOLD. */
export const REPLAY_STEP_MS = 700;
export const REPLAY_ARC_MS = 1_100;
const REPLAY_HOLD_MS = 800;
const PITCH = (35 * Math.PI) / 180;
const YAW: Record<ReplayCamera, number> = { corner: Math.PI / 4, behind: 0, side: Math.PI / 2 };
const SAMPLES = 24;
const MAX_ARC_HEIGHT = 6;

export interface ReplayEvent {
  id: string;
  /** Who took it: the figure drawn at the spot (row 12.25), when they have a consented avatar. */
  athleteId?: string;
  from: { x: number; y: number };
  result: EventResult;
  sessionId: string;
  t: number;
}

/** Replay order: session by session (first seen), then the time within the session. */
export function replayOrder<E extends ReplayEvent>(events: readonly E[]): E[] {
  const first = new Map<string, number>();
  events.forEach((e, i) => first.has(e.sessionId) || first.set(e.sessionId, i));
  return [...events].sort((a, b) => first.get(a.sessionId)! - first.get(b.sessionId)! || a.t - b.t);
}

export const replayDuration = (n: number): number =>
  n ? (n - 1) * REPLAY_STEP_MS + REPLAY_ARC_MS + REPLAY_HOLD_MS : 0;

/** How far event `i` has flown at `ms`, 0–1. */
export const flight = (i: number, ms: number): number =>
  Math.min(1, Math.max(0, (ms - i * REPLAY_STEP_MS) / REPLAY_ARC_MS));

type V3 = [number, number, number];

/** World (metres: x across, y deep from the target end, z up) → screen, by camera. */
export function projector(config: EventMapConfig, camera: ReplayCamera) {
  const { w, d } = config.area;
  const yaw = YAW[camera];
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  return ([x, y, z]: V3): [number, number] => {
    const dx = x - w / 2;
    const dy = y - d / 2;
    const xr = dx * cy - dy * sy;
    const yr = dx * sy + dy * cy;
    return [xr, yr * Math.sin(PITCH) - z * Math.cos(PITCH)];
  };
}

/** The arc of event `i` in world space: launch, apex control, landing (a miss lands wide). */
export function arcOf(config: EventMapConfig, e: ReplayEvent, i: number): [V3, V3, V3] {
  const { w, d } = config.area;
  const start: V3 = [e.from.x * w, e.from.y * d, 0.3];
  const wide = (i % 2 ? 1 : -1) * Math.max(1, w * 0.08);
  const end: V3 =
    e.result === "success" ? [w / 2, 0, 1.2] : [w / 2 + wide, Math.min(-0.5, -d * 0.02), 0.2];
  const dist = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const apex = Math.min(MAX_ARC_HEIGHT, Math.max(1, dist * 0.25)) + 1;
  const mid: V3 = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, 2 * apex - 0.75];
  return [start, mid, end];
}

/** Points along a quadratic Bézier from 0 to `upTo`. */
export function bezierPoints([a, b, c]: [V3, V3, V3], upTo: number, n = SAMPLES): V3[] {
  const steps = Math.max(1, Math.ceil(n * upTo));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = (upTo * k) / steps;
    const u = 1 - t;
    return [0, 1, 2].map((j) => u * u * a[j]! + 2 * u * t * b[j]! + t * t * c[j]!) as V3;
  });
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** The frame's projected box: the court's corners, the arcs' headroom and a margin. */
function frameBox(config: EventMapConfig, camera: ReplayCamera) {
  const { w, d } = config.area;
  const p = projector(config, camera);
  const corners = (
    [
      [0, 0],
      [w, 0],
      [w, d],
      [0, d],
    ] as const
  ).map(([x, y]) => p([x, y, 0]));
  const top = p([w / 2, 0, MAX_ARC_HEIGHT * 2 + 2])[1];
  const xs = corners.map((c) => c[0]);
  const ys = [...corners.map((c) => c[1]), top];
  const m = Math.max(w, d) * 0.06;
  const [minX, maxX] = [Math.min(...xs) - m, Math.max(...xs) + m];
  const [minY, maxY] = [Math.min(...ys) - m, Math.max(...ys) + m];
  return { p, corners, minX, maxX, minY, maxY };
}

/** A shooter's figure over the frame, in percent of the frame (feet at `x`, `y`). */
export interface ReplayFigure {
  /** The event it belongs to. */
  id: string;
  athleteId: string;
  x: number;
  y: number;
  /** Width and height of the figure, in percent of the frame's width. */
  size: number;
}

/** Figures in the current frame: whoever took the latest event, standing on its spot. */
export function replayFigures(
  config: EventMapConfig,
  ordered: readonly ReplayEvent[],
  ms: number,
  camera: ReplayCamera,
): ReplayFigure[] {
  let i = -1;
  ordered.forEach((_, k) => {
    if (flight(k, ms) > 0) i = k;
  });
  const e = ordered[i];
  if (!e?.athleteId) return [];
  const { w, d } = config.area;
  const { p, minX, maxX, minY, maxY } = frameBox(config, camera);
  const [sx, sy] = p([e.from.x * w, e.from.y * d, 0]);
  return [
    {
      id: e.id,
      athleteId: e.athleteId,
      x: ((sx - minX) / (maxX - minX)) * 100,
      y: ((sy - minY) / (maxY - minY)) * 100,
      size: ((Math.max(w, d) * 0.08) / (maxX - minX)) * 100,
    },
  ];
}

/** The replay frame at `ms` as standalone SVG markup. */
export function replaySvg(
  config: EventMapConfig,
  ordered: readonly ReplayEvent[],
  ms: number,
  camera: ReplayCamera,
): string {
  const { w, d } = config.area;
  const ground = surfaceOf(config.surface).ground;
  const paint = GROUND_PAINT[ground];
  const { p, corners, minX, maxX, minY, maxY } = frameBox(config, camera);
  const r = Math.max(w, d) * 0.012;
  const line = (pts: [number, number][]) => pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(minX)} ${f(minY)} ${f(maxX - minX)} ${f(maxY - minY)}">`,
    `<rect x="${f(minX)}" y="${f(minY)}" width="${f(maxX - minX)}" height="${f(maxY - minY)}" fill="${RUNOFF[ground]}"/>`,
    `<polygon points="${line(corners)}" fill="${paint.fill}" stroke="${paint.line}" stroke-width="${f(r * 0.3)}"/>`,
  ];
  // A 5 m grid for depth.
  for (let x = 5; x < w; x += 5)
    out.push(
      `<polyline points="${line([p([x, 0, 0]), p([x, d, 0])])}" fill="none" stroke="${paint.line}" stroke-opacity="0.25" stroke-width="${f(r * 0.15)}"/>`,
    );
  for (let y = 5; y < d; y += 5)
    out.push(
      `<polyline points="${line([p([0, y, 0]), p([w, y, 0])])}" fill="none" stroke="${paint.line}" stroke-opacity="0.25" stroke-width="${f(r * 0.15)}"/>`,
    );
  // The target: a neutral post-and-bar frame at the middle of the target end.
  const half = Math.max(0.5, w * 0.04);
  const post = (dx: number) => line([p([w / 2 + dx, 0, 0]), p([w / 2 + dx, 0, 2.4])]);
  out.push(
    `<polyline points="${post(-half)}" fill="none" stroke="#ffffff" stroke-width="${f(r * 0.5)}"/>`,
    `<polyline points="${post(half)}" fill="none" stroke="#ffffff" stroke-width="${f(r * 0.5)}"/>`,
    `<polyline points="${line([p([w / 2 - half, 0, 2.4]), p([w / 2 + half, 0, 2.4])])}" fill="none" stroke="#ffffff" stroke-width="${f(r * 0.5)}"/>`,
  );
  ordered.forEach((e, i) => {
    const k = flight(i, ms);
    if (k <= 0) return;
    const arc = arcOf(config, e, i);
    const made = e.result === "success";
    const [sx, sy] = p(arc[0]);
    // Where it happened: made = filled dot, missed = hollow ring (shape, not colour alone).
    out.push(
      `<circle cx="${f(sx)}" cy="${f(sy)}" r="${f(r)}" fill="${made ? EVENT_PAINT.success : "none"}" stroke="${made ? EVENT_PAINT.outline : EVENT_PAINT.fail}" stroke-width="${f(r * 0.35)}"/>`,
    );
    const pts = bezierPoints(arc, k).map(p);
    out.push(
      `<polyline points="${line(pts)}" fill="none" stroke="${made ? EVENT_PAINT.success : EVENT_PAINT.fail}" stroke-width="${f(r * 0.35)}" stroke-linecap="round"${made ? "" : ` stroke-dasharray="${f(r * 0.8)} ${f(r * 0.6)}"`}/>`,
    );
    if (k < 1) return;
    const [ex, ey] = p(arc[2]);
    out.push(
      made
        ? `<circle cx="${f(ex)}" cy="${f(ey)}" r="${f(r * 0.8)}" fill="${EVENT_PAINT.success}" stroke="${EVENT_PAINT.outline}" stroke-width="${f(r * 0.25)}"/>`
        : `<path d="M${f(ex - r)} ${f(ey - r)}L${f(ex + r)} ${f(ey + r)}M${f(ex + r)} ${f(ey - r)}L${f(ex - r)} ${f(ey + r)}" stroke="${EVENT_PAINT.fail}" stroke-width="${f(r * 0.35)}"/>`,
    );
  });
  out.push("</svg>");
  return out.join("");
}
