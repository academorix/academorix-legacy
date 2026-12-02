"use client";

/**
 * The hero's AI effect. When a sport's photo comes in, a scan line in the Academorix AI ink sweeps
 * across it from the reading-start side (top to bottom on phones). Behind the scan the photo's start
 * side turns into the brand's slanted bars, sampled from the photo, so the picture reads as data;
 * as the scan passes the athlete, a tracking frame locks onto them, with the speed bars of the AI
 * mark at its corner.
 *
 * The photo itself is a normal `next/image` (the first is the largest paint); this canvas only
 * paints on top. Each slide plays once (about 1.6 s) and then rests: nothing loops. When it plays
 * follows the landing's one in-view rule (`useDemoInView` in the carousel, ACA-2385): never before
 * the hero is first in view (`round` 0 draws nothing), again on each return (a new round), and a
 * scan cut short by the hero leaving or the tab hiding (`live` false) jumps to its settled frame.
 * Reduced motion: the final picture, drawn once. Decorative (`aria-hidden`).
 */
import { useEffect, useRef } from "react";

import { readPalette, type Palette } from "./field";
import { FORM_MS, SCAN_MS, SETTLE_MS, START } from "./motion";

const LEAN = Math.tan((12 * Math.PI) / 180);

/** Where the athlete stands in the photo, as fractions of the photo. */
export interface SubjectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface HBar {
  x: number;
  y: number;
  w: number;
  a: number;
  tone: number;
  /** When the scan reaches it (0–1 of the sweep). */
  u: number;
  /** 0 at the photo, 1 at the far end of the dissolve. */
  d: number;
}

interface Scene {
  bars: HBar[];
  /** The tracking frame in canvas pixels, and when the scan meets it (0–1). */
  frame: { x: number; y: number; w: number; h: number; u: number } | null;
}

/** Where the bars fall: the start side on wide screens (left or right), the bottom on phones. */
type Towards = "left" | "right" | "down";

function towardsFor(el: HTMLElement): Towards {
  if (!window.matchMedia("(min-width: 1100px)").matches) return "down";
  return getComputedStyle(el).direction === "rtl" ? "right" : "left";
}

function build(
  host: HTMLElement,
  img: HTMLImageElement,
  focus: string,
  subject: SubjectBox | undefined,
  dark: boolean,
): Scene {
  const W = host.clientWidth;
  const H = host.clientHeight;
  if (!W || !H || !img.naturalWidth) return { bars: [], frame: null };
  const towards = towardsFor(host);
  const sweep = (x: number, y: number) =>
    towards === "down" ? y / H : towards === "left" ? x / W : 1 - x / W;
  // The photo as it is shown (object-fit: cover around its focus).
  const [fx = 0.5, fy = 0.35] = focus.split(" ").map((v) => parseFloat(v) / 100);
  const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const sw = W / scale;
  const sh = H / scale;
  const sx = (img.naturalWidth - sw) * fx;
  const sy = (img.naturalHeight - sh) * fy;

  let frame: Scene["frame"] = null;
  if (subject) {
    const x = (subject.x * img.naturalWidth - sx) * scale;
    const y = (subject.y * img.naturalHeight - sy) * scale;
    const w = subject.w * img.naturalWidth * scale;
    const h = subject.h * img.naturalHeight * scale;
    const x0 = Math.max(8, x);
    const y0 = Math.max(26, y);
    const fw = Math.min(W - 8, x + w) - x0;
    const fh = Math.min(H - 8, y + h) - y0;
    if (fw > 40 && fh > 40)
      frame = { x: x0, y: y0, w: fw, h: fh, u: sweep(x0 + fw / 2, y0 + fh / 2) };
  }

  const cell = W < 700 ? 6 : 8;
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const s = document.createElement("canvas");
  s.width = cols;
  s.height = rows;
  const g = s.getContext("2d", { willReadFrequently: true });
  if (!g) return { bars: [], frame };
  g.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);
  let data: Uint8ClampedArray;
  try {
    data = g.getImageData(0, 0, cols, rows).data;
  } catch {
    return { bars: [], frame };
  }
  const band = towards === "down" ? 0.34 : 0.42;
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bars: HBar[] = [];
  for (let r = 0; r < rows; r++) {
    // A ragged edge: each row starts its dissolve a little earlier or later.
    const edge = band * (0.88 + rand() * 0.24);
    for (let c = 0; c < cols; c++) {
      const u = towards === "down" ? 1 - r / rows : towards === "left" ? 1 - c / cols : c / cols;
      const d = Math.max(0, (u - (1 - edge)) / edge);
      if (d <= 0) continue;
      // Thin where the photo starts to fade, dense in the middle, thinning out at the far end.
      const keep =
        d < 0.18 ? (d / 0.18) * 0.85 : Math.pow(Math.max(0, 1 - (d - 0.18) / 0.72), 2.2) * 0.9;
      if (rand() > keep) continue;
      const i = (r * cols + c) * 4;
      // A cut-out character (ACA-2814) is transparent around the figure: no bars from empty ground.
      if (data[i + 3]! < 128) continue;
      const lum = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
      // Dark theme: bright parts glow lime. Light theme: darker parts in the dark limes and only the
      // darkest in ink, so the band reads as lime data rather than a grey block.
      const v = dark ? lum : 1 - lum;
      if (v < 0.16) continue;
      let tone: number;
      if (dark) tone = v > 0.72 ? 0 : v > 0.5 ? 1 : v > 0.32 ? 2 : 3;
      else tone = v > 0.86 ? 0 : v > 0.55 ? 1 : v > 0.34 ? 2 : 3;
      const x = c * cell + cell / 2;
      const y = r * cell + cell / 2;
      bars.push({
        x,
        y,
        w: cell * (0.35 + v * 1.1),
        a: (0.45 + v * 0.55) * (1 - d * 0.45),
        tone,
        u: sweep(x, y),
        d,
      });
    }
  }
  return { bars, frame };
}

