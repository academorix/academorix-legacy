"use client";

/**
 * The Vision demo of the Academorix AI sidekick section (ACA-2386; the prototype's "vision" view).
 * A drawn match on a canvas plays as the "video"; the sidekick is asked for #9's best moments, works
 * through four steps and, as each lands, the tracking boxes (shirt numbers only, no names, no
 * faces), the three auto-cut clips and, last, #9's heatmap and numbers appear. The clips seek the
 * drawn playback. Then a "Needs your yes" card sends the clips to the coach for review.
 *
 * Motion (ui.md 5g.11, ACA-2385): the shell decides `playing` from the one in-view rule. The script
 * advances only through one timer made inside an effect keyed on `playing` and the script position,
 * and the canvas redraws on animation frames only while `playing`; held, it keeps its frame.
 * Reduced motion (and the server render) shows the finished answer on a still frame; the clips, the
 * play button, the question chip and the approval still work. No AI is called: it is scripted.
 * Its words come in the page's language (`copy.vision`, read on the server by `./copy.ts`) and it
 * takes the page's direction (`LOCALE_META`), so it mirrors in ar, fa and ur; the pitch, the tracking
 * layer and the timeline stay physical (left to right in every language).
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { AiMark } from "@/components/land/brand/ai-mark";
import { intlTag, LOCALE_META, type Locale } from "@/lib/i18n/locale";

import {
  CLIPS,
  FOCUS_STATS,
  FORMATION,
  MATCH_FACTS,
  MATCH_SECONDS,
  PITCH,
  PLAYBACK_START,
  TRACKED,
  type ClipKind,
  type Team,
} from "./fixtures-vision";
import type { DemoProps } from "./types";
import { counting, fill } from "./words";

/** The drawn match plays at 30 frames a second: a little under 33.3 ms, so 60 Hz draws every other frame. */
const FRAME_MS = 1000 / 30 - 4;

/* ------------------------------------------------------------------ words and numbers */

