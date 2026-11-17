/**
 * The Field: the journey's one picture, a few hundred of the brand's slanted speed bars on a
 * canvas. The bars are the data: each step of the journey gives every bar a place (a
 * "formation", `./formations.ts`) and the Field moves them there.
 *
 * - Framework-free: the scroll journey (`./scroll-journey.tsx`) owns one Field and calls
 *   `scrub(from, to, t)` as the page scrolls (the bars sit between two formations, so scrolling back
 *   plays everything backwards); `show(f)` moves them on a timer instead.
 * - Colours are the illustration tokens of `@academorix/brand/illustrations.css`, read from the
 *   stage element, so the picture follows the theme (lime on near-black in dark, ink and dark limes
 *   on the pale-lime panel in light) and never takes an academy's colour.
 * - Calm: one eased move per step (~0.9 s, the brand's `ease-burst`), a slow flow for streaming
 *   formations, nothing else. `still` (reduced motion) draws each formation at once, with no frame
 *   loop at all.
 * - Cheap: no frame loop while nothing moves; off screen or in a hidden tab the loop stops; the
 *   pixel ratio is capped at 2.
 * - Right to left: the stage mirrors the canvas element (CSS), so formations are written once.
 */
import { MOVE_MS, MOVE_TAIL_MS, WAVE_MS } from "./motion";

/** Which colour a bar takes: the illustration's primary, its two shades, or the backdrop. */
export type Tone = 0 | 1 | 2 | 3;

/** A path a flowing bar follows: its y for a given x (both 0–1 of the stage). */
export type PathFn = (x: number) => number;

/** Where one bar should be. Coordinates are fractions of the (square) stage. */
export interface Target {
  x: number;
  y: number;
  /** Length, as a fraction of the stage width. */
  w: number;
  /** Opacity 0–1. */
  a: number;
  t: Tone;
  /**
   * Streaming bars move along x at `vx` (stage widths a second) and wrap between `x0` and `x1`,
   * fading in and out at both ends; `path` bends them (a funnel, a curve). Vertical streams use
   * `vy` with `y0`/`y1`.
   */
  flow?: {
    vx?: number;
    vy?: number;
    x0?: number;
    x1?: number;
    y0?: number;
    y1?: number;
    path?: PathFn;
  };
}

export interface Formation {
  bars: Target[];
}

export interface Palette {
  tones: [string, string, string, string];
  grid: string;
  /** The Academorix AI ink (`--ai-ink`): the scan and the tracking frame. */
  ai: string;
}

interface Bar {
  /** Start of the current move. */
  fx: number;
  fy: number;
  fw: number;
  fa: number;
  ft: Tone;
  /** Where the bar is going. */
  to: Target;
  /** Delay before this bar starts its move (ms). */
  delay: number;
  /** Phase of a flowing bar (0–1), so a stream keeps its spacing. */
  phase: number;
}

