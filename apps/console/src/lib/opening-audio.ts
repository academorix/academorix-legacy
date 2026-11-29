/*
 * The first-run opening's timeline and its sound (desktop app only; `desktop-welcome.tsx`).
 *
 * The picture follows the audio clock, never the other way round. One start instant is picked on
 * the audio clock (`t0`), every tick and the landing hit are scheduled at `t0 + offset`, and on
 * each animation frame the picture is a pure function of `ctx.currentTime - t0`, shifted by the
 * output delay so a tick is heard when its cut is seen. The opening does not start until the
 * audio context is running and its clock is actually advancing; if that takes too long, or there
 * is no sound to play, the same pure function runs on `performance.now()` and the opening plays
 * silently. Nobody is asked to click.
 *
 * The ticks are synthesised here (a short filtered noise burst with a pitched click; no file);
 * the landing is the approved recording, trimmed so its strong strike is the first sample.
 *
 * Everything that decides timing is pure and unit-tested (`scripts/opening-audio.test.mjs`).
 */

/** Seconds from the opening's start. */
export interface OpeningSchedule {
  /** When each pictogram is cut to; a tick sounds at exactly these times. */
  cuts: number[];
  /** When the pictograms start gathering into the mark. */
  gather: number;
  /** When the mark has landed; the recording's strike sounds at exactly this time. */
  landing: number;
  /** When the opening hands over to the first page. */
  end: number;
}

export interface OpeningPace {
  /** The gap after the first cut and after the last one: the run speeds up between them. */
  firstCutMs: number;
  lastCutMs: number;
  gatherMs: number;
  holdMs: number;
}

/**
 * Ten pictograms take 2.85 s from the first cut to page one: never more than 3 s (ACA-2835, CTO
 * refinements). The recording rings on under page one and fades as the opening closes.
 */
export const OPENING_PACE: OpeningPace = {
  firstCutMs: 170,
  lastCutMs: 100,
  gatherMs: 500,
  holdMs: 1000,
};

/** The longest the opening may run (seconds), the test's bound for the real pace. */
export const OPENING_MAX_S = 3;

/** The timeline for `count` pictograms: cuts that quicken, the gather, the landing, the rest. */
export function openingSchedule(count: number, pace: OpeningPace = OPENING_PACE): OpeningSchedule {
  const cuts: number[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    cuts.push(at / 1000);
    const t = count > 1 ? i / (count - 1) : 1;
    at += pace.firstCutMs + (pace.lastCutMs - pace.firstCutMs) * t;
  }
  const gather = at / 1000;
  const landing = gather + pace.gatherMs / 1000;
  return { cuts, gather, landing, end: landing + pace.holdMs / 1000 };
}

/** What the picture shows at `t`: which pictogram, or the gather, or that it is over. */
export type OpeningFrame =
  | { phase: "cut"; index: number }
  | { phase: "gather" }
  | { phase: "done" };

export function openingFrame(schedule: OpeningSchedule, t: number): OpeningFrame {
  if (t >= schedule.end) return { phase: "done" };
  if (t >= schedule.gather) return { phase: "gather" };
  let index = 0;
  for (let i = 0; i < schedule.cuts.length; i++) if (t >= schedule.cuts[i]!) index = i;
  return { phase: "cut", index };
}

/** How long the mark takes to settle; it has settled exactly at the landing. */
export const MARK_S = 0.26;

/**
 * Everything the picture needs at `t` (seconds since the start; negative before it): during the
 * cuts which pictogram; during the gather how far the ring has closed (`ring`, 0 → 1, eased)
 * and how far the mark has come in (`mark`, 0 → 1); then the mark at rest; then done. A pure
 * function of time: no animation is started separately from the clock.
 */
export type OpeningState =
  | { phase: "cut"; index: number }
  | { phase: "gather"; ring: number; mark: number }
  | { phase: "rest" }
  | { phase: "done" };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Slow, fast, slow: the ring closing. */
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** Fast then settling: the mark arriving. */
const easeOut = (t: number) => 1 - (1 - t) ** 3;

export function openingState(schedule: OpeningSchedule, t: number): OpeningState {
  if (t >= schedule.end) return { phase: "done" };
  if (t >= schedule.landing) return { phase: "rest" };
  if (t >= schedule.gather) {
    const length = schedule.landing - schedule.gather;
    const into = t - schedule.gather;
    return {
      phase: "gather",
      ring: easeInOut(clamp01(into / length)),
      mark: easeOut(clamp01((into - (length - MARK_S)) / MARK_S)),
    };
  }
  const frame = openingFrame(schedule, t);
  return frame.phase === "cut" ? frame : { phase: "cut", index: 0 };
}

// --- starting it: the picture waits for the audio clock ---------------------------------------