/** Match clock: 12:31. Latin digits in every language (ui.md, "Type"). */
function mmss(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Numbers with Latin digits in the page's language, and counted phrases in its plural forms. */
function numbers(locale: Locale) {
  const tenth = new Intl.NumberFormat(intlTag(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const { num, count } = counting(locale);
  return { whole: num, count, tenth: (n: number) => tenth.format(n) };
}

/* ------------------------------------------------------------------ the drawn match */

interface Player {
  team: Team;
  shirt: number;
  bx: number;
  by: number;
  w1: number;
  w2: number;
  p1: number;
  p2: number;
  p3: number;
  amp: number;
}

/** A small seeded random, so the match is the same on every visit. */
function seeded(seed: number) {
  let s = Math.floor(Math.abs(seed) * 10007) % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function player(team: Team, shirt: number, bx: number, by: number, i: number): Player {
  const r = seeded(i * 7.13 + 3.7);
  return {
    team,
    shirt,
    bx,
    by,
    w1: 0.35 + r() * 0.4,
    w2: 0.3 + r() * 0.4,
    p1: r() * 6.28,
    p2: r() * 6.28,
    p3: r() * 6.28,
    amp: shirt === 1 ? 0.012 : team === "home" && shirt === 9 ? 0.065 : 0.04,
  };
}

const PLAYERS: Player[] = [
  ...FORMATION.map(([n, x, y], i) => player("home", n, x, y, i)),
  ...FORMATION.map(([n, x, y], i) =>
    player("away", n, n === 1 ? 1 - x : 1 - x + 0.06, 1 - y, i + 11),
  ),
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Where a player is at match second `t`, as shares of the pitch. */
function spot(p: Player, t: number): [number, number] {
  const gk = p.shirt === 1;
  const shift = 0.045 * Math.sin(t * 0.021);
  const x =
    p.bx +
    (gk ? 0.15 * shift : shift) +
    p.amp * Math.sin(t * p.w1 + p.p1) +
    (gk ? 0 : 0.04 * Math.sin(t * 0.013 + p.p2));
  const y =
    p.by + p.amp * 1.2 * Math.cos(t * p.w2 + p.p2) + (gk ? 0 : 0.035 * Math.sin(t * 0.011 + p.p3));
  return [clamp(x, 0.01, 0.99), clamp(y, 0.02, 0.98)];
}

const HOME_OUTFIELD = PLAYERS.filter((p) => p.team === "home" && p.shirt !== 1);
const AWAY = PLAYERS.filter((p) => p.team === "away");

function holder(k: number): Player {
  const r = seeded(k * 3.7 + 11);
  const pool = r() < 0.66 ? HOME_OUTFIELD : AWAY;
  return pool[Math.floor(r() * pool.length)]!;
}

/** The ball passes between holders every 2.4 match seconds. */
function ballAt(t: number): [number, number] {
  const seg = 2.4;
  const k = Math.floor(t / seg);
  const f = (t - k * seg) / seg;
  const a = spot(holder(k - 1), t);
  const b = spot(holder(k), t);
  const e = 1 - Math.pow(1 - Math.min(1, f / 0.35), 3);
  return [a[0] + (b[0] - a[0]) * e + 0.008, a[1] + (b[1] - a[1]) * e + 0.004];
}

const TRACKS = TRACKED.map((d) => ({
  ...d,
  p: PLAYERS.find((q) => q.team === d.team && q.shirt === d.shirt)!,
}));

const CANVAS_TOKENS = [
  "surround",
  "pitch",
  "pitch-2",
  "line",
  "home",
  "away",
  "outline",
  "ball",
  "shade",
  "clear",
  "vignette",
  "heat",
  "heat-0",
] as const;
type Palette = Record<(typeof CANVAS_TOKENS)[number], string>;

interface Geometry {
  w: number;
  h: number;
  dpr: number;
  /** The pitch inside the frame. */
  x: number;
  y: number;
  pw: number;
  ph: number;
}

/** The pitch: ground, stripes, lines and spots. Still, so it is drawn once per size (`drawLayers`). */
function drawPitch(ctx: CanvasRenderingContext2D, g: Geometry, c: Palette) {
  const X = (m: number) => g.x + (m / PITCH.length) * g.pw;
  const Y = (m: number) => g.y + (m / PITCH.width) * g.ph;
  const TAU = Math.PI * 2;
  ctx.fillStyle = c.surround;
  ctx.fillRect(0, 0, g.w, g.h);
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? c.pitch : c["pitch-2"];
    ctx.fillRect(g.x + (g.pw * i) / stripes, g.y, g.pw / stripes + 0.6, g.ph);
  }
  ctx.strokeStyle = c.line;
  ctx.lineWidth = Math.max(1, g.pw / 520);
  ctx.strokeRect(g.x, g.y, g.pw, g.ph);
  ctx.beginPath();
  ctx.moveTo(X(52.5), g.y);
  ctx.lineTo(X(52.5), g.y + g.ph);
  ctx.stroke();
  const cr = (9.15 / PITCH.length) * g.pw;
  const dot = Math.max(1.2, g.pw / 400);
  ctx.beginPath();
  ctx.arc(X(52.5), Y(34), cr, 0, TAU);
  ctx.stroke();
  for (const [x0, d] of [
    [0, 1],
    [105, -1],
  ] as const) {
    const box = (depth: number, half: number) =>
      ctx.strokeRect(
        Math.min(X(x0), X(x0 + d * depth)),
        Y(34 - half),
        Math.abs(X(x0 + d * depth) - X(x0)),
        Y(34 + half) - Y(34 - half),
      );
    box(16.5, 20.16);
    box(5.5, 9.16);
    box(-2, 3.66);
    ctx.beginPath();
    if (d > 0) ctx.arc(X(11), Y(34), cr, -0.927, 0.927);
    else ctx.arc(X(94), Y(34), cr, Math.PI - 0.927, Math.PI + 0.927);
    ctx.stroke();
    ctx.fillStyle = c.line;
    ctx.beginPath();
    ctx.arc(X(x0 + d * 11), Y(34), dot, 0, TAU);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(X(52.5), Y(34), dot, 0, TAU);
  ctx.fill();
}

/** The vignette over the players. Still, so it is drawn once per size (`drawLayers`). */
function drawVignette(ctx: CanvasRenderingContext2D, g: Geometry, c: Palette) {
  const v = ctx.createRadialGradient(
    g.w / 2,
    g.h / 2,
    Math.min(g.w, g.h) * 0.3,
    g.w / 2,
    g.h / 2,
    Math.max(g.w, g.h) * 0.75,
  );
  v.addColorStop(0, c.clear);
  v.addColorStop(1, c.vignette);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, g.w, g.h);
}

/**
 * The match's still layers at the canvas's size (ACA-2449 scroll lag): a frame copies the pitch,
 * draws the players and the ball, and copies the vignette over them, instead of drawing twelve
 * stripes, the markings and a full-frame gradient sixty times a second.
 */
interface Layers {
  pitch: HTMLCanvasElement;
  vignette: HTMLCanvasElement;
}

function layer(g: Geometry, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = Math.round(g.w * g.dpr);
  cv.height = Math.round(g.h * g.dpr);
  const ctx = cv.getContext("2d");
  if (ctx) {
    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    draw(ctx);
  }
  return cv;
}

function drawLayers(g: Geometry, c: Palette): Layers {
  return {
    pitch: layer(g, (ctx) => drawPitch(ctx, g, c)),
    vignette: layer(g, (ctx) => drawVignette(ctx, g, c)),
  };
}

function drawMatch(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  c: Palette,
  t: number,
  layers: Layers,
) {
  const TAU = Math.PI * 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layers.pitch, 0, 0);
  ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
  const rad = Math.max(3.2, g.pw * 0.0085);
  for (const p of PLAYERS) {
    const [qx, qy] = spot(p, t);
    const px = g.x + qx * g.pw;
    const py = g.y + qy * g.ph;
    ctx.beginPath();
    ctx.ellipse(px + 1, py + rad * 0.95, rad * 1.05, rad * 0.45, 0, 0, TAU);
    ctx.fillStyle = c.shade;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, TAU);
    ctx.fillStyle = p.team === "home" ? c.home : c.away;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = c.outline;
    ctx.stroke();
  }
  const [bx, by] = ballAt(t);
  ctx.beginPath();
  ctx.arc(g.x + bx * g.pw, g.y + by * g.ph, Math.max(2, rad * 0.5), 0, TAU);
  ctx.fillStyle = c.ball;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = c.outline;
  ctx.stroke();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layers.vignette, 0, 0);
}

/** #9's whole match as a sprint heatmap: drawn once per size, shown by opacity. */
function drawHeat(ctx: CanvasRenderingContext2D, g: Geometry, c: Palette) {
  ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
  ctx.clearRect(0, 0, g.w, g.h);
  ctx.globalCompositeOperation = "lighter";
  const focus = TRACKS[0]!.p;
  const r = g.pw * 0.05;
  for (let t = 0; t < MATCH_SECONDS; t += 9) {
    const [qx, qy] = spot(focus, t);
    const px = g.x + qx * g.pw;
    const py = g.y + qy * g.ph;
    const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
    grad.addColorStop(0, c.heat);
    grad.addColorStop(1, c["heat-0"]);
    ctx.fillStyle = grad;
    ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
  }
  ctx.globalCompositeOperation = "source-over";
}

/* ------------------------------------------------------------------ the script */

interface Frame {
  /** Characters of the question typed into the composer. */
  typed: number;
  sent: boolean;
  /** The question is in the conversation. */
  asked: boolean;
  stepsShown: number;
  stepsDone: number;
  /** Words of the answer shown. */
  words: number;
  action: boolean;
}

const STEP_COUNT = 4;

/**
 * The prototype's timing: the question types at 30 ms a character, each step works for 640 ms, the
 * answer streams at 44 ms a word, then the approval card. `delays[k]` is the wait before frame k;
 * the last entry is the rest before the script reports done.
 */
function buildScript(chars: number, words: number) {
  let f: Frame = {
    typed: 0,
    sent: false,
    asked: false,
    stepsShown: 0,
    stepsDone: 0,
    words: 0,
    action: false,
  };
  const frames: Frame[] = [f];
  const delays: number[] = [0];
  const push = (ms: number, patch: Partial<Frame>) => {
    f = { ...f, ...patch };
    frames.push(f);
    delays.push(ms);
  };
  for (let c = 1; c <= chars; c++) push(c === 1 ? 380 : 30, { typed: c });
  push(220, { sent: true });
  push(140, { typed: 0, sent: false, asked: true });
  push(280, { stepsShown: 1 });
  for (let s = 1; s <= STEP_COUNT; s++) {
    push(640, { stepsDone: s });
    if (s < STEP_COUNT) push(150, { stepsShown: s + 1 });
  }
  for (let w = 1; w <= words; w++) push(w === 1 ? 150 : 44, { words: w });
  push(220, { action: true });
  delays.push(300);
  return { frames, delays, end: frames.length };
}

/** The page's own tone (next-themes puts `.dark` on <html>). The panel takes it, so it stands out
 * from the inverse band the section sits on, as in the prototype; the server draws it light. */
function subscribeTone(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}
const pageIsDark = () => document.documentElement.classList.contains("dark");
const serverTone = () => false;

/** How long the "sent" toast stays (the prototype's 2.6 s). */
const TOAST_MS = 2600;

/** State that starts again with each run of the script. */
function useRunState<T>(run: string, initial: T): [T, (value: T) => void] {
  const [s, setS] = useState({ run, value: initial });
  const value = s.run === run ? s.value : initial;
  const set = useCallback((v: T) => setS({ run, value: v }), [run]);
  return [value, set];
}

/* ------------------------------------------------------------------ icons */

const CLIP_ICON: Record<ClipKind, React.ReactNode> = {
  goal: (
    <svg fill="currentColor" viewBox="0 0 12 12">
      <circle cx="6" cy="6" r="4" />
    </svg>
  ),
  sprint: (
    <svg fill="currentColor" viewBox="0 0 12 12">
      <path d="M2.5 2h2l-1.5 8h-2zM6 2h2l-1.5 8h-2zM9.5 2h2l-1.5 8h-2z" />
    </svg>
  ),
  save: (
    <svg
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth="1.6"
      viewBox="0 0 12 12"
    >
      <path d="M6 1.5l3.8 1.5v3c0 2.3-1.7 3.8-3.8 4.5C3.9 9.8 2.2 8.3 2.2 6V3z" />
    </svg>
  ),
};

const CHECK = (
  <svg aria-hidden="true" viewBox="0 0 12 12">
    <path
      d="M2.5 6.2l2.2 2.2 4.8-4.8"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    />
  </svg>
);

/* ------------------------------------------------------------------ the demo */

export function VisionDemo({
  playing,
  reduced,
  round,
  skip,
  locale,
  copy: words,
  onDone,
  markChange,
}: DemoProps) {
  const copy = words.vision;
  const meta = LOCALE_META[locale];
  const n = useMemo(() => numbers(locale), [locale]);

  const values = useMemo(
    () => ({
      length: mmss(MATCH_SECONDS),
      halves: n.count(copy.counts.halves, MATCH_FACTS.halves),
      players: n.count(copy.counts.players, MATCH_FACTS.players),
      focus: n.whole(MATCH_FACTS.inFocus),
      clips: n.count(copy.counts.clips, CLIPS.length),
      km: n.tenth(FOCUS_STATS.distance / 1000),
      sprints: n.count(copy.counts.sprints, FOCUS_STATS.sprints),
      top: n.tenth(FOCUS_STATS.topSpeed),
      goal: mmss(CLIPS[0]!.at),
    }),
    [n, copy.counts],
  );
  const question = copy.question;
  const answer = fill(copy.answer, values);
  const questionChars = useMemo(() => Array.from(question), [question]);
  const answerWords = useMemo(() => answer.split(" "), [answer]);
  const script = useMemo(
    () => buildScript(questionChars.length, answerWords.length),
    [questionChars.length, answerWords.length],
  );

  /* The run: the shell's round, plus a restart from the question chip. */
  const [restarts, setRestarts] = useState(0);
  const run = `${round}.${restarts}`;
  const [pos, setPos] = useRunState(run, 0);
  /* A run the question chip started while the section was held (pointer or focus on it, so not
   * playing): it shows the finished answer at once, a press answers within a frame. */
  const [instantRun, setInstantRun] = useState<string | null>(null);
  const finished = reduced || skip || pos >= script.end || instantRun === run;
  const frame = finished ? script.frames[script.end - 1]! : script.frames[pos]!;

  useEffect(() => {
    if (!playing || finished) return;
    const t = window.setTimeout(
      () => {
        if (pos === 0) markChange?.();
        setPos(pos + 1);
      },
      script.delays[pos + 1],
    );
    return () => window.clearTimeout(t);
  }, [playing, finished, pos, script, setPos, markChange]);

  const doneRound = useRef<number | null>(null);
  useEffect(() => {
    if (reduced || !finished || doneRound.current === round) return;
    doneRound.current = round;
    onDone();
  }, [reduced, finished, round, onDone]);

  const tracking = frame.stepsDone >= 2;
  const clipsReady = frame.stepsDone >= 3;
  const statsReady = frame.stepsDone >= 4;
  const thinking = frame.asked && frame.stepsDone < STEP_COUNT && !finished;
  const streaming = frame.words > 0 && frame.words < answerWords.length;

  /* Things the person does, which a new run clears. */
  const [videoPaused, setVideoPaused] = useRunState(run, false);
  const [clip, setClip] = useRunState<ClipKind | null>(run, null);
  const [flash, setFlash] = useRunState<{ n: number; label: string } | null>(run, null);
  const [decision, setDecision] = useRunState<"yes" | "no" | null>(run, null);

  /* ---- the canvas ---- */
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cvRef = useRef<HTMLCanvasElement>(null);
  const heatRef = useRef<HTMLCanvasElement>(null);
  const trkRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const lblRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const headRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const tRef = useRef(PLAYBACK_START);
  const geo = useRef<Geometry | null>(null);
  const palette = useRef<Palette | null>(null);
  const layers = useRef<Layers | null>(null);
  const boxSize = useRef(28);
  const lastLabel = useRef(0);
  const lastSecond = useRef(-1);
  const jumpAt = useRef(0);

  const labelOf = useCallback(
    (team: Team, shirt: number) =>
      team === "away" ? fill(copy.video.away, { shirt: String(shirt) }) : `#${shirt}`,
    [copy.video.away],
  );

  /** Paint the match at `tRef` and move the overlays; `force` refreshes the labels too. */
  const paint = useCallback(
    (force: boolean) => {
      const g = geo.current;
      const c = palette.current;
      const ctx = cvRef.current?.getContext("2d");
      const still = layers.current;
      if (!g || !c || !ctx || !still) return;
      const t = tRef.current;
      drawMatch(ctx, g, c, t, still);
      const f = t / MATCH_SECONDS;
      if (headRef.current) headRef.current.style.transform = `translateX(${(f * 100).toFixed(3)}%)`;
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${f.toFixed(4)})`;
      const sec = Math.floor(t);
      if (timeRef.current && (sec !== lastSecond.current || force)) {
        lastSecond.current = sec;
        timeRef.current.textContent = `${mmss(t)} / ${mmss(MATCH_SECONDS)}`;
      }
      const now = performance.now();
      const relabel = force || now - lastLabel.current > 320;
      if (relabel) lastLabel.current = now;
      if (jumpAt.current && now - jumpAt.current > 460) {
        jumpAt.current = 0;
        headRef.current?.classList.remove("is-jump");
        fillRef.current?.classList.remove("is-jump");
      }
      const s = boxSize.current;
      TRACKS.forEach((k, i) => {
        const el = trkRefs.current[i];
        if (!el) return;
        const [qx, qy] = spot(k.p, t);
        const px = g.x + qx * g.pw;
        const py = g.y + qy * g.ph;
        el.style.transform = `translate3d(${(px - s / 2).toFixed(1)}px,${(py - s / 2).toFixed(1)}px,0)`;
        const lbl = lblRefs.current[i];
        if (relabel && lbl) {
          el.classList.toggle("is-flip", px > g.w - 130);
          const [ox, oy] = spot(k.p, t - 0.25);
          const kmh = (Math.hypot((qx - ox) * PITCH.length, (qy - oy) * PITCH.width) / 0.25) * 3.6;
          lbl.textContent = `${labelOf(k.team, k.shirt)} · ${n.tenth(kmh)} ${copy.video.speedUnit}`;
        }
      });
    },
    [copy.video.speedUnit, labelOf, n],
  );

  /* Size: the canvases follow the box at the device's pixel ratio (at most 2). */
  useEffect(() => {
    const box = boxRef.current;
    const root = rootRef.current;
    if (!box || !root) return;
    const cs = getComputedStyle(root);
    palette.current = Object.fromEntries(
      CANVAS_TOKENS.map((k) => [k, cs.getPropertyValue(`--aisv-cv-${k}`).trim() || "#000"]),
    ) as Palette;
    const resize = () => {
      const r = box.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const w = r.width;
      const h = r.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [cvRef.current, heatRef.current]) {
        if (!c) continue;
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const m = Math.max(12, Math.min(w, h) * 0.07);
      const ctrl = 44;
      let pw = w - 2 * m;
      let ph = (pw * PITCH.width) / PITCH.length;
      if (ph > h - 2 * m - ctrl) {
        ph = Math.max(10, h - 2 * m - ctrl);
        pw = (ph * PITCH.length) / PITCH.width;
      }
      geo.current = { w, h, dpr, x: (w - pw) / 2, y: Math.max(m, (h - ctrl - ph) / 2), pw, ph };
      const s = clamp(pw * 0.045, 18, 30);
      boxSize.current = s;
      for (const el of trkRefs.current) {
        if (!el) continue;
        el.style.width = `${s}px`;
        el.style.height = `${s}px`;
      }
      if (palette.current) layers.current = drawLayers(geo.current, palette.current);
      const hctx = heatRef.current?.getContext("2d");
      if (hctx && palette.current) drawHeat(hctx, geo.current, palette.current);
      paint(true);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    return () => ro.disconnect();
  }, [paint]);

  /* A new run starts the playback again at 11:50. */
  const paintedRun = useRef(run);
  useEffect(() => {
    if (paintedRun.current === run) return;
    paintedRun.current = run;
    tRef.current = PLAYBACK_START;
    paint(true);
  }, [run, paint]);

  /* Playback: animation frames only while the demo plays and the video is not paused, drawn at
     the 30 frames a second of match footage (ACA-2449 scroll lag): every drawn frame repaints the
     canvas and whatever lies over it, the header's glass among them. */
  useEffect(() => {
    if (!playing || reduced || videoPaused) return;
    let raf = 0;
    let last = 0;
    let drawn = 0;
    const tick = (now: number) => {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      tRef.current += dt;
      if (tRef.current >= MATCH_SECONDS) tRef.current = PLAYBACK_START;
      if (now - drawn >= FRAME_MS) {
        drawn = now;
        paint(false);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, reduced, videoPaused, paint]);

  const seek = (kind: ClipKind, at: number) => {
    setClip(kind);
    tRef.current = at;
    jumpAt.current = performance.now();
    headRef.current?.classList.add("is-jump");
    fillRef.current?.classList.add("is-jump");
    paint(true);
    setFlash({ n: (flash?.n ?? 0) + 1, label: `${copy.clips[kind]} · ${mmss(at)}` });
  };

  /* ---- the conversation ---- */
  /* The conversation keeps its newest line in sight (its own scroll box of a fixed height, never
   * the page): every change that adds to it pins it to the bottom again. */
  const logRef = useRef<HTMLDivElement>(null);
  const logSig = `${run}.${frame.asked}.${frame.stepsShown}.${frame.stepsDone}.${frame.words}.${frame.action}.${decision}`;
  const scrolledSig = useRef("");
  useEffect(() => {
    const log = logRef.current;
    if (!log || scrolledSig.current === logSig) return;
    scrolledSig.current = logSig;
    log.scrollTop = log.scrollHeight;
  }, [logSig]);

  const doneRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const decide = (d: "yes" | "no") => {
    const hadFocus = !!cardRef.current?.contains(document.activeElement);
    setDecision(d);
    if (hadFocus) requestAnimationFrame(() => doneRef.current?.focus({ preventScroll: true }));
  };

  /* The question chip asks again: playing, the script runs from the top; held, the answer is there
   * at once. */
  const ask = () => {
    const next = restarts + 1;
    setRestarts(next);
    setInstantRun(playing ? null : `${round}.${next}`);
  };

  /* The "sent" toast leaves after a moment (a timer made and cleared inside its own effect). */
  const [toastGone, setToastGone] = useRunState(run, false);
  useEffect(() => {
    if (decision !== "yes" || toastGone) return;
    const t = window.setTimeout(() => setToastGone(true), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [decision, toastGone, setToastGone]);

  const darkPage = useSyncExternalStore(subscribeTone, pageIsDark, serverTone);

  // what "Finding key moments" found is the clips' count
  const steps = [
    copy.steps.read,
    copy.steps.track,
    { t: copy.steps.moments.t, r: values.clips },
    copy.steps.measure,
  ];
  const stats = [
    { k: copy.stats.distance, v: values.km, u: copy.stats.km },
    { k: copy.stats.sprints, v: n.whole(FOCUS_STATS.sprints), u: "" },
    { k: copy.stats.topSpeed, v: values.top, u: copy.stats.kmh },
  ];
  const altId = useId();

  return (
    <div
      className="aisv"
      data-held={playing ? undefined : ""}
      data-settled={reduced ? "" : undefined}
      dir={meta.dir}
      lang={meta.htmlLang}
      ref={rootRef}
    >
      <div className="aisv-left">
        <div className="aisv-video" ref={boxRef}>
          <canvas
            aria-describedby={altId}
            aria-label={copy.video.label}
            className="aisv-canvas"
            ref={cvRef}
            role="img"
          />
          <p className="sr-only" id={altId}>
            {copy.video.alt}
          </p>
          <canvas
            aria-hidden="true"
            className="aisv-heat"
            data-in={statsReady ? "" : undefined}
            ref={heatRef}
          />
          <div
            aria-hidden="true"
            className="aisv-trk-layer"
            data-in={tracking ? "" : undefined}
            dir="ltr"
          >
            {TRACKS.map((k, i) => (
              <span
                className={k.focus ? "aisv-trk is-focus" : "aisv-trk"}
                key={`${k.team}${k.shirt}`}
                ref={(el) => {
                  trkRefs.current[i] = el;
                }}
              >
                <span
                  className="aisv-trk-l"
                  dir={meta.dir}
                  ref={(el) => {
                    lblRefs.current[i] = el;
                  }}
                >
                  {labelOf(k.team, k.shirt)}
                </span>
              </span>
            ))}
          </div>
          <div className="aisv-top">
            <span className="aisv-vchip is-volt">{copy.invite}</span>
            <span className="aisv-top-end">
              <span className="aisv-vchip is-hide" data-in={tracking ? "" : undefined}>
                <i aria-hidden="true" className="aisv-rec" />
                {fill(copy.video.tracking, values)}
              </span>
              <span className="aisv-vchip is-hide" data-in={statsReady ? "" : undefined}>
                {copy.video.heat}
              </span>
            </span>
          </div>
          {flash ? (
            <div aria-hidden="true" className="aisv-event" key={flash.n}>
              {flash.label}
            </div>
          ) : null}
          <div className="aisv-ctrl" dir="ltr">
            <button
              aria-label={videoPaused ? copy.video.play : copy.video.pause}
              className="aisv-play ld-press"
              type="button"
              onClick={() => setVideoPaused(!videoPaused)}
            >
              {videoPaused ? (
                <svg aria-hidden="true" fill="currentColor" viewBox="0 0 12 12">
                  <path d="M3 1.8v8.4L10 6z" />
                </svg>
              ) : (
                <svg aria-hidden="true" fill="currentColor" viewBox="0 0 12 12">
                  <rect height="8" rx=".5" width="2.5" x="2.5" y="2" />
                  <rect height="8" rx=".5" width="2.5" x="7" y="2" />
                </svg>
              )}
            </button>
            <span className="aisv-time" ref={timeRef}>
              {`${mmss(PLAYBACK_START)} / ${mmss(MATCH_SECONDS)}`}
            </span>
            <div aria-hidden="true" className="aisv-bar">
              <div className="aisv-fill" ref={fillRef} />
              <div className="aisv-marks" data-in={clipsReady ? "" : undefined}>
                {CLIPS.map((c) => (
                  <span
                    className="aisv-mk"
                    key={c.kind}
                    // rtl-physical: the time axis runs left to right in every language
                    style={{ left: `${((c.at / MATCH_SECONDS) * 100).toFixed(2)}%` }}
                  />
                ))}
              </div>
              <div className="aisv-head" ref={headRef}>
                <span />
              </div>
            </div>
          </div>
        </div>

        <div className="aisv-under">
          <div className="aisv-card" data-ready={clipsReady ? "" : undefined}>
            <h4 className="aisv-card-h">
              <span>{copy.clips.title}</span>
              <span className="aisv-mono">{copy.clips.match}</span>
            </h4>
            {/* the three rows are always there: empty slots of the same size until the clips land */}
            <div className="aisv-clipbox">
              {clipsReady ? (
                <div aria-label={copy.clips.label} className="aisv-clips" role="group">
                  {CLIPS.map((c, i) => (
                    <button
                      aria-pressed={clip === c.kind}
                      className="aisv-clip ld-press"
                      key={c.kind}
                      style={{ "--i": i } as React.CSSProperties}
                      type="button"
                      onClick={() => seek(c.kind, c.at)}
                    >
                      <span aria-hidden="true" className="aisv-clip-i">
                        {CLIP_ICON[c.kind]}
                      </span>
                      <span className="aisv-clip-k">{copy.clips[c.kind]}</span>
                      <span className="aisv-mono">{mmss(c.at)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <div aria-hidden="true" className="aisv-clips">
                    {CLIPS.map((c) => (
                      <span className="aisv-clip is-slot" key={c.kind}>
                        <span className="aisv-clip-i" />
                        <span className="aisv-clip-k">{"\u00a0"}</span>
                        <span className="aisv-mono">{"\u00a0"}</span>
                      </span>
                    ))}
                  </div>
                  <p className="aisv-empty">{copy.clips.empty}</p>
                </>
              )}
            </div>
          </div>
          <div className="aisv-card" data-ready={statsReady ? "" : undefined}>
            <h4 className="aisv-card-h">
              <span>{copy.stats.title}</span>
              <span className="aisv-mono">{copy.stats.span}</span>
            </h4>
            <dl className="aisv-stats">
              {stats.map((s) => (
                <div className="aisv-stat" key={s.k}>
                  <dt>{s.k}</dt>
                  <dd className="aisv-mono">
                    {statsReady ? (
                      <>
                        {s.v}
                        {s.u ? <span> {s.u}</span> : null}
                      </>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <aside aria-label={copy.panel.label} className={darkPage ? "aisv-sk dark" : "aisv-sk light"}>
        <div className="aisv-sk-head">
          <span className="aisv-sk-mark">
            <AiMark className="size-4" working={thinking} />
          </span>
          <div className="aisv-sk-ti">
            <b>{copy.panel.name}</b>
            <span>{copy.invite}</span>
          </div>
        </div>
        <div aria-label={copy.panel.log} className="aisv-sk-log" ref={logRef} tabIndex={0}>
          <p className="aisv-greet">{copy.panel.greet}</p>
          {frame.asked ? <div className="aisv-user aisv-arr">{question}</div> : null}
          {frame.stepsShown > 0 ? (
            <div aria-label={copy.stepsLabel} className="aisv-steps aisv-arr" role="list">
              {steps.slice(0, frame.stepsShown).map((st, i) => {
                const done = i < frame.stepsDone;
                return (
                  <div
                    className="aisv-step aisv-arr"
                    data-done={done ? "" : undefined}
                    key={st.t}
                    role="listitem"
                  >
                    <span aria-hidden="true" className="aisv-st-ico">
                      {done ? (
                        <span className="aisv-tick">{CHECK}</span>
                      ) : (
                        <span className="aisv-spin" />
                      )}
                    </span>
                    <span className="aisv-st-t">
                      {fill(st.t, values)}
                      {done ? "" : "…"}
                    </span>
                    <span className="aisv-st-r aisv-mono">{done ? fill(st.r, values) : ""}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
          {frame.words > 0 ? (
            <p className="aisv-say aisv-arr" data-streaming={streaming ? "" : undefined}>
              {answerWords.slice(0, frame.words).join(" ")}
            </p>
          ) : null}
          {frame.action ? (
            <div
              aria-label={fill(copy.action.title, values)}
              className="aisv-act aisv-arr"
              data-decided={decision ?? undefined}
              ref={cardRef}
              role="group"
            >
              <div className="aisv-act-h">
                <span aria-hidden="true" className="aisv-sk-mark is-xs">
                  <AiMark className="size-3" />
                </span>
                <span className="aisv-yes-chip">{copy.action.yesChip}</span>
              </div>
              <div className="aisv-act-t">{fill(copy.action.title, values)}</div>
              <div className="aisv-act-m">{copy.action.meta}</div>
              {decision ? (
                <div className="aisv-act-done" ref={doneRef} tabIndex={-1}>
                  {decision === "yes" ? <span className="aisv-tick is-s">{CHECK}</span> : null}
                  <span>{decision === "yes" ? copy.action.done : copy.action.kept}</span>
                </div>
              ) : (
                <>
                  <div className="aisv-act-b">
                    <button
                      className="aisv-btn is-primary ld-press"
                      type="button"
                      onClick={() => decide("yes")}
                    >
                      {copy.action.yes}
                    </button>
                    <button
                      className="aisv-btn is-ghost ld-press"
                      type="button"
                      onClick={() => decide("no")}
                    >
                      {copy.action.notNow}
                    </button>
                  </div>
                  <p className="aisv-act-f">{copy.action.foot}</p>
                </>
              )}
            </div>
          ) : null}
        </div>
        <div className="aisv-sk-foot">
          <div aria-label={copy.panel.chips} className="aisv-chips" role="group">
            <button
              aria-pressed={frame.asked || frame.typed > 0}
              className="aisv-chip ld-press"
              type="button"
              onClick={ask}
            >
              {question}
            </button>
          </div>
          <div
            aria-hidden="true"
            className="aisv-composer"
            data-sent={frame.sent ? "" : undefined}
            data-typing={frame.typed > 0 ? "" : undefined}
          >
            {frame.typed > 0 ? (
              <span className="aisv-cmp-text">{questionChars.slice(0, frame.typed).join("")}</span>
            ) : (
              <span className="aisv-cmp-ph">{copy.panel.placeholder}</span>
            )}
            <span className="aisv-cmp-send">
              <svg
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
                viewBox="0 0 14 14"
              >
                <path d="M7 11.5V2.5M3 6.5l4-4 4 4" />
              </svg>
            </span>
          </div>
        </div>
      </aside>

      {/* One live region that stays in the page, so the toast's words are announced when they come. */}
      <div className="aisv-toast-slot" role="status">
        {decision === "yes" && !toastGone ? (
          <div className="aisv-toast">
            <span aria-hidden="true" className="aisv-toast-i">
              {CHECK}
            </span>
            {copy.action.toast}
          </div>
        ) : null}
      </div>
    </div>
  );
}
