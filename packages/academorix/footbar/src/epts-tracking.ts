/**
 * EPTS continuous tracking: `frame_id, timestamp, speed (m/s), high_acc (0/1),
 * high_dec (0/1)` — one row per sensor frame, no x/y. We never store the raw
 * stream: `aggregateTracking` folds frames into speed bands and acc/dec counts.
 */
import { readLines, splitRow } from "./lines";

export interface TrackingFrame {
  frameId: number;
  timestamp: string;
  speedMps: number;
  highAcc: boolean;
  highDec: boolean;
}

/** Parse one row; null for a header, comment or malformed row. */
export function parseTrackingLine(line: string): TrackingFrame | null {
  const { parts, colon } = splitRow(line.trim());
  if (parts.length < 5) return null;
  const frameId = Number(parts[0]);
  if (!Number.isInteger(frameId)) return null;
  const tail = parts.slice(-3);
  const timestamp = colon ? parts.slice(1, -3).join(":") : (parts[1] ?? "");
  const speed = Number(tail[0]);
  if (!Number.isFinite(speed) || !timestamp) return null;
  return {
    frameId,
    timestamp,
    speedMps: Math.max(0, speed),
    highAcc: tail[1] === "1",
    highDec: tail[2] === "1",
  };
}

/** Frames as they arrive from the stream. */
export async function* readTrackingFrames(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<TrackingFrame> {
  for await (const line of readLines(stream)) {
    const f = parseTrackingLine(line);
    if (f) yield f;
  }
}

/** Speed bands (km/h), common in football load monitoring. */
export const SPEED_BANDS = [
  { key: "walk", label: "Walking", minKmh: 0, maxKmh: 7 },
  { key: "jog", label: "Jogging", minKmh: 7, maxKmh: 14 },
  { key: "run", label: "Running", minKmh: 14, maxKmh: 19.8 },
  { key: "hsr", label: "High-speed running", minKmh: 19.8, maxKmh: 25.2 },
  { key: "sprint", label: "Sprinting", minKmh: 25.2, maxKmh: Infinity },
] as const;
export type SpeedBandKey = (typeof SPEED_BANDS)[number]["key"];

export interface TrackingAggregate {
  frames: number;
  durationS: number;
  /** Integrated speed × dt (m). Gaps over `maxGapS` are skipped. */
  distanceM: number;
  maxSpeedMps: number;
  /** Seconds and metres spent in each band. */
  bands: Record<SpeedBandKey, { seconds: number; meters: number }>;
  /** Rising edges of the high-acc / high-dec flags (= number of efforts). */
  highAccCount: number;
  highDecCount: number;
  startedAt: string | null;
  endedAt: string | null;
}

export function bandOf(speedMps: number): SpeedBandKey {
  const kmh = speedMps * 3.6;
  return SPEED_BANDS.find((b) => kmh >= b.minKmh && kmh < b.maxKmh)?.key ?? "sprint";
}

/** Incremental aggregator — `push` each frame, `result()` at the end. */
export function createTrackingAggregator(opts: { maxGapS?: number } = {}) {
  const maxGap = opts.maxGapS ?? 1;
  const bands = Object.fromEntries(
    SPEED_BANDS.map((b) => [b.key, { seconds: 0, meters: 0 }]),
  ) as TrackingAggregate["bands"];
  let frames = 0,
    distance = 0,
    maxSpeed = 0,
    acc = 0,
    dec = 0,
    duration = 0;
  let prev: { t: number; f: TrackingFrame } | null = null;
  let first: string | null = null,
    last: string | null = null;
  return {
    push(f: TrackingFrame) {
      const t = Date.parse(f.timestamp);
      frames++;
      first ??= f.timestamp;
      last = f.timestamp;
      maxSpeed = Math.max(maxSpeed, f.speedMps);
      if (f.highAcc && !prev?.f.highAcc) acc++;
      if (f.highDec && !prev?.f.highDec) dec++;
      if (prev && Number.isFinite(t)) {
        const dt = (t - prev.t) / 1000;
        if (dt > 0 && dt <= maxGap) {
          const v = prev.f.speedMps;
          duration += dt;
          distance += v * dt;
          const b = bands[bandOf(v)];
          b.seconds += dt;
          b.meters += v * dt;
        }
      }
      if (Number.isFinite(t)) prev = { t, f };
    },
    result(): TrackingAggregate {
      const r2 = (n: number) => Math.round(n * 100) / 100;
      return {
        frames,
        durationS: r2(duration),
        distanceM: r2(distance),
        maxSpeedMps: r2(maxSpeed),
        bands: Object.fromEntries(
          Object.entries(bands).map(([k, v]) => [
            k,
            { seconds: r2(v.seconds), meters: r2(v.meters) },
          ]),
        ) as TrackingAggregate["bands"],
        highAccCount: acc,
        highDecCount: dec,
        startedAt: first,
        endedAt: last,
      };
    },
  };
}

/** Stream → aggregate, constant memory. */
export async function aggregateTracking(
  stream: ReadableStream<Uint8Array>,
  opts?: { maxGapS?: number },
): Promise<TrackingAggregate> {
  const agg = createTrackingAggregator(opts);
  for await (const f of readTrackingFrames(stream)) agg.push(f);
  return agg.result();
}