const LEAN = Math.tan((12 * Math.PI) / 180);
/** cubic-bezier(0.16, 1, 0.3, 1) (`--ease-burst`), close enough as an exponential out. */
const burst = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export class Field {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bars: Bar[];
  private palette: Palette;
  private size = 0;
  private dpr = 1;
  private still: boolean;
  private visible = true;
  private raf = 0;
  private moveStart = 0;
  private moving = false;
  private flowing = false;
  /** The carousel is paused (Pause, hover, focus): streams hold still. */
  private frozen = false;
  private clock = 0;
  private lastFrame = 0;
  private grid: HTMLCanvasElement | null = null;
  /** Scroll mode: the two formations the bars sit between, and where between them (0–1). */
  private scrubbing: { from: Target[]; to: Target[]; t: number } | null = null;
  /** A soft lime glow under the brightest bars (dark theme, where the canvas supports filters). */
  private glow = false;
  private readonly canGlow: boolean;

  constructor(
    canvas: HTMLCanvasElement,
    opts: { count: number; palette: Palette; still: boolean; seed?: number },
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("canvas 2d unavailable");
    this.ctx = ctx;
    ctx.filter = "blur(2px)";
    this.canGlow = ctx.filter === "blur(2px)";
    ctx.filter = "none";
    this.palette = opts.palette;
    this.still = opts.still;
    const rand = mulberry(opts.seed ?? 7);
    this.bars = Array.from({ length: opts.count }, () => {
      const x = rand();
      const y = rand();
      return {
        fx: x,
        fy: y,
        fw: 0.02,
        fa: 0,
        ft: 3 as Tone,
        to: { x, y, w: 0.02, a: 0, t: 3 as Tone },
        delay: 0,
        phase: rand(),
      };
    });
  }

  get count(): number {
    return this.bars.length;
  }

  /** The stage changed size (CSS pixels, square). */
  resize(size: number) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.size = Math.max(1, Math.round(size));
    this.canvas.width = Math.round(this.size * this.dpr);
    this.canvas.height = Math.round(this.size * this.dpr);
    this.grid = null;
    this.draw(performance.now());
  }

  setPalette(p: Palette) {
    this.palette = p;
    this.grid = null;
    this.draw(performance.now());
  }

  setGlow(glow: boolean) {
    this.glow = glow && this.canGlow;
    this.draw(performance.now());
  }

  /**
   * Scroll mode: hold every bar between its place in `from` and in `to`, `t` of the way (0–1).
   * Each bar moves a little ahead or behind by where it sits, so the change sweeps across the
   * stage from the reading-start side; streams keep flowing while the page rests.
   */
  scrub(from: Formation, to: Formation, t: number) {
    this.scrubbing = { from: from.bars, to: to.bars, t: Math.min(1, Math.max(0, t)) };
    const live = (f: Formation) => f.bars.some((b) => b.flow && b.a > 0);
    this.flowing = (t < 1 && live(from)) || (t > 0 && live(to));
    this.moving = false;
    if (this.raf || !this.visible) return;
    if (this.still || !this.flowing || this.frozen) this.draw(performance.now());
    else this.kick();
  }

  setStill(still: boolean) {
    this.still = still;
    if (still) this.settle();
    this.kick();
  }

  /** Hold the streams still while the player is paused; moves between steps still finish. */
  setFrozen(frozen: boolean) {
    this.frozen = frozen;
    this.kick();
  }

  setVisible(v: boolean) {
    this.visible = v;
    if (v) this.kick();
    else this.stop();
  }

  /** Move every bar to its place in `f` (the first `count` targets; extra bars fade out). */
  show(f: Formation) {
    this.scrubbing = null;
    const now = performance.now();
    const current = this.snapshot(now);
    const n = this.bars.length;
    for (let i = 0; i < n; i++) {
      const b = this.bars[i]!;
      const c = current[i]!;
      const to = f.bars[i] ?? { x: c.x, y: c.y, w: c.w, a: 0, t: c.t };
      b.fx = c.x;
      b.fy = c.y;
      b.fw = c.w;
      b.fa = c.a;
      b.ft = c.t;
      b.to = to;
      // A wave across the stage from the reading-start side, plus a little noise.
      b.delay = to.x * WAVE_MS + ((i * 37) % 97) * 1.6;
    }
    this.moveStart = now;
    this.moving = !this.still;
    this.flowing = f.bars.some((t) => t.flow && t.a > 0);
    if (this.still) this.settle();
    this.kick();
  }

  destroy() {
    this.stop();
  }

  // ----------------------------------------------------------------------------------------

  private settle() {
    for (const b of this.bars) b.delay = -MOVE_MS;
    this.moving = false;
  }

  private kick() {
    if (this.raf) return;
    if (!this.visible) return;
    if (this.still || (!this.moving && (!this.flowing || this.frozen))) {
      this.draw(performance.now());
      return;
    }
    const loop = (now: number) => {
      this.raf = 0;
      // A steady ~40 fps is plenty for slow bars and kind to phones.
      if (now - this.lastFrame >= 24) {
        const dt = Math.min(64, now - (this.lastFrame || now));
        this.lastFrame = now;
        if (!this.frozen) this.clock += dt / 1000;
        this.draw(now);
      }
      const done = now - this.moveStart > MOVE_MS + MOVE_TAIL_MS;
      if (done) this.moving = false;
      if (this.visible && !this.still && (this.moving || (this.flowing && !this.frozen)))
        this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Where every bar is drawn at `now`. */
  private snapshot(now: number) {
    const s = this.scrubbing;
    if (s) return this.bars.map((_, i) => this.between(i, s.from[i], s.to[i], s.t));
    return this.bars.map((b) => this.place(b, now));
  }

  /** Scroll mode: a bar `t` of the way from its place in one formation to its place in the next. */
  private between(i: number, from: Target | undefined, to: Target | undefined, t: number) {
    const A = from ? this.at(from) : null;
    const B = to ? this.at(to) : null;
    const a = A ?? (B ? { ...B, a: 0 } : { x: 0.5, y: 0.5, w: 0, a: 0, t: 3 as Tone });
    const z = B ?? { ...a, a: 0 };
    // A wave from the reading-start side, plus a little noise, inside the middle of the move.
    const lead = ((a.x + z.x) / 2) * 0.32 + (((i * 37) % 97) / 97) * 0.08;
    const k0 = Math.min(1, Math.max(0, (t - lead) / 0.6));
    const k = k0 * k0 * (3 - 2 * k0);
    return {
      x: a.x + (z.x - a.x) * k,
      y: a.y + (z.y - a.y) * k,
      w: a.w + (z.w - a.w) * k,
      a: a.a + (z.a - a.a) * k,
      t: (k < 0.5 ? a.t : z.t) as Tone,
    };
  }

  /** Where a bar sits in one formation now, streams included. */
  private at(to: Target) {
    let x = to.x;
    let y = to.y;
    let a = to.a;
    const f = to.flow;
    if (f && !this.still) {
      if (f.vx) {
        const x0 = f.x0 ?? 0;
        const x1 = f.x1 ?? 1;
        const span = x1 - x0;
        const p = ((((to.x - x0) / span + this.clock * (f.vx / span)) % 1) + 1) % 1;
        x = x0 + p * span;
        a = to.a * smooth(0, 0.08, p) * (1 - smooth(0.9, 1, p));
        if (f.path) y = f.path(x);
      }
      if (f.vy) {
        const y0 = f.y0 ?? 0;
        const y1 = f.y1 ?? 1;
        const span = y1 - y0;
        const p = ((((to.y - y0) / span + this.clock * (f.vy / span)) % 1) + 1) % 1;
        y = y0 + p * span;
        a = to.a * smooth(0, 0.1, p) * (1 - smooth(0.88, 1, p));
      }
    } else if (f?.path) {
      y = f.path(x);
    }
    return { x, y, w: to.w, a, t: to.t };
  }

  private place(b: Bar, now: number) {
    const k = this.still ? 1 : burst((now - this.moveStart - b.delay) / MOVE_MS);
    const to = b.to;
    let tx = to.x;
    let ty = to.y;
    let ta = to.a;
    const f = to.flow;
    if (f && !this.still) {
      if (f.vx) {
        const x0 = f.x0 ?? 0;
        const x1 = f.x1 ?? 1;
        const span = x1 - x0;
        const p =
          ((((to.x - x0) / span + b.phase * 0.0001 + this.clock * (f.vx / span)) % 1) + 1) % 1;
        tx = x0 + p * span;
        ta = to.a * smooth(0, 0.08, p) * (1 - smooth(0.9, 1, p));
        if (f.path) ty = f.path(tx);
      }
      if (f.vy) {
        const y0 = f.y0 ?? 0;
        const y1 = f.y1 ?? 1;
        const span = y1 - y0;
        const p = ((((to.y - y0) / span + this.clock * (f.vy / span)) % 1) + 1) % 1;
        ty = y0 + p * span;
        ta = to.a * smooth(0, 0.1, p) * (1 - smooth(0.88, 1, p));
      }
    } else if (f?.path) {
      ty = f.path(tx);
    }
    return {
      x: b.fx + (tx - b.fx) * k,
      y: b.fy + (ty - b.fy) * k,
      w: b.fw + (to.w - b.fw) * k,
      a: b.fa + (ta - b.fa) * k,
      t: (k < 0.5 ? b.ft : to.t) as Tone,
    };
  }

  private draw(now: number) {
    const { ctx, size, dpr } = this;
    if (!size) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.gridCanvas(), 0, 0, size, size);

    const h = Math.max(2, size * 0.0062);
    const skew = (h / 2) * LEAN;
    const placed = this.snapshot(now);
    const path = (p: { x: number; y: number; w: number }) => {
      const w = p.w * size;
      const cx = p.x * size;
      const cy = p.y * size;
      ctx.beginPath();
      ctx.moveTo(cx - w / 2 + skew, cy - h / 2);
      ctx.lineTo(cx + w / 2 + skew, cy - h / 2);
      ctx.lineTo(cx + w / 2 - skew, cy + h / 2);
      ctx.lineTo(cx - w / 2 - skew, cy + h / 2);
      ctx.closePath();
    };
    // The glow: the brightest bars once more, blurred, underneath.
    if (this.glow) {
      ctx.filter = `blur(${Math.max(3, size * 0.008)}px)`;
      ctx.fillStyle = this.palette.tones[0];
      for (const p of placed) {
        if (p.t !== 0 || p.a < 0.3) continue;
        ctx.globalAlpha = Math.min(1, p.a) * 0.55;
        path(p);
        ctx.fill();
      }
      ctx.filter = "none";
    }
    for (let tone = 3; tone >= 0; tone--) {
      ctx.fillStyle = this.palette.tones[tone]!;
      for (const p of placed) {
        if (p.t !== tone || p.a < 0.01) continue;
        const w = p.w * size;
        const cx = p.x * size;
        const cy = p.y * size;
        ctx.globalAlpha = Math.min(1, p.a);
        ctx.beginPath();
        ctx.moveTo(cx - w / 2 + skew, cy - h / 2);
        ctx.lineTo(cx + w / 2 + skew, cy - h / 2);
        ctx.lineTo(cx + w / 2 - skew, cy + h / 2);
        ctx.lineTo(cx - w / 2 - skew, cy + h / 2);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * The quiet ground: a dotted grid and the motif's four tall backdrop bars, drawn once per size
   * and theme.
   */
  private gridCanvas(): HTMLCanvasElement {
    if (this.grid) return this.grid;
    const c = document.createElement("canvas");
    const px = Math.round(this.size * this.dpr);
    c.width = px;
    c.height = px;
    const g = c.getContext("2d");
    if (g) {
      g.scale(this.dpr, this.dpr);
      const s = this.size;
      g.fillStyle = this.palette.grid;
      const step = s / 24;
      const r = Math.max(0.8, s * 0.0016);
      for (let y = step; y < s; y += step)
        for (let x = step; x < s; x += step) g.fillRect(x - r / 2, y - r / 2, r, r);
      // Four tall, thin backdrop bars, leaning: the illustration motif.
      g.fillStyle = this.palette.tones[3];
      g.globalAlpha = 0.55;
      const tall = (x: number, y: number, hgt: number) => {
        const w = s * 0.022;
        const H = s * hgt;
        const k = H * LEAN;
        g.beginPath();
        g.moveTo(s * x + k, s * y);
        g.lineTo(s * x + w + k, s * y);
        g.lineTo(s * x + w, s * y + H);
        g.lineTo(s * x, s * y + H);
        g.closePath();
        g.fill();
      };
      tall(0.03, 0.04, 0.12);
      tall(0.93, 0.05, 0.16);
      tall(0.95, 0.8, 0.14);
      tall(0.05, 0.84, 0.11);
      g.globalAlpha = 1;
    }
    this.grid = c;
    return c;
  }
}

/** A small seeded random generator, so formations look the same on every load. */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Reads the illustration tokens from `el` (resolved by the browser, so `var()` and `oklch()` come
 * back as a colour the canvas accepts).
 */
export function readPalette(el: HTMLElement): Palette {
  const probe = document.createElement("span");
  probe.style.display = "none";
  el.appendChild(probe);
  const read = (v: string) => {
    probe.style.color = `var(${v})`;
    return getComputedStyle(probe).color;
  };
  const tones: Palette["tones"] = [
    read("--illustration-primary"),
    read("--illustration-shade-1"),
    read("--illustration-shade-2"),
    read("--illustration-backdrop"),
  ];
  probe.style.color = "var(--illustration-backdrop)";
  const grid = getComputedStyle(probe).color;
  probe.style.color = "var(--ai-ink)";
  const ai = getComputedStyle(probe).color;
  el.removeChild(probe);
  return { tones, grid, ai };
}
