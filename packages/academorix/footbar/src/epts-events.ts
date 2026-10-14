/**
 * EPTS discrete events: `timestamp, type, value, extra…`. Types: `gesture`
 * (value = other | pass | rest | run | shot | walk — only transitions are
 * emitted), `shot` (value = speed m/s) and, for game sessions only,
 * `game_phase` (beg | pp | wa | ht | out | end). Extra columns carry gesture
 * probabilities. We keep a summary, never the raw stream.
 */
import { readLines, splitRow } from "./lines";

export const GESTURES = ["other", "pass", "rest", "run", "shot", "walk"] as const;
export type Gesture = (typeof GESTURES)[number];
export const GAME_PHASES = ["beg", "pp", "wa", "ht", "out", "end"] as const;
export type GamePhase = (typeof GAME_PHASES)[number];
export const GESTURE_PROBABILITY_COLUMNS = [
  "gesture_other",
  "gesture_pass",
  "gesture_run",
  "gesture_shot",
  "gesture_stance",
  "gesture_walk",
] as const;

const TYPES = ["gesture", "shot", "game_phase"] as const;

export type EptsEvent =
  | {
      type: "gesture";
      at: string;
      gesture: Gesture;
      probabilities: Partial<Record<(typeof GESTURE_PROBABILITY_COLUMNS)[number], number>>;
    }
  | { type: "shot"; at: string; speedMps: number }
  | { type: "game_phase"; at: string; phase: GamePhase };

function parseExtra(
  extra: readonly string[],
): Partial<Record<(typeof GESTURE_PROBABILITY_COLUMNS)[number], number>> {
  const out: Partial<Record<(typeof GESTURE_PROBABILITY_COLUMNS)[number], number>> = {};
  extra.forEach((raw, i) => {
    const [k, v] = raw.includes("=") ? raw.split("=") : [GESTURE_PROBABILITY_COLUMNS[i], raw];
    const n = Number(v);
    if (
      k &&
      (GESTURE_PROBABILITY_COLUMNS as readonly string[]).includes(k.trim()) &&
      Number.isFinite(n)
    )
      out[k.trim() as (typeof GESTURE_PROBABILITY_COLUMNS)[number]] = n;
  });
  return out;
}

/** One row → event; null for headers, unknown types or malformed values. */
export function parseEventLine(line: string): EptsEvent | null {
  const { parts, colon } = splitRow(line.trim());
  const ti = colon ? parts.findIndex((p) => (TYPES as readonly string[]).includes(p)) : 1;
  if (ti < 1 || parts.length < ti + 2) return null;
  const type = parts[ti];
  const at = (colon ? parts.slice(0, ti).join(":") : parts[0]) ?? "";
  if (Number.isNaN(Date.parse(at))) return null;
  const value = parts[ti + 1] ?? "";
  const extra = parts.slice(ti + 2).filter(Boolean);
  if (type === "gesture" && (GESTURES as readonly string[]).includes(value))
    return { type, at, gesture: value as Gesture, probabilities: parseExtra(extra) };
  if (type === "shot" && Number.isFinite(Number(value)) && value !== "")
    return { type, at, speedMps: Number(value) };
  if (type === "game_phase" && (GAME_PHASES as readonly string[]).includes(value))
    return { type, at, phase: value as GamePhase };
  return null;
}

export async function* readEptsEvents(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<EptsEvent> {
  for await (const line of readLines(stream)) {
    const e = parseEventLine(line);
    if (e) yield e;
  }
}

export interface EventsSummary {
  /** Seconds spent per gesture (each transition lasts until the next one). */
  gestureSeconds: Record<Gesture, number>;
  gestureTransitions: number;
  /** Pass gestures observed. */
  passes: number;
  shots: { at: string; speedMps: number }[];
  maxShotSpeedMps: number | null;
  phases: { at: string; phase: GamePhase }[];
  startedAt: string | null;
  endedAt: string | null;
}

export function createEventsSummarizer() {
  const gestureSeconds = Object.fromEntries(GESTURES.map((g) => [g, 0])) as Record<Gesture, number>;
  let transitions = 0,
    passes = 0;
  const shots: EventsSummary["shots"] = [];
  const phases: EventsSummary["phases"] = [];
  let open: { g: Gesture; t: number } | null = null;
  let first: string | null = null,
    last: string | null = null;
  const close = (t: number) => {
    if (open && t > open.t) gestureSeconds[open.g] += (t - open.t) / 1000;
  };
  return {
    push(e: EptsEvent) {
      const t = Date.parse(e.at);
      first ??= e.at;
      last = e.at;
      if (e.type === "gesture") {
        close(t);
        open = { g: e.gesture, t };
        transitions++;
        if (e.gesture === "pass") passes++;
      } else if (e.type === "shot") shots.push({ at: e.at, speedMps: e.speedMps });
      else phases.push({ at: e.at, phase: e.phase });
    },
    /** `endAt`: the session stop time, closing the last gesture. */
    result(endAt?: string): EventsSummary {
      if (endAt) {
        close(Date.parse(endAt));
        open = null;
      }
      return {
        gestureSeconds: Object.fromEntries(
          Object.entries(gestureSeconds).map(([k, v]) => [k, Math.round(v * 10) / 10]),
        ) as Record<Gesture, number>,
        gestureTransitions: transitions,
        passes,
        shots,
        maxShotSpeedMps: shots.length ? Math.max(...shots.map((s) => s.speedMps)) : null,
        phases,
        startedAt: first,
        endedAt: endAt ?? last,
      };
    },
  };
}

export async function summarizeEptsEvents(
  stream: ReadableStream<Uint8Array>,
  endAt?: string,
): Promise<EventsSummary> {
  const s = createEventsSummarizer();
  for await (const e of readEptsEvents(stream)) s.push(e);
  return s.result(endAt);
}
