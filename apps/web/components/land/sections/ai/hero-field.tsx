"use client";

/**
 * The hero's dissolve: the current sport's photo breaks into the brand's slanted bars on its
 * reading-start side (below it on phones, flowing on into the page), as if the picture were turning
 * into data. When the carousel moves on, the bars re-form from the next sport's photo.
 *
 * The photo itself is a normal `next/image` with a CSS fade on that side; this canvas only paints
 * bars on top, sampled from the photo shown. The bars form (a little over a second, from the photo
 * outwards) and then rest; nothing loops. Reduced motion: drawn once. Decorative (`aria-hidden`).
 */
import { useEffect, useRef } from "react";

import { readPalette, type Palette } from "./field";

const LEAN = Math.tan((12 * Math.PI) / 180);
const FORM_MS = 1200;

interface HBar {
  x: number;
  y: number;
  w: number;
  a: number;
  tone: number;
  /** 0 at the photo, 1 at the far end of the dissolve. */
  d: number;
  delay: number;
}

/** Where the bars fall: the start side on wide screens (left or right), the bottom on phones. */
type Towards = "left" | "right" | "down";

function towardsFor(el: HTMLElement): Towards {
  if (!window.matchMedia("(min-width: 1100px)").matches) return "down";
  return getComputedStyle(el).direction === "rtl" ? "right" : "left";
}

function sample(host: HTMLElement, img: HTMLImageElement, focus: string, dark: boolean): HBar[] {
  const W = host.clientWidth;
  const H = host.clientHeight;
  if (!W || !H || !img.naturalWidth) return [];
  const towards = towardsFor(host);
  const cell = W < 700 ? 6 : 8;
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const s = document.createElement("canvas");
  s.width = cols;
  s.height = rows;
  const g = s.getContext("2d", { willReadFrequently: true });
  if (!g) return [];
  // The photo as it is shown (object-fit: cover around its focus), one pixel a cell.
  const [fx = 0.5, fy = 0.35] = focus.split(" ").map((v) => parseFloat(v) / 100);
  const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const sw = W / scale;
  const sh = H / scale;
  g.drawImage(
    img,
    (img.naturalWidth - sw) * fx,
    (img.naturalHeight - sh) * fy,
    sw,
    sh,
    0,
    0,
    cols,
    rows,
  );
  let data: Uint8ClampedArray;
  try {
    data = g.getImageData(0, 0, cols, rows).data;
  } catch {
    return [];
  }
  const band = towards === "down" ? 0.36 : 0.44;
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: HBar[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = towards === "down" ? r / rows : towards === "left" ? 1 - c / cols : c / cols;
      const d = Math.max(0, (u - (1 - band)) / band);
      if (d <= 0) continue;
      // Dense where the photo fades, thinning out towards the far end.
      const keep = d < 0.3 ? 0.92 : Math.pow(Math.max(0, 1 - (d - 0.3) / 0.6), 2.4) * 0.9;
      if (rand() > keep) continue;
      const i = (r * cols + c) * 4;
      const lum = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
      // Dark theme: bright parts glow lime; light theme: dark parts read as ink.
      const v = dark ? lum : 1 - lum;
      if (v < 0.18) continue;
      out.push({
        x: c * cell + cell / 2,
        y: r * cell + cell / 2,
        w: cell * (0.35 + v * 1.15),
        a: (0.4 + v * 0.6) * (1 - d * 0.5),
        tone: v > 0.72 ? 0 : v > 0.5 ? 1 : v > 0.32 ? 2 : 3,
        d,
        delay: d * 700 + rand() * 260,
      });
    }
  }
  return out;
}

/** `index` is the slide shown (its layer carries `data-slide`); `focus` its crop, as the photo uses it. */
export function HeroField({ index, focus }: { index: number; focus: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<((img: HTMLImageElement, focus: string) => void) | null>(null);

  // Canvas, theme, size and visibility, once.
  useEffect(() => {
    const cv = canvas.current;
    const host = cv?.parentElement;
    if (!cv || !host) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let bars: HBar[] = [];
    let raf = 0;
    let started = 0;
    let visible = true;
    let palette: Palette = readPalette(host);
    let last: { img: HTMLImageElement; focus: string } | null = null;

    const draw = (now: number) => {
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const W = host.clientWidth;
      const dpr = cv.width / Math.max(1, W);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, host.clientHeight);
      const towards = towardsFor(host);
      const h = W < 700 ? 2.4 : 3;
      const k = (h / 2) * LEAN;
      for (let tone = 3; tone >= 0; tone--) {
        ctx.fillStyle = palette.tones[tone]!;
        for (const b of bars) {
          if (b.tone !== tone) continue;
          const p = still ? 1 : Math.min(1, Math.max(0, (now - started - b.delay) / FORM_MS));
          const e = 1 - Math.pow(1 - p, 3);
          const off = (1 - e) * 26 * (0.4 + b.d);
          const x = towards === "left" ? b.x + off : towards === "right" ? b.x - off : b.x;
          const y = towards === "down" ? b.y - off : b.y;
          ctx.globalAlpha = b.a * e;
          ctx.beginPath();
          ctx.moveTo(x - b.w / 2 + k, y - h / 2);
          ctx.lineTo(x + b.w / 2 + k, y - h / 2);
          ctx.lineTo(x + b.w / 2 - k, y + h / 2);
          ctx.lineTo(x - b.w / 2 - k, y + h / 2);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    const loop = (now: number) => {
      raf = 0;
      draw(now);
      if (!still && visible && now - started < FORM_MS + 1000) raf = requestAnimationFrame(loop);
    };
    const form = (img: HTMLImageElement, f: string) => {
      last = { img, focus: f };
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(host.clientWidth * dpr);
      cv.height = Math.round(host.clientHeight * dpr);
      bars = sample(host, img, f, document.documentElement.classList.contains("dark"));
      started = performance.now();
      cv.dataset.ready = "";
      if (still) draw(started);
      else if (!raf) raf = requestAnimationFrame(loop);
    };
    run.current = form;

    let width = host.clientWidth;
    const ro = new ResizeObserver(() => {
      if (host.clientWidth === width) return;
      width = host.clientWidth;
      if (last) form(last.img, last.focus);
    });
    ro.observe(host);
    const io = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting);
      if (visible && !raf && started && performance.now() - started < FORM_MS + 1000)
        raf = requestAnimationFrame(loop);
    });
    io.observe(host);
    const mo = new MutationObserver(() => {
      palette = readPalette(host);
      if (last) form(last.img, last.focus);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      run.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  // Each slide: wait for its photo, then form the bars from it (on idle the first time).
  useEffect(() => {
    const host = canvas.current?.parentElement;
    const img = host?.querySelector<HTMLImageElement>(`[data-slide="${index}"] img`);
    if (!img) return;
    let cancelled = false;
    const go = () => {
      if (!cancelled) run.current?.(img, focus);
    };
    const ready = () => {
      if (index === 0 && typeof window.requestIdleCallback === "function")
        window.requestIdleCallback(go, { timeout: 1200 });
      else go();
    };
    if (img.complete && img.naturalWidth) ready();
    else img.addEventListener("load", ready, { once: true });
    return () => {
      cancelled = true;
      img.removeEventListener("load", ready);
    };
  }, [index, focus]);

  return <canvas ref={canvas} aria-hidden="true" className="aj-hero-canvas" />;
}