/** How long the opening waits for sound before playing silently. */
export const AUDIO_CEILING_MS = 400;
/** The start is this far ahead on the audio clock, so the first tick is never in the past. */
export const AUDIO_LEAD_S = 0.13;

/**
 * Whether the opening may start. `go`: the context is running and its clock has moved since it
 * was first read (a context can say "running" a moment before any sound can leave). `silent`:
 * the ceiling passed without that; play without sound. Otherwise `wait` one more frame.
 */
export function audioGate(o: {
  state: string;
  /** The audio clock when it was first read. */
  firstTime: number;
  currentTime: number;
  waitedMs: number;
  ceilingMs?: number;
}): "go" | "wait" | "silent" {
  if (o.state === "running" && o.currentTime > o.firstTime) return "go";
  return o.waitedMs >= (o.ceilingMs ?? AUDIO_CEILING_MS) ? "silent" : "wait";
}

/** How long sound takes to leave the speakers after its scheduled time, as the context reports it. */
export function outputDelay(ctx: { outputLatency?: number; baseLatency?: number }): number {
  for (const value of [ctx.outputLatency, ctx.baseLatency])
    if (typeof value === "number" && Number.isFinite(value) && value > 0)
      return Math.min(value, 0.5);
  return 0;
}

/**
 * A fixed correction on top of what the context reports: the system webviews report little or
 * no output latency, and the sound was still heard after the picture (built-in Mac speakers).
 * The PICTURE is delayed by this much more. A staging or debug build can change it at launch
 * (`ACADEMORIX_OPENING_AV_OFFSET_MS`, passed in by the shell) to find the right number.
 */
export const AV_OFFSET_MS = { mac: 90, other: 60 } as const;

/** The correction in seconds: the platform's constant, or a sane override in milliseconds. */
export function avOffset(platform: "mac" | "other", overrideMs?: number | null): number {
  const usable =
    typeof overrideMs === "number" && Number.isFinite(overrideMs) && Math.abs(overrideMs) <= 1000;
  return (usable ? overrideMs : AV_OFFSET_MS[platform]) / 1000;
}

/**
 * The picture's time on the audio clock: a sound scheduled at `t0 + x` is heard `delay` later
 * (the reported output delay plus the fixed correction), so the picture shows `x` when the
 * clock reads `t0 + x + delay`.
 */
export const pictureElapsed = (currentTime: number, t0: number, delay: number): number =>
  currentTime - t0 - delay;

/**
 * What to play and when, on the same timeline: one tick per cut at the cut's own time, and the
 * landing hit at the landing time. No offsets: the sound is the picture's.
 */
export function openingSounds(schedule: OpeningSchedule): {
  ticks: { at: number; pitch: number }[];
  hit: { at: number };
} {
  const n = schedule.cuts.length;
  return {
    ticks: schedule.cuts.map((at, i) => ({ at, pitch: tickPitch(i, n) })),
    hit: { at: schedule.landing },
  };
}

/** Each tick a little higher than the last (about an octave over the run): it feels faster. */
export function tickPitch(index: number, count: number): number {
  const steps = count > 1 ? index / (count - 1) : 0;
  return Math.round(1400 * 2 ** steps);
}

// --- playing it ---------------------------------------------------------------------------------

/** Loudness on a 0–1 scale: the ticks sit clearly under the landing. */
const TICK_GAIN = 0.11;
const HIT_GAIN = 0.8;
/** How long the sound takes to fade once the opening closes (seconds). */
const CLOSE_FADE_S = 0.6;
const TICK_S = 0.045;
/** Where the recording's strong strike begins; the buffer is played from here. */
export const HIT_OFFSET_S = 0.27;

type Ctx = AudioContext;

/** A 45 ms tick: band-passed noise with a short pitched click, through a fast decay. */
function playTick(ctx: Ctx, out: AudioNode, at: number, pitch: number): void {
  const frames = Math.ceil(ctx.sampleRate * TICK_S);
  const noise = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = pitch * 1.8;
  band.Q.value = 1.4;
  const click = ctx.createOscillator();
  click.type = "triangle";
  click.frequency.setValueAtTime(pitch, at);
  click.frequency.exponentialRampToValueAtTime(pitch * 0.6, at + TICK_S);
  const envelope = ctx.createGain();
  // Full level at the scheduled instant (no attack ramp), then a fast decay.
  envelope.gain.setValueAtTime(TICK_GAIN, at);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + TICK_S);
  source.connect(band).connect(envelope);
  click.connect(envelope);
  envelope.connect(out);
  source.start(at);
  source.stop(at + TICK_S);
  click.start(at);
  click.stop(at + TICK_S);
}

/** `buffer` from `offset` seconds on, so the strike is its first sample. */
function trimStart(ctx: Ctx, buffer: AudioBuffer, offset: number): AudioBuffer {
  const skip = Math.min(Math.floor(offset * buffer.sampleRate), Math.max(0, buffer.length - 1));
  const out = ctx.createBuffer(buffer.numberOfChannels, buffer.length - skip, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++)
    out.copyToChannel(buffer.getChannelData(c).subarray(skip), c);
  return out;
}