type Run = (
  img: HTMLImageElement,
  focus: string,
  subject: SubjectBox | undefined,
  play: boolean,
) => void;

/** `index` is the slide shown (its layer carries `data-slide`); `focus` its crop, as the photo uses it. */
export function HeroField({
  index,
  focus,
  subject,
  round,
  live,
  reduced,
  onPlay,
}: {
  index: number;
  focus: string;
  subject?: SubjectBox;
  /** The carousel's in-view round: 0 before it was first in view, +1 on each return. */
  round: number;
  /** In view, tab shown and motion allowed: a scan may run. */
  live: boolean;
  /** Reduced motion: draw the settled picture, never a scan. */
  reduced: boolean;
  /** A scan started (the first visible change, for the motion check). */
  onPlay?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<Run | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const still = useRef(reduced);
  const played = useRef(onPlay);
  const liveNow = useRef(live);
  useEffect(() => {
    still.current = reduced;
    played.current = onPlay;
    liveNow.current = live;
  });

  // Canvas, theme and size, once.
  useEffect(() => {
    const cv = canvas.current;
    const host = cv?.parentElement;
    if (!cv || !host) return;
    let scene: Scene = { bars: [], frame: null };
    let raf = 0;
    let started = 0;
    let animate = false;
    let palette: Palette = readPalette(host);
    let last: { img: HTMLImageElement; focus: string; subject?: SubjectBox } | null = null;
    const total = SCAN_MS + FORM_MS + SETTLE_MS;

    const bar = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
      const k = (h / 2) * LEAN;
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + k, y - h / 2);
      ctx.lineTo(x + w / 2 + k, y - h / 2);
      ctx.lineTo(x + w / 2 - k, y + h / 2);
      ctx.lineTo(x - w / 2 - k, y + h / 2);
      ctx.closePath();
      ctx.fill();
    };

    const draw = (now: number) => {
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const W = host.clientWidth;
      const H = host.clientHeight;
      const dpr = cv.width / Math.max(1, W);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const towards = towardsFor(host);
      const t = animate ? now - started : total;
      const scan = Math.min(1, t / SCAN_MS);
      const h = W < 700 ? 2.4 : 3;

      for (let tone = 3; tone >= 0; tone--) {
        ctx.fillStyle = palette.tones[tone]!;
        for (const b of scene.bars) {
          if (b.tone !== tone) continue;
          const p = Math.min(1, Math.max(0, (t - b.u * SCAN_MS) / FORM_MS));
          if (p <= 0) continue;
          const e = 1 - Math.pow(1 - p, 3);
          // Bars slide out of the photo, away from it, as they form.
          const off = (1 - e) * 18 * (0.4 + b.d);
          const x = towards === "left" ? b.x + off : towards === "right" ? b.x - off : b.x;
          const y = towards === "down" ? b.y - off : b.y;
          ctx.globalAlpha = b.a * e;
          bar(ctx, x, y, b.w, h);
        }
      }
      ctx.globalAlpha = 1;

      // The scan line, with a short fading trail behind it.
      if (animate && scan < 1) {
        const at = towards === "down" ? scan * H : towards === "left" ? scan * W : (1 - scan) * W;
        const trail = 72;
        const fade = Math.min(1, (1 - scan) * 6);
        const grad =
          towards === "down"
            ? ctx.createLinearGradient(0, at - trail, 0, at)
            : towards === "left"
              ? ctx.createLinearGradient(at - trail, 0, at, 0)
              : ctx.createLinearGradient(at + trail, 0, at, 0);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, palette.ai);
        ctx.globalAlpha = 0.3 * fade;
        ctx.fillStyle = grad;
        if (towards === "down") ctx.fillRect(0, at - trail, W, trail);
        else if (towards === "left") ctx.fillRect(at - trail, 0, trail, H);
        else ctx.fillRect(at, 0, trail, H);
        ctx.globalAlpha = fade;
        ctx.fillStyle = palette.ai;
        if (towards === "down") ctx.fillRect(0, at - 1, W, 2);
        else ctx.fillRect(at - 1, 0, 2, H);
        ctx.globalAlpha = 1;
      }

      // The tracking frame locks onto the athlete as the scan passes them.
      const f = scene.frame;
      if (f) {
        const p = Math.min(1, Math.max(0, (t - f.u * SCAN_MS) / SETTLE_MS));
        if (p > 0) {
          const e = 1 - Math.pow(1 - p, 3);
          const grow = (1 - e) * 18;
          const x0 = f.x - grow;
          const y0 = f.y - grow;
          const x1 = f.x + f.w + grow;
          const y1 = f.y + f.h + grow;
          const L = Math.min(f.w, f.h) * 0.14;
          ctx.globalAlpha = e;
          ctx.strokeStyle = palette.ai;
          ctx.lineWidth = W < 700 ? 2 : 2.5;
          ctx.lineJoin = "miter";
          ctx.lineCap = "butt";
          ctx.beginPath();
          const corners: [number, number, number, number][] = [
            [x0, y0, 1, 1],
            [x1, y0, -1, 1],
            [x0, y1, 1, -1],
            [x1, y1, -1, -1],
          ];
          for (const [cx, cy, dx, dy] of corners) {
            ctx.moveTo(cx + dx * L, cy);
            ctx.lineTo(cx, cy);
            ctx.lineTo(cx, cy + dy * L);
          }
          ctx.stroke();
          // The speed bars of the AI mark, above the frame's top corner on the reading-start side.
          const start = towards === "right" ? x1 : x0;
          const dir = towards === "right" ? -1 : 1;
          const bh = W < 700 ? 3 : 4;
          ctx.fillStyle = palette.ai;
          [0.75, 1, 0.58].forEach((len, i) => {
            const bw = L * 0.9 * len;
            bar(ctx, start + dir * (bw / 2), y0 - 8 - (2 - i) * (bh + 3), bw, bh);
          });
          ctx.globalAlpha = 1;
        }
      }
    };

    const loop = (now: number) => {
      raf = 0;
      draw(now);
      if (animate && now - started < total) raf = requestAnimationFrame(loop);
      else animate = false;
    };
    const form: Run = (img, f, subj, play) => {
      last = { img, focus: f, subject: subj };
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(host.clientWidth * dpr);
      cv.height = Math.round(host.clientHeight * dpr);
      scene = build(host, img, f, subj, document.documentElement.classList.contains("dark"));
      started = performance.now();
      animate = play && !still.current;
      cv.dataset.ready = "";
      if (!animate) draw(started);
      else {
        played.current?.();
        if (!raf) raf = requestAnimationFrame(loop);
      }
    };
    run.current = form;
    // The hero left the view or the tab hid mid-scan: show the settled frame at once.
    stop.current = () => {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
      animate = false;
      draw(performance.now());
    };

    let width = host.clientWidth;
    const ro = new ResizeObserver(() => {
      if (host.clientWidth === width) return;
      width = host.clientWidth;
      if (last) form(last.img, last.focus, last.subject, false);
    });
    ro.observe(host);
    const mo = new MutationObserver(() => {
      palette = readPalette(host);
      if (last) form(last.img, last.focus, last.subject, false);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      run.current = null;
      stop.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  // Off screen or a hidden tab: a running scan settles (the next round plays it again).
  useEffect(() => {
    if (!live) stop.current?.();
  }, [live]);

  // Each slide, and each new round: wait for its photo, then scan it (on idle the first time).
  // Nothing is drawn before the hero was first in view; under reduced motion the settled picture.
  const first = useRef(true);
  useEffect(() => {
    if (round < 1) return;
    const host = canvas.current?.parentElement;
    const img = host?.querySelector<HTMLImageElement>(`[data-slide="${index}"] img`);
    if (!img) return;
    let cancelled = false;
    let idle = 0;
    const go = () => {
      if (!cancelled) run.current?.(img, focus, subject, liveNow.current);
    };
    const ready = () => {
      if (first.current && typeof window.requestIdleCallback === "function") {
        first.current = false;
        idle = window.requestIdleCallback(go, { timeout: START.heroIdleMs });
      } else go();
    };
    if (img.complete && img.naturalWidth) ready();
    else img.addEventListener("load", ready, { once: true });
    return () => {
      cancelled = true;
      if (idle) window.cancelIdleCallback(idle);
      img.removeEventListener("load", ready);
    };
  }, [index, focus, subject, round]);

  return <canvas ref={canvas} aria-hidden="true" className="aj-hero-canvas" />;
}
