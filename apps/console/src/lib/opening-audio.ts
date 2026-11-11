/*
 * The first-run opening's timeline and its sound (desktop app only; `desktop-welcome.tsx`).
 *
 * One schedule drives both: the picture reads it against a clock, and every sound is scheduled
 * on the Web Audio clock from the same start, so sound and picture cannot drift. The ticks are
 * synthesised here (a short filtered noise burst with a pitched click; no file); the landing is
 * the approved recording's strong strike, started the instant the mark lands.
 *
 * The schedule is pure and unit-tested (`scripts/opening-audio.test.mjs`); nothing in it touches
 * the page.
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

export const OPENING_PACE: OpeningPace = {
  firstCutMs: 230,
  lastCutMs: 130,
  gatherMs: 620,
  holdMs: 1700,
};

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
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.exponentialRampToValueAtTime(TICK_GAIN, at + 0.003);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + TICK_S);
  source.connect(band).connect(envelope);
  click.connect(envelope);
  envelope.connect(out);
  source.start(at);
  source.stop(at + TICK_S);
  click.start(at);
  click.stop(at + TICK_S);
}

export interface OpeningPlayer {
  /** Decode the landing recording ahead of time (during the first cuts). */
  load(url: string): void;
  /** Schedule every tick still ahead and the landing hit; call once sound is allowed. */
  play(): void;
  close(): void;
}

/**
 * The opening's audio. `elapsed` is the picture's own clock (seconds since the opening
 * started): when the audio context is running, that moment is pinned to the audio clock once
 * and every sound is scheduled from it, so a tick is on its cut and the hit on the landing.
 *
 * Returns null where there is no Web Audio. If the webview holds the context until a click (it
 * stays `suspended`), nothing sounds and nobody is asked to click: the opening plays silently.
 */
export function createOpeningPlayer(
  schedule: OpeningSchedule,
  elapsed: () => number,
): OpeningPlayer | null {
  const AudioCtx =
    typeof window === "undefined"
      ? undefined
      : (window.AudioContext ??
        (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!AudioCtx) return null;
  let ctx: Ctx;
  try {
    ctx = new AudioCtx();
  } catch {
    return null;
  }
  const out = ctx.createGain();
  out.gain.value = 1;
  out.connect(ctx.destination);
  const sounds = openingSounds(schedule);
  /** The audio-clock time of the opening's start, once pinned. */
  let start: number | null = null;
  let hit: AudioBuffer | null = null;
  let hitScheduled = false;
  let wanted = false;

  const scheduleHit = () => {
    if (start === null || hitScheduled || !hit) return;
    const at = start + sounds.hit.at;
    // Decoded too late to land on the frame: better silent than late.
    if (at < ctx.currentTime) return;
    hitScheduled = true;
    const source = ctx.createBufferSource();
    source.buffer = hit;
    const gain = ctx.createGain();
    gain.gain.value = HIT_GAIN;
    source.connect(gain).connect(out);
    source.start(at, Math.min(HIT_OFFSET_S, Math.max(0, hit.duration - 0.1)));
  };

  /** Pin the two clocks together and schedule what is still ahead (once, when sound can run). */
  const arm = () => {
    if (!wanted || start !== null || ctx.state !== "running") return;
    start = ctx.currentTime - elapsed();
    for (const tick of sounds.ticks) {
      const at = start + tick.at;
      // A tick whose cut has passed is dropped, never played late.
      if (at >= ctx.currentTime) playTick(ctx, out, at, tick.pitch);
    }
    scheduleHit();
  };
  ctx.addEventListener("statechange", arm);

  return {
    load(url) {
      void fetch(url)
        .then((r) => r.arrayBuffer())
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((buffer) => {
          hit = buffer;
          scheduleHit();
        })
        .catch(() => undefined);
    },
    play() {
      wanted = true;
      void ctx.resume().then(arm, () => undefined);
      arm();
    },
    close() {
      ctx.removeEventListener("statechange", arm);
      void ctx.close().catch(() => undefined);
    },
  };
}