/** The numbers behind the picture's delay, for the log (milliseconds; null = not reported). */
export interface OpeningTiming {
  outputLatencyMs: number | null;
  baseLatencyMs: number | null;
  offsetMs: number;
  pictureDelayMs: number;
  sampleRate: number;
}

/** The opening's clock: seconds since the start, for the picture. */
export interface OpeningClock {
  elapsed(): number;
  /** Whether sound is scheduled (false = the silent path). */
  audible: boolean;
  close(): void;
}

const silentClock = (): OpeningClock => {
  const began = performance.now();
  return { elapsed: () => (performance.now() - began) / 1000, audible: false, close: () => {} };
};

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Get the opening ready and start it. With `sound`, the audio context is created and resumed and
 * the landing recording is decoded first; the returned clock starts only once the context is
 * running and advancing (or the ceiling passes: then the silent clock). Every sound is scheduled
 * before this resolves, at `t0 + offset` on the audio clock.
 */
export async function startOpening(
  schedule: OpeningSchedule,
  o: {
    sound: boolean;
    hitUrl: string | null;
    platform: "mac" | "other";
    /** A staging / debug build's override of the fixed correction, in milliseconds. */
    offsetMs?: number | null;
    /** Told once what the context reported and what was used (the shell writes it to its log). */
    report?: (numbers: OpeningTiming) => void;
  },
): Promise<OpeningClock> {
  const AudioCtx =
    typeof window === "undefined"
      ? undefined
      : (window.AudioContext ??
        (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!o.sound || !AudioCtx) return silentClock();
  let ctx: Ctx;
  try {
    ctx = new AudioCtx();
  } catch {
    return silentClock();
  }
  const close = () => void ctx.close().catch(() => undefined);
  void ctx.resume().catch(() => undefined);

  // Decode ahead, so nothing is decoded at the landing.
  let hit: AudioBuffer | null = null;
  const decoding = o.hitUrl
    ? fetch(o.hitUrl)
        .then((r) => r.arrayBuffer())
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((buffer) => {
          hit = trimStart(ctx, buffer, HIT_OFFSET_S);
        })
        .catch(() => undefined)
    : Promise.resolve();

  // Wait for the context to run and its clock to move, a frame at a time, up to the ceiling.
  const waitFrom = performance.now();
  const firstTime = ctx.currentTime;
  let gate: "go" | "wait" | "silent" = "wait";
  while (gate === "wait") {
    await nextFrame();
    gate = audioGate({
      state: ctx.state,
      firstTime,
      currentTime: ctx.currentTime,
      waitedMs: performance.now() - waitFrom,
    });
  }
  if (gate === "silent") {
    close();
    return silentClock();
  }
  // The recording gets what is left of the ceiling to finish decoding; without it the ticks
  // still play and the landing is silent rather than late.
  const left = AUDIO_CEILING_MS - (performance.now() - waitFrom);
  if (left > 0) await Promise.race([decoding, new Promise((r) => window.setTimeout(r, left))]);

  // One start instant on the audio clock; everything is scheduled from it.
  const t0 = ctx.currentTime + AUDIO_LEAD_S;
  const out = ctx.createGain();
  out.gain.value = 1;
  out.connect(ctx.destination);
  // Once the picture hands over, the sound fades out instead of stopping dead, then the context closes.
  const fadeOut = () => {
    out.gain.setTargetAtTime(0, ctx.currentTime, CLOSE_FADE_S / 4);
    window.setTimeout(close, CLOSE_FADE_S * 1000);
  };
  const sounds = openingSounds(schedule);
  for (const tick of sounds.ticks) playTick(ctx, out, t0 + tick.at, tick.pitch);
  const playHit = (buffer: AudioBuffer) => {
    const at = t0 + sounds.hit.at;
    if (at < ctx.currentTime) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = HIT_GAIN;
    source.connect(gain).connect(out);
    source.start(at);
  };
  if (hit) playHit(hit);
  else void decoding.then(() => hit && playHit(hit));

  const reported = outputDelay(ctx);
  const offset = avOffset(o.platform, o.offsetMs);
  const delay = reported + offset;
  const ms = (seconds: number | undefined) =>
    typeof seconds === "number" && Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
  o.report?.({
    outputLatencyMs: ms((ctx as { outputLatency?: number }).outputLatency),
    baseLatencyMs: ms(ctx.baseLatency),
    offsetMs: Math.round(offset * 1000),
    pictureDelayMs: Math.round(delay * 1000),
    sampleRate: ctx.sampleRate,
  });
  return {
    elapsed: () => pictureElapsed(ctx.currentTime, t0, delay),
    audible: true,
    close: fadeOut,
  };
}
